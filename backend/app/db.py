"""Baza de date SQLite (2.4), în modul WAL (2.5), cu TOATE datele personale criptate (2.11).

O singură conexiune, protejată de un lacăt: e scrisă din firul serialului
și citită din rutele API. Timpii se salvează ca secunde (time.time()).

Criptarea (app/seif.py): numele, profilurile, datele medicale, fețele, citirile senzorilor,
alertele, jurnalul de acces, penele de curent și reminderele se scriu criptate. Se pot citi
doar cât timp stick-ul cu cheia e în Raspberry Pi. Fără stick, casa scrie mai departe
(siguranța merge), dar citirea dă DateBlocate.

Rămân în clar doar ce trebuie căutat fără cheie și nu spune nimic despre persoană:
id-uri, timpi, rolul (pentru drepturi), hash-urile PIN-urilor și ale cartelelor (Argon2 / HMAC),
nivelul alertei și numele camerei pentru citiri (pentru căutarea istoricului).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import sqlite3
import threading
import time
from pathlib import Path

from app.pin import amprenta_pin, hash_pin, valideaza_pin, verifica_pin
from app.seif import (ARGON2, DateBlocate, EroareCriptare, Seif, amprenta_cheie_acces, deschide_recuperare,
                      genereaza_pereche, genereaza_parola_recuperare, invelire_recuperare)

log = logging.getLogger(__name__)

ROLURI = ("admin", "locatar", "vizitator")
NIVELURI = ("info", "atentie", "urgenta")
HASH_ZERO = "0" * 64
# Cont tehnic: ține o cartelă „de casă”. Deschide ușa, dar nu apare în lista de persoane,
# pe planul casei și nu e luat în seamă de reguli (nu e „cineva care se mișcă prin casă”).
CONT_TEHNIC = "cont_tehnic"

# Categoriile care înseamnă dizabilitate (algoritm/profiluri.py CATEGORII). Vârstnic, copil sau bolile
# cronice nu intră aici. Le folosesc: accesul redus în interfață și ușa deschisă cu fața.
DIZABILITATI = frozenset({"imobilizat", "mobilitate_redusa", "deficiente_auz", "dementa",
                          "orb", "scaun_rotile", "amputat"})
MESAJ_BLOCAT = "Detalii criptate: introdu stick-ul cu cheia în Raspberry Pi"

SCHEMA = """
CREATE TABLE IF NOT EXISTS locatari (
    id                INTEGER PRIMARY KEY,
    nume              TEXT NOT NULL,               -- CRIPTAT
    rol               TEXT NOT NULL CHECK (rol IN ('admin','locatar','vizitator')),
    categorii         TEXT NOT NULL DEFAULT '',    -- CRIPTAT (profilul de risc: date medicale)
    varsta            INTEGER,                     -- CRIPTAT
    date_medicale     BLOB,                        -- CRIPTAT
    contact_urgenta   BLOB,                        -- CRIPTAT
    pin_hash          TEXT,                        -- Argon2
    pin_amprenta      TEXT UNIQUE,                 -- HMAC, pentru căutare și unicitate
    creat_la          REAL NOT NULL,
    pin_criptat       BLOB,                        -- CRIPTAT: PIN-ul, ca adminul să-l poată vedea (doar cu stick)
    usa_fata          INTEGER NOT NULL DEFAULT 1   -- ușa se deschide la recunoașterea feței (doar cu dizabilitate)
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
    t REAL, h REAL, gaz INTEGER, co INTEGER, aer INTEGER,          -- goale: valorile stau în `date`
    flacara INTEGER, pir INTEGER, apa INTEGER, pat INTEGER, curent INTEGER,
    date     BLOB                                   -- CRIPTAT: valorile senzorilor
);
CREATE INDEX IF NOT EXISTS idx_citiri_camera_timp ON citiri(camera, timp);

CREATE TABLE IF NOT EXISTS alerte (
    id             INTEGER PRIMARY KEY,           -- vine din motorul de reguli
    timp           REAL NOT NULL,
    nivel          TEXT NOT NULL,
    regula         TEXT,                          -- CRIPTAT
    camera         TEXT,                          -- CRIPTAT
    locatar_id     INTEGER REFERENCES locatari(id) ON DELETE SET NULL,
    mesaj          TEXT NOT NULL,                 -- CRIPTAT
    confirmata     INTEGER NOT NULL DEFAULT 0,
    confirmata_de  TEXT,                          -- CRIPTAT
    confirmata_la  REAL,
    rezolvata_la   REAL
);
CREATE INDEX IF NOT EXISTS idx_alerte_timp ON alerte(timp);

CREATE TABLE IF NOT EXISTS jurnal_acces (
    id             INTEGER PRIMARY KEY,
    timp           REAL NOT NULL,
    utilizator     TEXT NOT NULL,                 -- CRIPTAT
    actiune        TEXT NOT NULL,                 -- CRIPTAT
    rezultat       TEXT NOT NULL,                 -- CRIPTAT
    hash_anterior  TEXT NOT NULL,
    hash           TEXT NOT NULL                  -- peste textul în clar: se verifică doar cu stick-ul
);

CREATE TABLE IF NOT EXISTS evenimente_curent (
    id              INTEGER PRIMARY KEY,
    inceput         REAL NOT NULL,
    sfarsit         REAL,
    jurnal_arduino  TEXT                           -- CRIPTAT: JSON primit la LOG:CITESTE
);

CREATE TABLE IF NOT EXISTS remindere (
    id    INTEGER PRIMARY KEY CHECK (id = 1),      -- o singură listă, a casei
    date  BLOB NOT NULL                            -- CRIPTAT: lista de remindere a interfeței (medicamente!)
);

CREATE TABLE IF NOT EXISTS model_rutina (
    id    INTEGER PRIMARY KEY CHECK (id = 1),      -- un singur model, al casei
    date  BLOB NOT NULL                            -- CRIPTAT: rutina casei + pragurile învățate (când e cineva acasă)
);

CREATE TABLE IF NOT EXISTS spotify (
    id    INTEGER PRIMARY KEY CHECK (id = 1),      -- un singur cont Spotify, al casei
    date  BLOB NOT NULL                            -- CRIPTAT: tokenul de reîmprospătare
);

CREATE TABLE IF NOT EXISTS chei_date (
    id        BLOB PRIMARY KEY,                    -- id-ul din fiecare valoare criptată
    invelita  BLOB NOT NULL,                       -- cheia de date, criptată cu cheia publică a casei
    creata_la REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
    cheie   TEXT PRIMARY KEY,                      -- "publica" | "recuperare" | "mod_simplu" | "acces_distanta"
    valoare TEXT NOT NULL                          -- JSON; nimic secret în clar (vezi docs/securitate.md)
);
"""

CAMPURI_CITIRE = ("t", "h", "gaz", "co", "aer", "flacara", "pir", "apa", "pat", "curent")
CAMPURI_ISTORIC = ("t", "h", "gaz", "co", "aer")

# Ce se migrează la pornire (datele scrise înainte de stick): (tabel, coloană, ce era înainte)
#   text = în clar (text), json = text JSON, categorii = "a,b", numar = în clar, fernet = criptat Fernet
DE_MIGRAT = (
    ("locatari", "nume", "text"), ("locatari", "categorii", "categorii"), ("locatari", "varsta", "numar"),
    ("locatari", "date_medicale", "fernet"), ("locatari", "contact_urgenta", "fernet"),
    ("fete", "embedding", "fernet"),
    ("alerte", "regula", "text"), ("alerte", "camera", "text"), ("alerte", "mesaj", "text"),
    ("alerte", "confirmata_de", "text"),
    ("jurnal_acces", "utilizator", "text"), ("jurnal_acces", "actiune", "text"),
    ("jurnal_acces", "rezultat", "text"),
    ("evenimente_curent", "jurnal_arduino", "json"),
    ("remindere", "date", "fernet"),
)


class _Rezultat:
    """Rezultatul lui BazaDate._exec, deja citit: fetchone / fetchall / iterare, rowcount, lastrowid."""
    __slots__ = ("_randuri", "rowcount", "lastrowid")

    def __init__(self, cursor: sqlite3.Cursor):
        self._randuri = cursor.fetchall() if cursor.description else []
        self.rowcount = cursor.rowcount
        self.lastrowid = cursor.lastrowid

    def fetchone(self):
        return self._randuri[0] if self._randuri else None

    def fetchall(self) -> list:
        return list(self._randuri)

    def __iter__(self):
        return iter(self._randuri)


class EroareDate(ValueError):
    """Date invalide trimise de client (de ex. PIN deja folosit)."""


class BazaDate:
    def __init__(self, cale: str | Path, seif: Seif, secret_pin: str):
        self.seif = seif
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
            # ștergerea suprascrie conținutul cu zerouri (datele șterse nu rămân în fișier)
            self._con.execute("PRAGMA secure_delete=ON")
            self._con.executescript(SCHEMA)
            coloane = {r["name"] for r in self._con.execute("PRAGMA table_info(citiri)")}
            if "date" not in coloane:  # baze create înainte de criptarea citirilor
                self._con.execute("ALTER TABLE citiri ADD COLUMN date BLOB")
            coloane = {r["name"] for r in self._con.execute("PRAGMA table_info(locatari)")}
            if "pin_criptat" not in coloane:  # baze create înainte ca adminul să poată vedea PIN-urile
                self._con.execute("ALTER TABLE locatari ADD COLUMN pin_criptat BLOB")
            if "usa_fata" not in coloane:  # baze create înainte de ușa deschisă cu fața
                self._con.execute("ALTER TABLE locatari ADD COLUMN usa_fata INTEGER NOT NULL DEFAULT 1")
        seif.leaga_depozit(self)
        self._incarca_publica()
        self.migreaza()

    def inchide(self) -> None:
        with self._lacat:
            self._con.close()

    def _exec(self, sql: str, params=()) -> "_Rezultat":
        """Execută și citește rândurile TOT sub lacăt. Conexiunea e una singură pentru toate firele
        (rutele sincrone rulează în fire separate): un cursor citit după eliberarea lacătului putea
        fi golit de cererea altui fir -> „niciun rând” (ex. rolul contului -> 401 fals)."""
        with self._lacat:
            return _Rezultat(self._con.execute(sql, params))

    def _tranzactie(self):
        """with self._tranzactie(): ... -> totul sau nimic."""
        return _Tranzactie(self._con, self._lacat)

    @property
    def mod_jurnal(self) -> str:
        return self._exec("PRAGMA journal_mode").fetchone()[0]

    # ------------------------------------------------------------ criptare

    def _c(self, valoare, context: str):
        return self.seif.cripteaza(valoare, context)

    def _d(self, date, context: str):
        return self.seif.decripteaza(date, context)

    @property
    def deblocat(self) -> bool:
        return self.seif.deblocat

    def salveaza_cheie(self, id_cheie: bytes, invelita: bytes) -> None:
        self._exec("INSERT INTO chei_date (id, invelita, creata_la) VALUES (?, ?, ?)",
                   (id_cheie, invelita, time.time()))

    def cheie_invelita(self, id_cheie: bytes) -> bytes | None:
        r = self._exec("SELECT invelita FROM chei_date WHERE id = ?", (id_cheie,)).fetchone()
        return r["invelita"] if r else None

    # ------------------------------------------------------------ cheia casei și recuperarea

    def _meta(self, cheie: str):
        r = self._exec("SELECT valoare FROM meta WHERE cheie = ?", (cheie,)).fetchone()
        return json.loads(r["valoare"]) if r else None

    @staticmethod
    def _scrie_meta(con: sqlite3.Connection, cheie: str, valoare) -> None:
        con.execute("INSERT INTO meta (cheie, valoare) VALUES (?, ?) "
                    "ON CONFLICT(cheie) DO UPDATE SET valoare = excluded.valoare", (cheie, json.dumps(valoare)))

    # ------------------------------------------------------------ modul simplu (interfața)

    def mod_simplu(self) -> bool:
        """Modul simplu al ecranului (persoane cu dizabilități): setat de aparținător. Nu e secret."""
        return self._meta("mod_simplu") is True

    def seteaza_mod_simplu(self, activ: bool) -> None:
        with self._lacat:
            with self._tranzactie() as con:
                self._scrie_meta(con, "mod_simplu", bool(activ))

    # ------------------------------------------------------------ administrarea de pe telefon / laptop

    @property
    def are_cheie_distanta(self) -> bool:
        return self._meta("acces_distanta") is not None

    def cheie_distanta_noua(self) -> str:
        """Cheia cu care adminul intră în Administrație de pe telefon / laptop. Se arată o singură dată;
        aici rămâne doar amprenta ei (Argon2id). Una nouă o înlocuiește pe cea veche."""
        cheie = genereaza_parola_recuperare()
        sare = os.urandom(16)
        valoare = {"kdf": "argon2id", **ARGON2, "sare": base64.b64encode(sare).decode(),
                   "amprenta": base64.b64encode(amprenta_cheie_acces(cheie, sare)).decode(), "creata_la": time.time()}
        with self._lacat:
            with self._tranzactie() as con:
                self._scrie_meta(con, "acces_distanta", valoare)
        return cheie

    def verifica_cheie_distanta(self, cheie: str) -> bool:
        salvata = self._meta("acces_distanta")
        if not salvata:
            return False
        param = {k: salvata[k] for k in ("t", "m", "p")}
        calculata = amprenta_cheie_acces(cheie, base64.b64decode(salvata["sare"]), param)
        return hmac.compare_digest(calculata, base64.b64decode(salvata["amprenta"]))

    def sterge_cheie_distanta(self) -> None:
        with self._lacat:
            with self._tranzactie() as con:
                con.execute("DELETE FROM meta WHERE cheie = 'acces_distanta'")

    def _semnatura_publica(self, publica_b64: str) -> str:
        return semnatura_publica(self._secret_pin, publica_b64)

    def _incarca_publica(self) -> None:
        """Cheia publică actuală stă în baza de date (după o „cheie nouă” .env-ul are încă cheia veche).
        Prima pornire: se salvează cea din .env."""
        salvata = self._meta("publica")
        if salvata is None:
            with self._tranzactie() as con:
                self._scrie_meta(con, "publica", {"cheie": self.seif.publica_b64,
                                                  "semnatura": self._semnatura_publica(self.seif.publica_b64)})
            return
        if not hmac.compare_digest(str(salvata.get("semnatura", "")), self._semnatura_publica(str(salvata.get("cheie", "")))):
            raise RuntimeError("Cheia publică din baza de date a fost modificată (semnătură greșită)")
        self.seif.seteaza_publica(salvata["cheie"])

    @property
    def are_recuperare(self) -> bool:
        return self._meta("recuperare") is not None

    def deschide_cu_recuperare(self, parola: str) -> bytes:
        """Cheia privată, din parola de recuperare (EroareStick dacă e greșită). Nu deblochează."""
        invelire = self._meta("recuperare")
        if invelire is None:
            raise EroareCriptare("Nu există parolă de recuperare pe acest sistem")
        return deschide_recuperare(invelire, parola)

    def parola_recuperare_noua(self) -> str:
        """Parola veche nu mai merge. Doar cu seiful deblocat."""
        parola = genereaza_parola_recuperare()
        invelire = invelire_recuperare(self.seif.privata(), parola)
        with self._tranzactie() as con:
            self._scrie_meta(con, "recuperare", invelire)
        return parola

    def cheie_noua(self) -> str:
        """Stick pierdut: cheie nouă pentru toată casa. Toate cheile de date se reînvelesc cu ea,
        deci stick-ul vechi și parola veche nu mai deschid nimic. Întoarce parola de recuperare nouă."""
        self.seif.privata()  # DateBlocate dacă nu e deblocat (cu stick sau cu parola de recuperare)
        privata_noua, publica_noua = genereaza_pereche()
        octeti_publici = base64.b64decode(publica_noua)
        parola = genereaza_parola_recuperare()
        invelire = invelire_recuperare(privata_noua, parola)
        # lacătul bazei rămâne ținut până trece și seiful pe cheia nouă: nicio cheie de date
        # nu poate fi salvată între timp pentru cheia veche
        with self._lacat:
            with self._tranzactie() as con:
                for r in con.execute("SELECT id, invelita FROM chei_date").fetchall():
                    cheie_date = self.seif.desface_cheie(r["invelita"], r["id"])
                    con.execute("UPDATE chei_date SET invelita = ? WHERE id = ?",
                                (self.seif.inveleste_pentru(octeti_publici, cheie_date, r["id"]), r["id"]))
                self._scrie_meta(con, "publica", {"cheie": publica_noua,
                                                  "semnatura": self._semnatura_publica(publica_noua)})
                self._scrie_meta(con, "recuperare", invelire)
            self.seif.inlocuieste_cheia(privata_noua)
            # învelirile vechi nu rămân în jurnalul WAL (secure_delete le-a șters din fișierul principal)
            self._con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        log.warning("Cheia casei a fost schimbată")
        return parola

    def migreaza(self) -> int:
        """Criptează ce a fost scris înainte de stick. Merge fără stick (doar cheia publică).
        Întoarce câte valori a criptat."""
        n = 0
        with self._tranzactie() as con:
            for tabel, coloana, forma in DE_MIGRAT:
                for r in con.execute(f"SELECT id, {coloana} AS v FROM {tabel} WHERE {coloana} IS NOT NULL").fetchall():
                    v = r["v"]
                    if self.seif.e_criptat(v):
                        continue
                    if forma == "fernet":
                        try:
                            v = self.seif.citeste_vechi(v)
                        except EroareCriptare as e:
                            log.error("Migrare %s.%s #%s: %s", tabel, coloana, r["id"], e)
                            continue
                    elif forma == "categorii":
                        v = [x for x in str(v).split(",") if x]
                    elif forma == "json":
                        v = json.loads(v)
                    con.execute(f"UPDATE {tabel} SET {coloana} = ? WHERE id = ?",
                                (self._c(v, f"{tabel}.{coloana}"), r["id"]))
                    n += 1
            vechi = con.execute(f"SELECT id, {', '.join(CAMPURI_CITIRE)} FROM citiri WHERE date IS NULL").fetchall()
            for r in vechi:
                valori = {k: r[k] for k in CAMPURI_CITIRE if r[k] is not None}
                con.execute(f"UPDATE citiri SET date = ?, {', '.join(f'{k} = NULL' for k in CAMPURI_CITIRE)} "
                            "WHERE id = ?", (self._c(valori, "citiri.date"), r["id"]))
                n += 1
        if n:
            log.warning("Migrare: %d valori scrise înainte de stick au fost criptate", n)
        return n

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
                                     contact_urgenta, pin_hash, pin_amprenta, creat_la, pin_criptat)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                self._c(str(nume).strip(), "locatari.nume"), rol,
                self._c(_lista_categorii(categorii), "locatari.categorii"),
                self._c(varsta, "locatari.varsta"),
                self._c(date_medicale, "locatari.date_medicale"),
                self._c(contact_urgenta, "locatari.contact_urgenta"),
                pin_hash, amprenta, time.time(),
                self._c(pin, "locatari.pin") if pin is not None else None,
            ),
        )
        return cur.lastrowid

    def _locatar_public(self, r: sqlite3.Row) -> dict:
        """Fără stick: persoana apare ca „Locatar #id”, fără profil (motorul folosește profilul general)."""
        rezultat = {"id": r["id"], "rol": r["rol"], "are_fata": bool(r["are_fata"]),
                    "are_cartela": bool(r["are_cartela"]), "usa_fata": bool(r["usa_fata"])}
        if not self.deblocat:
            return {**rezultat, "nume": f"Locatar #{r['id']}", "categorii": [], "varsta": None,
                    "date_blocate": True}
        return {**rezultat, "nume": self._d(r["nume"], "locatari.nume"),
                "categorii": self._d(r["categorii"], "locatari.categorii") or [],
                "varsta": self._d(r["varsta"], "locatari.varsta")}

    def lista_locatari(self, cu_tehnice: bool = False) -> list[dict]:
        """Fără date sensibile. Conturile tehnice (cartela de casă) nu apar, dacă nu se cer."""
        randuri = self._exec(
            """SELECT l.id, l.nume, l.rol, l.categorii, l.varsta, l.usa_fata,
                      EXISTS(SELECT 1 FROM fete f WHERE f.locatar_id = l.id) AS are_fata,
                      EXISTS(SELECT 1 FROM cartele c WHERE c.locatar_id = l.id) AS are_cartela
               FROM locatari l ORDER BY l.id"""
        ).fetchall()
        lista = [self._locatar_public(r) for r in randuri]
        return lista if cu_tehnice else [l for l in lista if CONT_TEHNIC not in l["categorii"]]

    def locatar(self, locatar_id: int, cu_date_sensibile: bool = False) -> dict | None:
        r = self._exec(
            """SELECT l.*, EXISTS(SELECT 1 FROM fete f WHERE f.locatar_id = l.id) AS are_fata,
                      EXISTS(SELECT 1 FROM cartele c WHERE c.locatar_id = l.id) AS are_cartela
               FROM locatari l WHERE l.id = ?""",
            (locatar_id,),
        ).fetchone()
        if r is None:
            return None
        rezultat = self._locatar_public(r)
        if cu_date_sensibile:
            rezultat["date_medicale"] = self._d(r["date_medicale"], "locatari.date_medicale")
            rezultat["contact_urgenta"] = self._d(r["contact_urgenta"], "locatari.contact_urgenta")
        return rezultat

    def rol_locatar(self, locatar_id: int) -> str | None:
        """Rolul actual (în clar, fără stick). None = locatarul nu mai există."""
        r = self._exec("SELECT rol FROM locatari WHERE id = ?", (locatar_id,)).fetchone()
        return r["rol"] if r else None

    def primul_admin(self) -> int | None:
        """Id-ul primului cont de admin (rolul e în clar, merge și fără stick)."""
        r = self._exec("SELECT id FROM locatari WHERE rol = 'admin' ORDER BY id LIMIT 1").fetchone()
        return r["id"] if r else None

    def seteaza_usa_fata(self, locatar_id: int, pornit: bool) -> bool:
        """Comutatorul adminului: ușa se deschide sau nu la recunoașterea feței. False = nu există."""
        return self._exec("UPDATE locatari SET usa_fata = ? WHERE id = ?",
                          (1 if pornit else 0, locatar_id)).rowcount > 0

    def schimba_pin(self, locatar_id: int, pin: str) -> None:
        """PIN nou pentru un cont (scripts/schimba_pin.py). EroareDate dacă e invalid sau folosit."""
        try:
            pin = valideaza_pin(pin)
        except ValueError as e:
            raise EroareDate(str(e)) from None
        amprenta = amprenta_pin(pin, self._secret_pin)
        criptat = self._c(pin, "locatari.pin")   # cu cheia publică: merge și fără stick
        with self._tranzactie() as con:
            alt = con.execute("SELECT id FROM locatari WHERE pin_amprenta = ?", (amprenta,)).fetchone()
            if alt and alt["id"] != locatar_id:
                raise EroareDate("PIN-ul este deja folosit")
            if con.execute("UPDATE locatari SET pin_hash = ?, pin_amprenta = ?, pin_criptat = ? WHERE id = ?",
                           (hash_pin(pin), amprenta, criptat, locatar_id)).rowcount == 0:
                raise EroareDate("Locatar inexistent")

    def pin_locatar(self, locatar_id: int) -> str | None:
        """PIN-ul în clar, pentru admin (doar cu datele deblocate). None: PIN pus înainte ca sistemul
        să-l păstreze criptat (doar hash) sau cont fără PIN; se vede după ce i se pune unul nou."""
        if not self.deblocat:
            raise DateBlocate()
        r = self._exec("SELECT pin_criptat FROM locatari WHERE id = ?", (locatar_id,)).fetchone()
        if r is None:
            raise EroareDate("Locatar inexistent")
        return self._d(r["pin_criptat"], "locatari.pin") if r["pin_criptat"] is not None else None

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
        alertele rămân pentru istoric, dar fără nume. Cere stick-ul (numele e criptat)."""
        r = self._exec("SELECT nume FROM locatari WHERE id = ?", (locatar_id,)).fetchone()
        if r is None:
            return False
        nume = self._d(r["nume"], "locatari.nume")
        with self._tranzactie() as con:
            for a in con.execute("SELECT id, mesaj FROM alerte WHERE locatar_id = ?", (locatar_id,)).fetchall():
                mesaj = str(self._d(a["mesaj"], "alerte.mesaj")).replace(nume, "Locatar șters")
                con.execute("UPDATE alerte SET mesaj = ? WHERE id = ?", (self._c(mesaj, "alerte.mesaj"), a["id"]))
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
            (locatar_id, self._c([float(x) for x in embedding], "fete.embedding"), time.time()),
        )
        return cur.lastrowid

    def toate_fetele(self) -> list[dict]:
        """Fără stick: nicio față (recunoașterea facială e oprită până revine cheia)."""
        if not self.deblocat:
            return []
        return [
            {"locatar_id": r["locatar_id"], "embedding": self._d(r["embedding"], "fete.embedding")}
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
        valori = {c: citire[c] for c in CAMPURI_CITIRE if citire.get(c) is not None}
        self._exec(
            "INSERT INTO citiri (camera, timp, date) VALUES (?, ?, ?)",
            (citire["camera"], time.time() if timp is None else timp, self._c(valori, "citiri.date")),
        )

    def istoric(self, camera: str, de_la: float, max_puncte: int = 500) -> list[dict]:
        """Citirile unei camere de la `de_la` încoace, mediate în cel mult max_puncte intervale.
        Valorile sunt criptate, deci media se face aici, după decriptare (cere stick-ul)."""
        if not self.deblocat:
            raise DateBlocate()
        acum = time.time()
        pas = max((acum - de_la) / max_puncte, 1.0)
        grupuri: dict[int, dict] = {}
        for r in self._exec("SELECT timp, date FROM citiri WHERE camera = ? AND timp >= ? ORDER BY timp",
                            (camera, de_la)).fetchall():
            valori = self._d(r["date"], "citiri.date") or {}
            g = grupuri.setdefault(int((r["timp"] - de_la) / pas), {"timp": r["timp"]})
            for k in CAMPURI_ISTORIC:
                if isinstance(valori.get(k), (int, float)):
                    g.setdefault(k, []).append(valori[k])
        rezultat = []
        for grup in sorted(grupuri):
            g = grupuri[grup]
            punct = {"timp": g["timp"]}
            for k in CAMPURI_ISTORIC:
                lista = g.get(k)
                punct[k] = round(sum(lista) / len(lista), 1 if k == "t" else 0) if lista else None
            rezultat.append(punct)
        return rezultat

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
                self._c(alerta.get("regula"), "alerte.regula"), self._c(alerta.get("camera"), "alerte.camera"),
                locatar_id, self._c(alerta.get("mesaj", ""), "alerte.mesaj"),
            ),
        )

    def confirma_alerta(self, alerta_id: int, utilizator: str) -> dict | None:
        cur = self._exec(
            """UPDATE alerte SET confirmata = 1, confirmata_de = ?, confirmata_la = ?
               WHERE id = ? AND confirmata = 0""",
            (self._c(utilizator, "alerte.confirmata_de"), time.time(), alerta_id),
        )
        if cur.rowcount == 0 and self.alerta(alerta_id) is None:
            return None
        return self.alerta(alerta_id)

    def rezolva_alerta(self, alerta_id: int) -> None:
        self._exec("UPDATE alerte SET rezolvata_la = ? WHERE id = ?", (time.time(), alerta_id))

    def _alerta(self, r: sqlite3.Row) -> dict:
        d = dict(r)
        d["confirmata"] = bool(d["confirmata"])
        if not self.deblocat:
            return {**d, "regula": None, "camera": None, "mesaj": MESAJ_BLOCAT, "confirmata_de": None,
                    "date_blocate": True}
        for k in ("regula", "camera", "mesaj", "confirmata_de"):
            d[k] = self._d(d[k], f"alerte.{k}")
        return d

    def alerta(self, alerta_id: int) -> dict | None:
        r = self._exec("SELECT * FROM alerte WHERE id = ?", (alerta_id,)).fetchone()
        return self._alerta(r) if r else None

    def lista_alerte(self, neconfirmate: bool = False, limita: int = 50) -> list[dict]:
        sql = "SELECT * FROM alerte"
        if neconfirmate:
            sql += " WHERE confirmata = 0"
        sql += " ORDER BY timp DESC, id DESC LIMIT ?"
        return [self._alerta(r) for r in self._exec(sql, (max(1, min(limita, 500)),)).fetchall()]

    def max_id_alerta(self) -> int:
        return self._exec("SELECT COALESCE(MAX(id), 0) FROM alerte").fetchone()[0]

    # ------------------------------------------------------------ jurnal de acces (lanț de hash-uri)

    def adauga_jurnal(self, utilizator: str, actiune: str, rezultat: str) -> None:
        """Fiecare intrare conține hash-ul celei anterioare: o modificare rupe lanțul (2.12).
        Se scrie și fără stick; textul e criptat, hash-ul e peste textul în clar."""
        with self._tranzactie() as con:
            ultim = con.execute("SELECT hash FROM jurnal_acces ORDER BY id DESC LIMIT 1").fetchone()
            anterior = ultim["hash"] if ultim else HASH_ZERO
            timp = time.time()
            h = _hash_jurnal(anterior, timp, utilizator, actiune, rezultat)
            con.execute(
                """INSERT INTO jurnal_acces (timp, utilizator, actiune, rezultat, hash_anterior, hash)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (timp, self._c(utilizator, "jurnal_acces.utilizator"), self._c(actiune, "jurnal_acces.actiune"),
                 self._c(rezultat, "jurnal_acces.rezultat"), anterior, h),
            )

    def _intrare_jurnal(self, r: sqlite3.Row) -> dict:
        d = dict(r)
        for k in ("utilizator", "actiune", "rezultat"):
            d[k] = self._d(d[k], f"jurnal_acces.{k}")
        return d

    def jurnal(self, limita: int = 100) -> list[dict]:
        randuri = self._exec(
            "SELECT id, timp, utilizator, actiune, rezultat, hash_anterior, hash FROM jurnal_acces ORDER BY id DESC LIMIT ?",
            (max(1, min(limita, 1000)),),
        ).fetchall()
        return [self._intrare_jurnal(r) for r in randuri]

    # ------------------------------------------------------------ remindere (interfața)

    def remindere(self) -> list:
        if not self.deblocat:  # și lista goală: interfața nu trebuie să creadă că nu sunt remindere
            raise DateBlocate()
        r = self._exec("SELECT date FROM remindere WHERE id = 1").fetchone()
        lista = self._d(r["date"], "remindere.date") if r else None
        return lista if isinstance(lista, list) else []

    def salveaza_remindere(self, lista: list) -> None:
        self._exec("INSERT INTO remindere (id, date) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date",
                   (self._c(lista, "remindere.date"),))

    # ------------------------------------------------------------ modelul învățat (algoritm)

    def model_rutina(self) -> dict | None:
        """Rutina casei și pragurile învățate. None: nu există încă sau datele sunt blocate."""
        if not self.deblocat:
            return None
        r = self._exec("SELECT date FROM model_rutina WHERE id = 1").fetchone()
        model = self._d(r["date"], "model_rutina.date") if r else None
        return model if isinstance(model, dict) else None

    def salveaza_model_rutina(self, model: dict) -> None:
        """Merge și fără stick: se criptează cu cheia publică (scripts/model_rutina.py)."""
        self._exec("INSERT INTO model_rutina (id, date) VALUES (1, ?) "
                   "ON CONFLICT(id) DO UPDATE SET date = excluded.date",
                   (self._c(model, "model_rutina.date"),))

    # ------------------------------------------------------------ Spotify (divertisment)

    def spotify_token(self) -> str | None:
        """Tokenul de reîmprospătare. None: neconectat sau datele blocate."""
        if not self.deblocat:
            return None
        r = self._exec("SELECT date FROM spotify WHERE id = 1").fetchone()
        token = self._d(r["date"], "spotify.date") if r else None
        return token if isinstance(token, str) else None

    def salveaza_spotify(self, token: str) -> None:
        self._exec("INSERT INTO spotify (id, date) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date",
                   (self._c(token, "spotify.date"),))

    def sterge_spotify(self) -> None:
        self._exec("DELETE FROM spotify WHERE id = 1")

    def schimba_rol(self, locatar_id: int, rol: str) -> None:
        """scripts/schimba_rol.py. Casa nu rămâne niciodată fără administrator."""
        if rol not in ("admin", "locatar", "vizitator"):
            raise EroareDate("Rol necunoscut")
        with self._tranzactie() as con:
            r = con.execute("SELECT rol FROM locatari WHERE id = ?", (locatar_id,)).fetchone()
            if r is None:
                raise EroareDate("Locatar inexistent")
            if r["rol"] == "admin" and rol != "admin":
                ramasi = con.execute("SELECT COUNT(*) FROM locatari WHERE rol = 'admin' AND id != ?",
                                     (locatar_id,)).fetchone()[0]
                if ramasi == 0:
                    raise EroareDate("E ultimul administrator: faceți întâi alt cont admin")
            con.execute("UPDATE locatari SET rol = ? WHERE id = ?", (rol, locatar_id))

    def verifica_jurnal(self) -> tuple[bool, int | None]:
        """(True, None) dacă lanțul e intact, altfel (False, id-ul primei intrări compromise).
        O valoare criptată modificată se vede și ea: nu se mai decriptează."""
        anterior = HASH_ZERO
        for r in self._exec("SELECT * FROM jurnal_acces ORDER BY id").fetchall():
            try:
                d = self._intrare_jurnal(r)
            except EroareCriptare:
                return False, r["id"]
            asteptat = _hash_jurnal(anterior, d["timp"], d["utilizator"], d["actiune"], d["rezultat"])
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
            (time.time() if timp is None else timp, self._c(jurnal_arduino, "evenimente_curent.jurnal_arduino"),
             r["id"]),
        )
        return self.pana(r["id"])

    def adauga_pana(self, inceput: float, sfarsit: float, jurnal_arduino: dict | None) -> dict | None:
        """O pană încheiată cât timp Pi-ul era oprit (aflată din jurnalul Arduino la repornire)."""
        cur = self._exec(
            "INSERT INTO evenimente_curent (inceput, sfarsit, jurnal_arduino) VALUES (?, ?, ?)",
            (inceput, sfarsit, self._c(jurnal_arduino, "evenimente_curent.jurnal_arduino")),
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
        d["jurnal_arduino"] = (self._d(d["jurnal_arduino"], "evenimente_curent.jurnal_arduino")
                               if self.deblocat else None)
        return d


# ---------------------------------------------------------------- cheia casei (pentru scripts/creeaza_stick.py)

def semnatura_publica(secret: str, publica_b64: str) -> str:
    """Cine poate scrie în fișierul bazei nu își poate pune cheia lui ca să primească datele noi."""
    return hmac.new(secret.encode(), b"meta.publica|" + publica_b64.encode(), hashlib.sha256).hexdigest()


def publica_salvata(cale: str | Path) -> str | None:
    """Cheia publică actuală a casei, din baza de date (None dacă baza sau cheia nu există)."""
    if str(cale) == ":memory:" or not Path(cale).exists():
        return None
    con = sqlite3.connect(str(cale))
    try:
        r = con.execute("SELECT valoare FROM meta WHERE cheie = 'publica'").fetchone()
    except sqlite3.OperationalError:
        return None
    finally:
        con.close()
    return json.loads(r[0])["cheie"] if r else None


def scrie_cheia_casei(cale: str | Path, secret: str, publica_b64: str, recuperare: dict) -> None:
    """La instalare (sau la --forteaza): cheia publică nouă și parola de recuperare în baza de date."""
    Path(cale).parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(cale), isolation_level=None)
    try:
        con.execute("PRAGMA journal_mode=WAL")
        con.executescript(SCHEMA)
        con.execute("BEGIN IMMEDIATE")
        BazaDate._scrie_meta(con, "publica", {"cheie": publica_b64, "semnatura": semnatura_publica(secret, publica_b64)})
        BazaDate._scrie_meta(con, "recuperare", recuperare)
        con.execute("COMMIT")
    finally:
        con.close()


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


def _lista_categorii(categorii) -> list[str]:
    if isinstance(categorii, str):
        categorii = categorii.split(",")
    return [c.strip() for c in categorii if c and c.strip()]


def _hash_jurnal(anterior: str, timp: float, utilizator: str, actiune: str, rezultat: str) -> str:
    continut = json.dumps([anterior, repr(timp), utilizator, actiune, rezultat], ensure_ascii=False)
    return hashlib.sha256(continut.encode("utf-8")).hexdigest()
