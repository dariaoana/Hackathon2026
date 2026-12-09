"""Baza de date SQLite (2.4), în modul WAL (2.5), cu câmpurile sensibile criptate (2.11).

O singură conexiune, protejată de un lacăt: e scrisă din firul serialului
și citită din rutele API. Timpii se salvează ca secunde (time.time()).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import sqlite3
import threading
import time
from pathlib import Path

from app.criptare import Criptor
from app.pin import amprenta_pin, hash_pin, valideaza_pin, verifica_pin

ROLURI = ("admin", "locatar", "vizitator")
NIVELURI = ("info", "atentie", "urgenta")
HASH_ZERO = "0" * 64

SCHEMA = """
CREATE TABLE IF NOT EXISTS locatari (
    id                INTEGER PRIMARY KEY,
    nume              TEXT NOT NULL,
    rol               TEXT NOT NULL CHECK (rol IN ('admin','locatar','vizitator')),
    categorii         TEXT NOT NULL DEFAULT '',   -- separate prin virgulă, ex. "varstnic,astm"
    varsta            INTEGER,
    date_medicale     BLOB,                        -- CRIPTAT
    contact_urgenta   BLOB,                        -- CRIPTAT
    pin_hash          TEXT,                        -- Argon2
    pin_amprenta      TEXT UNIQUE,                 -- HMAC, pentru căutare și unicitate
    creat_la          REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS fete (
    id          INTEGER PRIMARY KEY,
    locatar_id  INTEGER NOT NULL REFERENCES locatari(id) ON DELETE CASCADE,
    embedding   BLOB NOT NULL,                     -- CRIPTAT
    creat_la    REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS cartele (
    id          INTEGER PRIMARY KEY,
    locatar_id  INTEGER NOT NULL REFERENCES locatari(id) ON DELETE CASCADE,
    amprenta    TEXT NOT NULL UNIQUE,              -- HMAC al UID-ului; UID-ul nu se salvează
    creata_la   REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS citiri (
    id       INTEGER PRIMARY KEY,
    camera   TEXT NOT NULL,
    timp     REAL NOT NULL,
    t REAL, h REAL, gaz INTEGER, co INTEGER, aer INTEGER,
    flacara INTEGER, pir INTEGER, apa INTEGER, pat INTEGER, curent INTEGER
);
CREATE INDEX IF NOT EXISTS idx_citiri_camera_timp ON citiri(camera, timp);

CREATE TABLE IF NOT EXISTS alerte (
    id             INTEGER PRIMARY KEY,           -- vine din motorul de reguli
    timp           REAL NOT NULL,
    nivel          TEXT NOT NULL,
    regula         TEXT,
    camera         TEXT,
    locatar_id     INTEGER REFERENCES locatari(id) ON DELETE SET NULL,
    mesaj          TEXT NOT NULL,
    confirmata     INTEGER NOT NULL DEFAULT 0,
    confirmata_de  TEXT,
    confirmata_la  REAL,
    rezolvata_la   REAL
);
CREATE INDEX IF NOT EXISTS idx_alerte_timp ON alerte(timp);

CREATE TABLE IF NOT EXISTS jurnal_acces (
    id             INTEGER PRIMARY KEY,
    timp           REAL NOT NULL,
    utilizator     TEXT NOT NULL,
    actiune        TEXT NOT NULL,
    rezultat       TEXT NOT NULL,
    hash_anterior  TEXT NOT NULL,
    hash           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evenimente_curent (
    id              INTEGER PRIMARY KEY,
    inceput         REAL NOT NULL,
    sfarsit         REAL,
    jurnal_arduino  TEXT                           -- JSON primit la LOG:CITESTE
);

CREATE TABLE IF NOT EXISTS remindere (
    id    INTEGER PRIMARY KEY CHECK (id = 1),      -- o singură listă, a casei
    date  BLOB NOT NULL                            -- CRIPTAT: lista de remindere a interfeței (medicamente!)
);
"""

CAMPURI_CITIRE = ("t", "h", "gaz", "co", "aer", "flacara", "pir", "apa", "pat", "curent")


class EroareDate(ValueError):
    """Date invalide trimise de client (de ex. PIN deja folosit)."""


class BazaDate:
    def __init__(self, cale: str | Path, criptor: Criptor, secret_pin: str):
        self._criptor = criptor
        self._secret_pin = secret_pin
        self._lacat = threading.RLock()

        if str(cale) != ":memory:":
            Path(cale).parent.mkdir(parents=True, exist_ok=True)
        self._con = sqlite3.connect(str(cale), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        with self._lacat:
            # WAL: o oprire bruscă (pană de curent) nu corupe baza de date
            self._con.execute("PRAGMA journal_mode=WAL")
            self._con.execute("PRAGMA synchronous=NORMAL")
            self._con.execute("PRAGMA foreign_keys=ON")
            self._con.execute("PRAGMA busy_timeout=5000")
            self._con.executescript(SCHEMA)

    def inchide(self) -> None:
        with self._lacat:
            self._con.close()

    def _exec(self, sql: str, params=()) -> sqlite3.Cursor:
        with self._lacat:
            return self._con.execute(sql, params)

    def _tranzactie(self):
        """with self._tranzactie(): ... -> totul sau nimic."""
        return _Tranzactie(self._con, self._lacat)

    @property
    def mod_jurnal(self) -> str:
        return self._exec("PRAGMA journal_mode").fetchone()[0]

    # ------------------------------------------------------------ locatari

    def adauga_locatar(
        self,
        nume: str,
        rol: str,
        pin: str | None = None,
        categorii: list[str] | str = (),
        varsta: int | None = None,
        date_medicale: dict | None = None,
        contact_urgenta: dict | None = None,
    ) -> int:
        if rol not in ROLURI:
            raise EroareDate(f"Rol invalid: {rol}")
        if not str(nume).strip():
            raise EroareDate("Numele e obligatoriu")
        pin_hash = amprenta = None
        if pin is not None:
            try:
                pin = valideaza_pin(pin)
            except ValueError as e:
                raise EroareDate(str(e)) from None
            amprenta = amprenta_pin(pin, self._secret_pin)
            if self._exec("SELECT 1 FROM locatari WHERE pin_amprenta = ?", (amprenta,)).fetchone():
                raise EroareDate("PIN-ul este deja folosit")
            pin_hash = hash_pin(pin)

        cur = self._exec(
            """INSERT INTO locatari (nume, rol, categorii, varsta, date_medicale,
                                     contact_urgenta, pin_hash, pin_amprenta, creat_la)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                str(nume).strip(), rol, _categorii_text(categorii), varsta,
                self._criptor.cripteaza(date_medicale), self._criptor.cripteaza(contact_urgenta),
                pin_hash, amprenta, time.time(),
            ),
        )
        return cur.lastrowid

    def lista_locatari(self) -> list[dict]:
        """Fără date sensibile."""
        randuri = self._exec(
            """SELECT l.id, l.nume, l.rol, l.categorii, l.varsta,
                      EXISTS(SELECT 1 FROM fete f WHERE f.locatar_id = l.id) AS are_fata,
                      EXISTS(SELECT 1 FROM cartele c WHERE c.locatar_id = l.id) AS are_cartela
               FROM locatari l ORDER BY l.id"""
        ).fetchall()
        return [_locatar_public(r) for r in randuri]

    def locatar(self, locatar_id: int, cu_date_sensibile: bool = False) -> dict | None:
        r = self._exec(
            """SELECT l.*, EXISTS(SELECT 1 FROM fete f WHERE f.locatar_id = l.id) AS are_fata,
                      EXISTS(SELECT 1 FROM cartele c WHERE c.locatar_id = l.id) AS are_cartela
               FROM locatari l WHERE l.id = ?""",
            (locatar_id,),
        ).fetchone()
        if r is None:
            return None
        rezultat = _locatar_public(r)
        if cu_date_sensibile:
            rezultat["date_medicale"] = self._criptor.decripteaza(r["date_medicale"])
            rezultat["contact_urgenta"] = self._criptor.decripteaza(r["contact_urgenta"])
        return rezultat

    def gaseste_dupa_pin(self, pin: str) -> dict | None:
        amprenta = amprenta_pin(pin, self._secret_pin)
        r = self._exec(
            "SELECT id, pin_hash FROM locatari WHERE pin_amprenta = ?", (amprenta,)
        ).fetchone()
        if r is None or not verifica_pin(pin, r["pin_hash"]):
            return None
        return self.locatar(r["id"])

    def sterge_locatar(self, locatar_id: int) -> bool:
        """Dreptul de a fi uitat: profil, date medicale, fețe și cartele dispar;
        alertele rămân pentru istoric, dar fără nume."""
        r = self._exec("SELECT nume FROM locatari WHERE id = ?", (locatar_id,)).fetchone()
        if r is None:
            return False
        with self._tranzactie() as con:
            con.execute(
                "UPDATE alerte SET mesaj = REPLACE(mesaj, ?, 'Locatar șters') WHERE locatar_id = ?",
                (r["nume"], locatar_id),
            )
            con.execute("DELETE FROM locatari WHERE id = ?", (locatar_id,))  # fete, cartele: CASCADE
        return True

    # ------------------------------------------------------------ fețe

    def salveaza_fata(self, locatar_id: int, embedding: list[float]) -> int:
        if not self._exec("SELECT 1 FROM locatari WHERE id = ?", (locatar_id,)).fetchone():
            raise EroareDate("Locatar inexistent")
        if not embedding or not all(isinstance(x, (int, float)) for x in embedding):
            raise EroareDate("Embedding invalid")
        cur = self._exec(
            "INSERT INTO fete (locatar_id, embedding, creat_la) VALUES (?, ?, ?)",
            (locatar_id, self._criptor.cripteaza([float(x) for x in embedding]), time.time()),
        )
        return cur.lastrowid

    def toate_fetele(self) -> list[dict]:
        return [
            {"locatar_id": r["locatar_id"], "embedding": self._criptor.decripteaza(r["embedding"])}
            for r in self._exec("SELECT locatar_id, embedding FROM fete ORDER BY id").fetchall()
        ]

    # ------------------------------------------------------------ cartele RFID

    def _amprenta_cartela(self, uid: str) -> str:
        """UID-ul (4, 7 sau 10 octeți, în hex) nu se salvează: doar un HMAC al lui,
        ca la PIN. Cine fură baza de date nu poate clona cartelele."""
        uid = str(uid).strip().upper()
        if not re.fullmatch(r"(?:[0-9A-F]{2}){4,10}", uid):
            raise EroareDate("UID de cartelă invalid")
        cheie = hashlib.sha256(b"amprenta-cartela|" + self._secret_pin.encode()).digest()
        return hmac.new(cheie, uid.encode(), hashlib.sha256).hexdigest()

    def adauga_cartela(self, locatar_id: int, uid: str) -> int:
        amprenta = self._amprenta_cartela(uid)
        if not self._exec("SELECT 1 FROM locatari WHERE id = ?", (locatar_id,)).fetchone():
            raise EroareDate("Locatar inexistent")
        try:
            cur = self._exec(
                "INSERT INTO cartele (locatar_id, amprenta, creata_la) VALUES (?, ?, ?)",
                (locatar_id, amprenta, time.time()),
            )
        except sqlite3.IntegrityError:
            raise EroareDate("Cartela este deja înregistrată") from None
        return cur.lastrowid

    def gaseste_dupa_cartela(self, uid: str) -> dict | None:
        try:
            amprenta = self._amprenta_cartela(uid)
        except EroareDate:
            return None
        r = self._exec("SELECT locatar_id FROM cartele WHERE amprenta = ?", (amprenta,)).fetchone()
        return self.locatar(r["locatar_id"]) if r else None

    def sterge_cartele(self, locatar_id: int) -> int:
        return self._exec("DELETE FROM cartele WHERE locatar_id = ?", (locatar_id,)).rowcount

    # ------------------------------------------------------------ citiri

    def salveaza_citire(self, citire: dict, timp: float | None = None) -> None:
        valori = [citire.get(c) for c in CAMPURI_CITIRE]
        self._exec(
            f"INSERT INTO citiri (camera, timp, {', '.join(CAMPURI_CITIRE)}) "
            f"VALUES (?, ?, {', '.join('?' * len(CAMPURI_CITIRE))})",
            (citire["camera"], time.time() if timp is None else timp, *valori),
        )

    def istoric(self, camera: str, de_la: float, max_puncte: int = 500) -> list[dict]:
        """Citirile unei camere de la `de_la` încoace, mediate în cel mult max_puncte intervale."""
        acum = time.time()
        pas = max((acum - de_la) / max_puncte, 1.0)
        randuri = self._exec(
            """SELECT CAST((timp - ?) / ? AS INTEGER) AS grup, MIN(timp) AS timp,
                      ROUND(AVG(t), 1) AS t, ROUND(AVG(h)) AS h, ROUND(AVG(gaz)) AS gaz,
                      ROUND(AVG(co)) AS co, ROUND(AVG(aer)) AS aer
               FROM citiri WHERE camera = ? AND timp >= ?
               GROUP BY grup ORDER BY grup""",
            (de_la, pas, camera, de_la),
        ).fetchall()
        return [{k: r[k] for k in ("timp", "t", "h", "gaz", "co", "aer")} for r in randuri]

    def curata_citiri_vechi(self, zile: int = 7) -> int:
        return self._exec("DELETE FROM citiri WHERE timp < ?", (time.time() - zile * 86400,)).rowcount

    # ------------------------------------------------------------ alerte

    def salveaza_alerta(self, alerta: dict) -> None:
        """Primește mesajul {"tip":"alerta", ...} de la motorul de reguli (id-ul vine din motor)."""
        locatar_id = alerta.get("locatar_id")
        if locatar_id is not None and not self._exec(
            "SELECT 1 FROM locatari WHERE id = ?", (locatar_id,)
        ).fetchone():
            locatar_id = None
        self._exec(
            """INSERT OR REPLACE INTO alerte (id, timp, nivel, regula, camera, locatar_id, mesaj)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                alerta["id"], alerta.get("timp") or time.time(), alerta.get("nivel", "info"),
                alerta.get("regula"), alerta.get("camera"), locatar_id, alerta.get("mesaj", ""),
            ),
        )

    def confirma_alerta(self, alerta_id: int, utilizator: str) -> dict | None:
        cur = self._exec(
            """UPDATE alerte SET confirmata = 1, confirmata_de = ?, confirmata_la = ?
               WHERE id = ? AND confirmata = 0""",
            (utilizator, time.time(), alerta_id),
        )
        if cur.rowcount == 0 and self.alerta(alerta_id) is None:
            return None
        return self.alerta(alerta_id)

    def rezolva_alerta(self, alerta_id: int) -> None:
        self._exec("UPDATE alerte SET rezolvata_la = ? WHERE id = ?", (time.time(), alerta_id))

    def alerta(self, alerta_id: int) -> dict | None:
        r = self._exec("SELECT * FROM alerte WHERE id = ?", (alerta_id,)).fetchone()
        return _alerta(r) if r else None

    def lista_alerte(self, neconfirmate: bool = False, limita: int = 50) -> list[dict]:
        sql = "SELECT * FROM alerte"
        if neconfirmate:
            sql += " WHERE confirmata = 0"
        sql += " ORDER BY timp DESC, id DESC LIMIT ?"
        return [_alerta(r) for r in self._exec(sql, (max(1, min(limita, 500)),)).fetchall()]

    def max_id_alerta(self) -> int:
        return self._exec("SELECT COALESCE(MAX(id), 0) FROM alerte").fetchone()[0]

    # ------------------------------------------------------------ jurnal de acces (lanț de hash-uri)

    def adauga_jurnal(self, utilizator: str, actiune: str, rezultat: str) -> None:
        """Fiecare intrare conține hash-ul celei anterioare: o modificare rupe lanțul (2.12)."""
        with self._tranzactie() as con:
            ultim = con.execute("SELECT hash FROM jurnal_acces ORDER BY id DESC LIMIT 1").fetchone()
            anterior = ultim["hash"] if ultim else HASH_ZERO
            timp = time.time()
            h = _hash_jurnal(anterior, timp, utilizator, actiune, rezultat)
            con.execute(
                """INSERT INTO jurnal_acces (timp, utilizator, actiune, rezultat, hash_anterior, hash)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (timp, utilizator, actiune, rezultat, anterior, h),
            )

    def jurnal(self, limita: int = 100) -> list[dict]:
        randuri = self._exec(
            "SELECT id, timp, utilizator, actiune, rezultat, hash_anterior, hash FROM jurnal_acces ORDER BY id DESC LIMIT ?",
            (max(1, min(limita, 1000)),),
        ).fetchall()
        return [dict(r) for r in randuri]

    # ------------------------------------------------------------ remindere (interfața)

    def remindere(self) -> list:
        r = self._exec("SELECT date FROM remindere WHERE id = 1").fetchone()
        lista = self._criptor.decripteaza(r["date"]) if r else None
        return lista if isinstance(lista, list) else []

    def salveaza_remindere(self, lista: list) -> None:
        self._exec("INSERT INTO remindere (id, date) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date",
                   (self._criptor.cripteaza(lista),))

    def verifica_jurnal(self) -> tuple[bool, int | None]:
        """(True, None) dacă lanțul e intact, altfel (False, id-ul primei intrări compromise)."""
        anterior = HASH_ZERO
        for r in self._exec("SELECT * FROM jurnal_acces ORDER BY id").fetchall():
            asteptat = _hash_jurnal(anterior, r["timp"], r["utilizator"], r["actiune"], r["rezultat"])
            if r["hash_anterior"] != anterior or r["hash"] != asteptat:
                return False, r["id"]
            anterior = r["hash"]
        return True, None

    # ------------------------------------------------------------ pene de curent

    def incepe_pana(self, timp: float | None = None) -> int:
        cur = self._exec(
            "INSERT INTO evenimente_curent (inceput) VALUES (?)", (time.time() if timp is None else timp,)
        )
        return cur.lastrowid

    def termina_pana(self, jurnal_arduino: dict | None, timp: float | None = None) -> dict | None:
        r = self._exec(
            "SELECT id FROM evenimente_curent WHERE sfarsit IS NULL ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if r is None:
            return None
        self._exec(
            "UPDATE evenimente_curent SET sfarsit = ?, jurnal_arduino = ? WHERE id = ?",
            (time.time() if timp is None else timp, json.dumps(jurnal_arduino), r["id"]),
        )
        return self.pana(r["id"])

    def adauga_pana(self, inceput: float, sfarsit: float, jurnal_arduino: dict | None) -> dict | None:
        """O pană încheiată cât timp Pi-ul era oprit (aflată din jurnalul Arduino la repornire)."""
        cur = self._exec(
            "INSERT INTO evenimente_curent (inceput, sfarsit, jurnal_arduino) VALUES (?, ?, ?)",
            (inceput, sfarsit, json.dumps(jurnal_arduino)),
        )
        return self.pana(cur.lastrowid)

    def checkpoint(self) -> None:
        """Scrie tot din jurnalul WAL în fișierul principal (înainte de o oprire)."""
        with self._lacat:
            self._con.execute("PRAGMA wal_checkpoint(TRUNCATE)")

    def pana(self, pana_id: int) -> dict | None:
        r = self._exec("SELECT * FROM evenimente_curent WHERE id = ?", (pana_id,)).fetchone()
        if r is None:
            return None
        d = dict(r)
        d["jurnal_arduino"] = json.loads(d["jurnal_arduino"]) if d["jurnal_arduino"] else None
        return d


# ---------------------------------------------------------------- ajutoare

class _Tranzactie:
    def __init__(self, con: sqlite3.Connection, lacat: threading.RLock):
        self._con, self._lacat = con, lacat

    def __enter__(self) -> sqlite3.Connection:
        self._lacat.acquire()
        self._con.execute("BEGIN IMMEDIATE")
        return self._con

    def __exit__(self, tip, *_):
        try:
            self._con.execute("ROLLBACK" if tip else "COMMIT")
        finally:
            self._lacat.release()


def _categorii_text(categorii) -> str:
    if isinstance(categorii, str):
        categorii = categorii.split(",")
    return ",".join(c.strip() for c in categorii if c and c.strip())


def _locatar_public(r: sqlite3.Row) -> dict:
    return {
        "id": r["id"],
        "nume": r["nume"],
        "rol": r["rol"],
        "categorii": [c for c in r["categorii"].split(",") if c],
        "varsta": r["varsta"],
        "are_fata": bool(r["are_fata"]),
        "are_cartela": bool(r["are_cartela"]),
    }


def _alerta(r: sqlite3.Row) -> dict:
    d = dict(r)
    d["confirmata"] = bool(d["confirmata"])
    return d


def _hash_jurnal(anterior: str, timp: float, utilizator: str, actiune: str, rezultat: str) -> str:
    continut = json.dumps([anterior, repr(timp), utilizator, actiune, rezultat], ensure_ascii=False)
    return hashlib.sha256(continut.encode("utf-8")).hexdigest()
