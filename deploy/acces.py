"""Acces cu amprenta de pe telefon (WebAuthn / passkey) pentru usa de la intrare.

AMPRENTA NU PARASESTE TELEFONUL. Telefonul tine o cheie privata in cipul lui securizat si
o deblocheaza doar cu amprenta (sau fata) proprietarului. Casa pastreaza, in baza de date
de pe Pi (backend/data/casa.db, tabelul chei_biometrice, langa profilul persoanei), doar
CHEIA PUBLICA: cu ea verifica semnatura, dar nu poate reface nici cheia, nici amprenta.

Reguli (alese pentru siguranta):
  - inregistrarea porneste DOAR de pe ecranul casei (cod de unica folosinta, 5 minute);
  - usa se deschide doar daca telefonul e pe Wi-Fi-ul casei (conexiune directa Tailscale
    in reteaua locala) sau daca cererea vine chiar de pe ecranul casei;
  - amprenta e obligatorie (flag-ul UV), nu doar "telefon deblocat";
  - 5 incercari esuate de pe acelasi telefon -> blocat 2 minute;
  - contorul de semnaturi nu are voie sa scada (detecteaza o cheie clonata).
Folosit de server_interfata.py. Doar biblioteca standard + cryptography (exista pe Pi).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import struct
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa

DB = Path(os.environ.get("ACCES_DB", os.path.expanduser("~/casa/backend/data/casa.db")))
VALABILITATE_PROVOCARE_S = 120
VALABILITATE_COD_S = 300
MAX_ESECURI, BLOCARE_S = 5, 120
NUME_RP = "Casa Sigura"
# Numele persoanelor sunt criptate in baza de date (cheia e pe stick): le cerem backend-ului.
# Le seteaza server_interfata.py (din viziune/.env).
BACKEND = os.environ.get("BACKEND_URL", "http://127.0.0.1:8000")
CHEIE_INTERNA = ""


class EroareAcces(Exception):
    """Mesajul ajunge la utilizator (fara detalii tehnice sensibile)."""

    def __init__(self, mesaj: str, cod: int = 400):
        super().__init__(mesaj)
        self.cod = cod


# ------------------------------------------------------------------ utilitare
def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def din_b64u(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def cbor(date: bytes, i: int = 0):
    """Decodor CBOR minimal (cat trebuie pentru cheile COSE si attestationObject)."""
    b = date[i]
    tip, info = b >> 5, b & 0x1F
    i += 1
    if info < 24:
        val = info
    elif info in (24, 25, 26, 27):
        n = 1 << (info - 24)
        val = int.from_bytes(date[i:i + n], "big")
        i += n
    else:
        raise ValueError("CBOR nesuportat")
    if tip == 0:
        return val, i
    if tip == 1:
        return -1 - val, i
    if tip == 2:
        return date[i:i + val], i + val
    if tip == 3:
        return date[i:i + val].decode(), i + val
    if tip == 4:
        lista = []
        for _ in range(val):
            x, i = cbor(date, i)
            lista.append(x)
        return lista, i
    if tip == 5:
        d = {}
        for _ in range(val):
            k, i = cbor(date, i)
            v, i = cbor(date, i)
            d[k] = v
        return d, i
    if tip == 7 and info in (20, 21):
        return info == 21, i
    raise ValueError("CBOR nesuportat")


def cheie_din_cose(cose: dict):
    """(cheie publica cryptography, algoritm COSE). ES256 (-7) e ce folosesc telefoanele."""
    alg = cose.get(3)
    if cose.get(1) == 2 and alg == -7:   # EC2, P-256
        nr = ec.EllipticCurvePublicNumbers(int.from_bytes(cose[-2], "big"), int.from_bytes(cose[-3], "big"), ec.SECP256R1())
        return nr.public_key(), alg
    if cose.get(1) == 3 and alg == -257:   # RSA
        nr = rsa.RSAPublicNumbers(int.from_bytes(cose[-2], "big"), int.from_bytes(cose[-1], "big"))
        return nr.public_key(), alg
    raise EroareAcces("Tipul de cheie al telefonului nu e suportat")


def verifica_semnatura(cose_brut: bytes, semnatura: bytes, mesaj: bytes) -> None:
    cheie, alg = cheie_din_cose(cbor(cose_brut)[0])
    try:
        if alg == -7:
            cheie.verify(semnatura, mesaj, ec.ECDSA(hashes.SHA256()))
        else:
            cheie.verify(semnatura, mesaj, padding.PKCS1v15(), hashes.SHA256())
    except InvalidSignature:
        raise EroareAcces("Semnatura amprentei nu e valida", 401) from None


# ------------------------------------------------------------------ baza de date
def _db() -> sqlite3.Connection:
    con = sqlite3.connect(DB, timeout=5)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.execute("""CREATE TABLE IF NOT EXISTS chei_biometrice (
        id            INTEGER PRIMARY KEY,
        locatar_id    INTEGER NOT NULL REFERENCES locatari(id) ON DELETE CASCADE,
        credential_id TEXT NOT NULL UNIQUE,   -- identificatorul cheii (base64url), NU amprenta
        cheie_publica BLOB NOT NULL,          -- cheia publica COSE: verifica, nu reface amprenta
        contor        INTEGER NOT NULL DEFAULT 0,
        dispozitiv    TEXT,
        creat_la      REAL NOT NULL,
        folosit_la    REAL)""")
    return con


def persoane() -> list[dict]:
    """[{id, nume, rol, date_blocate}] de la backend (GET /intern/locatari, doar de pe Pi, cu cheia interna)."""
    cerere = urllib.request.Request(f"{BACKEND}/intern/locatari", headers={"X-Cheie-Interna": CHEIE_INTERNA})
    try:
        with urllib.request.urlopen(cerere, timeout=3) as r:
            return json.loads(r.read())
    except (urllib.error.URLError, OSError, ValueError):
        raise EroareAcces("Casa nu raspunde (backend oprit?)", 503) from None


def locatar_dupa_id(locatar_id: int) -> dict:
    for p in persoane():
        if p["id"] == locatar_id:
            return p
    raise EroareAcces("Persoana nu mai e in baza de date a casei", 401)


def locatar_dupa_nume(nume: str) -> dict:
    lista = persoane()
    if lista and all(p.get("date_blocate") for p in lista):
        raise EroareAcces("Datele casei sunt criptate: introduceti stick-ul cu cheia in Raspberry Pi", 423)
    for p in lista:
        if p["nume"].strip().lower() == nume.strip().lower():
            return p
    raise EroareAcces(f"{nume} nu e in baza de date a casei", 404)


def chei_locatar(nume: str) -> list[dict]:
    l = locatar_dupa_nume(nume)
    with _db() as con:
        rows = con.execute("SELECT id, dispozitiv, creat_la, folosit_la FROM chei_biometrice WHERE locatar_id = ?", (l["id"],)).fetchall()
    return [dict(r) for r in rows]


def sterge_chei(nume: str) -> int:
    l = locatar_dupa_nume(nume)
    with _db() as con:
        return con.execute("DELETE FROM chei_biometrice WHERE locatar_id = ?", (l["id"],)).rowcount


# ------------------------------------------------------------------ Tailscale: e telefonul acasa?
def _tailscale_status() -> dict:
    try:
        out = subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True, timeout=4)
        return json.loads(out.stdout) if out.returncode == 0 else {}
    except Exception:
        return {}


def adresa_tailscale() -> str | None:
    """https://<nume>.<tailnet>.ts.net (pentru codul QR), daca Tailscale e configurat."""
    dns = (_tailscale_status().get("Self") or {}).get("DNSName", "").rstrip(".")
    return f"https://{dns}" if dns else None


def telefon_acasa(ip_tailnet: str | None) -> bool:
    """True daca telefonul cu IP-ul Tailscale dat e conectat DIRECT prin reteaua locala a casei."""
    if not ip_tailnet:
        return False
    st = _tailscale_status()
    retele = {".".join(ip.split(".")[:3]) for ip in subprocess.run(["hostname", "-I"], capture_output=True, text=True).stdout.split() if ip.count(".") == 3}
    for p in (st.get("Peer") or {}).values():
        if ip_tailnet in (p.get("TailscaleIPs") or []):
            cur = p.get("CurAddr") or ""          # gol = trafic prin releu (telefonul e departe)
            host = cur.rsplit(":", 1)[0].strip("[]")
            return bool(host) and ".".join(host.split(".")[:3]) in retele
    return False


# ------------------------------------------------------------------ fluxurile
class Acces:
    def __init__(self):
        self._provocari: dict[str, dict] = {}   # challenge -> {tip, expira, ...}
        self._coduri: dict[str, dict] = {}      # cod inregistrare -> {locatar, expira}
        self._esecuri: dict[str, list] = {}     # client -> [numar, blocat_pana]
        self._lacat = threading.Lock()

    def _curata(self) -> None:
        acum = time.time()
        for d in (self._provocari, self._coduri):
            for k in [k for k, v in d.items() if v["expira"] < acum]:
                del d[k]

    def _provocare(self, **date) -> str:
        c = b64u(secrets.token_bytes(32))
        with self._lacat:
            self._curata()
            self._provocari[c] = {**date, "expira": time.time() + VALABILITATE_PROVOCARE_S}
        return c

    def _ia_provocare(self, client_data: dict, tip: str) -> dict:
        with self._lacat:
            p = self._provocari.pop(client_data.get("challenge", ""), None)   # unica folosinta
        if not p or p["tip"] != tip or p["expira"] < time.time():
            raise EroareAcces("Cererea a expirat. Incercati din nou.", 400)
        return p

    def _verifica_client(self, client_json: bytes, tip_webauthn: str, origine: str) -> dict:
        cd = json.loads(client_json)
        if cd.get("type") != tip_webauthn:
            raise EroareAcces("Raspuns invalid de la telefon")
        if cd.get("origin") != origine:
            raise EroareAcces("Pagina nu vine de la casa (origine gresita)", 403)
        return cd

    def blocat(self, client: str) -> None:
        with self._lacat:
            n, pana = self._esecuri.get(client, [0, 0])
        if pana > time.time():
            raise EroareAcces(f"Prea multe incercari. Mai incercati peste {int(pana - time.time()) + 1} s.", 429)

    def esec(self, client: str) -> None:
        with self._lacat:
            n, _ = self._esecuri.get(client, [0, 0])
            n += 1
            self._esecuri[client] = [0, time.time() + BLOCARE_S] if n >= MAX_ESECURI else [n, 0]

    def succes(self, client: str) -> None:
        with self._lacat:
            self._esecuri.pop(client, None)

    # ---------------- inregistrare (cod de pe ecranul casei -> telefon)
    def cod_nou(self, nume: str) -> dict:
        l = locatar_dupa_nume(nume)
        cod = secrets.token_urlsafe(9)
        with self._lacat:
            self._curata()
            self._coduri[cod] = {"locatar_id": l["id"], "nume": l["nume"], "expira": time.time() + VALABILITATE_COD_S}
        return {"cod": cod, "nume": l["nume"], "expira_s": VALABILITATE_COD_S}

    def inregistrare_start(self, cod: str, rp_id: str) -> dict:
        with self._lacat:
            self._curata()
            c = self._coduri.get(cod)
        if not c:
            raise EroareAcces("Codul a expirat sau e gresit. Generati altul pe ecranul casei.", 404)
        with _db() as con:
            existente = [r["credential_id"] for r in con.execute("SELECT credential_id FROM chei_biometrice WHERE locatar_id = ?", (c["locatar_id"],))]
        provocare = self._provocare(tip="creare", cod=cod, locatar_id=c["locatar_id"], nume=c["nume"], rp_id=rp_id)
        return {
            "nume": c["nume"],
            "publicKey": {
                "challenge": provocare,
                "rp": {"id": rp_id, "name": NUME_RP},
                "user": {"id": b64u(f"casa-locatar-{c['locatar_id']}".encode()), "name": c["nume"], "displayName": c["nume"]},
                "pubKeyCredParams": [{"type": "public-key", "alg": -7}, {"type": "public-key", "alg": -257}],
                "authenticatorSelection": {"authenticatorAttachment": "platform", "userVerification": "required", "residentKey": "required"},
                "attestation": "none",
                "timeout": 60000,
                "excludeCredentials": [{"type": "public-key", "id": x} for x in existente],
            },
        }

    def inregistrare_final(self, raspuns: dict, origine: str, dispozitiv: str) -> dict:
        client_json = din_b64u(raspuns["response"]["clientDataJSON"])
        cd = self._verifica_client(client_json, "webauthn.create", origine)
        p = self._ia_provocare(cd, "creare")
        att, _ = cbor(din_b64u(raspuns["response"]["attestationObject"]))
        auth = att["authData"]
        if auth[:32] != hashlib.sha256(p["rp_id"].encode()).digest():
            raise EroareAcces("Telefonul a semnat pentru alt site", 403)
        flags = auth[32]
        if not flags & 0x01 or not flags & 0x04:   # UP (prezenta) si UV (amprenta)
            raise EroareAcces("Amprenta nu a fost verificata pe telefon")
        if not flags & 0x40:
            raise EroareAcces("Telefonul nu a trimis cheia")
        contor = struct.unpack(">I", auth[33:37])[0]
        lung = struct.unpack(">H", auth[53:55])[0]
        cred_id = auth[55:55 + lung]
        cose_brut = auth[55 + lung:]
        _, sfarsit = cbor(cose_brut)
        cose_brut = cose_brut[:sfarsit]
        cheie_din_cose(cbor(cose_brut)[0])   # verifica tipul inainte de salvare
        with self._lacat:
            self._coduri.pop(p["cod"], None)    # codul e de unica folosinta
        with _db() as con:
            con.execute("INSERT INTO chei_biometrice (locatar_id, credential_id, cheie_publica, contor, dispozitiv, creat_la) VALUES (?,?,?,?,?,?)",
                        (p["locatar_id"], b64u(cred_id), cose_brut, contor, dispozitiv[:80], time.time()))
        return {"ok": True, "nume": p["nume"]}

    # ---------------- deschiderea usii si conectarea in aplicatie (aceeasi amprenta, provocari separate)
    def usa_start(self, rp_id: str, tip: str = "usa") -> dict:
        provocare = self._provocare(tip=tip, rp_id=rp_id)
        # fara allowCredentials: telefonul isi alege singur cheia (passkey) pentru casa asta
        return {"publicKey": {"challenge": provocare, "rpId": rp_id, "userVerification": "required", "timeout": 60000}}

    def login_start(self, rp_id: str) -> dict:
        return self.usa_start(rp_id, tip="login")

    def login_final(self, raspuns: dict, origine: str) -> dict:
        """Conectarea in aplicatie cu amprenta (in locul PIN-ului). Token-ul il da backend-ul."""
        return self.usa_final(raspuns, origine, tip="login")

    def usa_final(self, raspuns: dict, origine: str, tip: str = "usa") -> dict:
        """Verifica amprenta. Intoarce locatarul; usa o deschide apelantul (dupa regula 'acasa').
        O provocare de "login" nu deschide usa si invers (tipul e legat de provocare)."""
        client_json = din_b64u(raspuns["response"]["clientDataJSON"])
        cd = self._verifica_client(client_json, "webauthn.get", origine)
        p = self._ia_provocare(cd, tip)
        auth = din_b64u(raspuns["response"]["authenticatorData"])
        if auth[:32] != hashlib.sha256(p["rp_id"].encode()).digest():
            raise EroareAcces("Telefonul a semnat pentru alt site", 403)
        if not auth[32] & 0x01 or not auth[32] & 0x04:
            raise EroareAcces("Amprenta nu a fost verificata pe telefon", 401)
        with _db() as con:
            r = con.execute("""SELECT id, cheie_publica, contor, locatar_id FROM chei_biometrice
                               WHERE credential_id = ?""", (raspuns["id"],)).fetchone()
        if r is None:
            raise EroareAcces("Amprenta acestui telefon nu e inregistrata in casa", 401)
        verifica_semnatura(r["cheie_publica"], din_b64u(raspuns["response"]["signature"]),
                           auth + hashlib.sha256(client_json).digest())
        contor = struct.unpack(">I", auth[33:37])[0]
        if contor and r["contor"] and contor <= r["contor"]:
            raise EroareAcces("Cheie suspecta (contor invalid). Inregistrati din nou amprenta.", 401)
        with _db() as con:
            con.execute("UPDATE chei_biometrice SET contor = ?, folosit_la = ? WHERE id = ?", (contor, time.time(), r["id"]))
        # usa merge si fara stick (numele apare atunci "Locatar #id"); rolul e mereu cel actual
        p = locatar_dupa_id(r["locatar_id"])
        return {"locatar_id": p["id"], "nume": p["nume"], "rol": p["rol"]}


def token_backend(secret: str, locatar_id: int, nume: str, rol: str, minute: int = 2) -> str:
    """JWT HS256 in formatul backend-ului (app/auth.py), de scurta durata, pentru /comenzi/usa."""
    acum = int(time.time())
    antet = b64u(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    corp = b64u(json.dumps({"sub": str(locatar_id), "nume": nume, "rol": rol, "iat": acum, "exp": acum + minute * 60}).encode())
    semn = b64u(hmac.new(secret.encode(), f"{antet}.{corp}".encode(), hashlib.sha256).digest())
    return f"{antet}.{corp}.{semn}"
