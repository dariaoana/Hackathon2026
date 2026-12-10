"""Seiful casei: toate datele criptate, iar cheia de citire sta pe un stick USB (cheia fizica).

Cum functioneaza
----------------
- Casa are o pereche de chei X25519. Cheia PUBLICA sta pe Pi (CHEIE_PUBLICA in .env): cu ea
  backend-ul poate DOAR sa cripteze. Cheia PRIVATA sta doar pe stick: fara ea nimic nu se
  poate citi.
- Datele se cripteaza cu AES-256-GCM, cu o cheie de date aleasa la intamplare la fiecare
  pornire si la fiecare scoatere a stick-ului. Cheia de date se salveaza in baza de date
  „invelita” cu cheia publica (ECIES: X25519 + HKDF-SHA256 + AES-256-GCM).
- Asa casa scrie in continuare citiri, alerte si jurnalul de acces si cand stick-ul lipseste
  (siguranta nu se opreste), dar nu le mai poate citi pana nu revine stick-ul.
- Pe stick, cheia privata e la randul ei criptata cu SECRET_PI (din .env-ul Pi-ului) si legata
  de numarul de serie al stick-ului: stick-ul singur, cardul SD singur sau fisierul copiat pe
  alt stick nu deschid nimic. Trebuie Pi-ul SI stick-ul original.
- Fiecare valoare criptata e legata de locul ei („locatari.date_medicale”): o valoare mutata
  in alta coloana nu se mai decripteaza.

Recuperarea (stick pierdut): la instalare se genereaza o parola de recuperare (~100 de biti), afisata
o singura data. Cheia privata se pastreaza pe Pi si criptata cu aceasta parola (Argon2id + AES-256-GCM).
Cu ea, adminul deblocheaza datele de pe ecranul casei si face o cheie noua: cheile de date se
reinvelesc cu noua cheie publica, iar stick-ul pierdut si parola veche nu mai deschid nimic.

Totul se intampla local, pe Raspberry Pi. Nicio cheie si nicio data nu pleaca din casa.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import secrets
import subprocess
import sys
import threading
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from argon2.low_level import Type, hash_secret_raw

log = logging.getLogger(__name__)

PREFIX = b"CS1"                      # versiunea formatului unei valori criptate
LUNGIME_ID = 8                       # id-ul cheii de date
NUME_FISIER_STICK = "casa-sigura.cheie"
_INFO_INVELIRE = b"casa-sigura/invelire-cheie-date/v1"
_INFO_STICK = b"casa-sigura/fisier-stick/v1"


class DateBlocate(Exception):
    """Stick-ul nu e introdus: datele nu se pot citi."""


class EroareCriptare(Exception):
    """Valoare modificata, mutata sau criptata cu alta cheie. Nu spunem nimic despre continut."""


class EroareStick(Exception):
    """Fisierul de pe stick nu deschide seiful (alt stick, copiat, alt Pi, stricat)."""


def _b64(date: bytes) -> str:
    return base64.b64encode(date).decode("ascii")


def _din_b64(text: str, lungime: int, nume: str) -> bytes:
    try:
        date = base64.b64decode(text.strip(), validate=True)
    except (ValueError, TypeError):
        raise ValueError(f"{nume} nu e base64 valid") from None
    if len(date) != lungime:
        raise ValueError(f"{nume} trebuie sa aiba {lungime} octeti")
    return date


def _hkdf(material: bytes, sare: bytes, info: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=sare, info=info).derive(material)


def _octeti_publica(cheie: X25519PublicKey) -> bytes:
    return cheie.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def _octeti_privata(cheie: X25519PrivateKey) -> bytes:
    return cheie.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
                               serialization.NoEncryption())


# ---------------------------------------------------------------- chei noi

def genereaza_secret_pi() -> str:
    return _b64(secrets.token_bytes(32))


def genereaza_pereche() -> tuple[bytes, str]:
    """(cheia privata, de pus DOAR pe stick; cheia publica in base64, pentru .env)."""
    privata = X25519PrivateKey.generate()
    return _octeti_privata(privata), _b64(_octeti_publica(privata.public_key()))


# ---------------------------------------------------------------- parola de recuperare

ALFABET_RECUPERARE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # 32 de semne, fara 0/O, 1/I
_AAD_RECUPERARE = b"casa-sigura/recuperare/v1"
# Argon2id: ~0,5 s pe Raspberry Pi 4 si 64 MB de memorie pentru fiecare incercare
ARGON2 = {"t": 3, "m": 65536, "p": 2}


def genereaza_parola_recuperare() -> str:
    """20 de semne din 32 = 100 de biti, in grupe de 5: K7QM2-XRT9P-LDW4H-Z6NVB."""
    semne = "".join(secrets.choice(ALFABET_RECUPERARE) for _ in range(20))
    return "-".join(semne[i:i + 5] for i in range(0, 20, 5))


def amprenta_cheie_acces(cheie: str, sare: bytes, param: dict | None = None) -> bytes:
    """Cheia de administrare de la distanta: se pastreaza doar amprenta ei (Argon2id, ca parola de
    recuperare: ghicitul pe un Pi furat costa la fel de mult). Cheia nu deschide datele criptate."""
    return _cheie_recuperare(cheie, sare, dict(param or ARGON2))


def normalizeaza_parola(parola: str) -> str:
    return "".join(c for c in str(parola).upper() if c.isalnum()).replace("O", "0").replace("I", "1")


def _cheie_recuperare(parola: str, sare: bytes, param: dict) -> bytes:
    return hash_secret_raw(normalizeaza_parola(parola).encode(), sare, time_cost=param["t"],
                           memory_cost=param["m"], parallelism=param["p"], hash_len=32, type=Type.ID)


def invelire_recuperare(privata: bytes, parola: str, param: dict | None = None) -> dict:
    """Cheia privata, criptata cu parola de recuperare (se pastreaza pe Pi, in baza de date)."""
    param = dict(param or ARGON2)
    sare, nonce = os.urandom(16), os.urandom(12)
    criptat = AESGCM(_cheie_recuperare(parola, sare, param)).encrypt(nonce, privata, _AAD_RECUPERARE)
    return {"versiune": 1, "kdf": "argon2id", **param, "sare": _b64(sare), "nonce": _b64(nonce), "cheie": _b64(criptat)}


def deschide_recuperare(invelire: dict, parola: str) -> bytes:
    try:
        param = {"t": int(invelire["t"]), "m": int(invelire["m"]), "p": int(invelire["p"])}
        sare, nonce = base64.b64decode(invelire["sare"]), base64.b64decode(invelire["nonce"])
        criptat = base64.b64decode(invelire["cheie"])
    except (KeyError, ValueError, TypeError):
        raise EroareStick("Datele de recuperare de pe Pi sunt stricate") from None
    try:
        return AESGCM(_cheie_recuperare(parola, sare, param)).decrypt(nonce, criptat, _AAD_RECUPERARE)
    except InvalidTag:
        raise EroareStick("Parola de recuperare e gresita") from None


# ---------------------------------------------------------------- fisierul de pe stick

def _cheie_fisier(secret_pi: bytes, sare: bytes) -> bytes:
    return _hkdf(secret_pi, sare, _INFO_STICK)


def _aad_fisier(serie: str) -> bytes:
    return b"casa-sigura-stick|" + serie.encode("utf-8")


def continut_fisier_stick(privata: bytes, secret_pi_b64: str, serie: str | None) -> str:
    """Textul fisierului casa-sigura.cheie: cheia privata criptata cu SECRET_PI si legata de serie."""
    secret_pi = _din_b64(secret_pi_b64, 32, "SECRET_PI")
    sare, nonce = os.urandom(16), os.urandom(12)
    criptat = AESGCM(_cheie_fisier(secret_pi, sare)).encrypt(nonce, privata, _aad_fisier(serie or ""))
    return json.dumps({
        "format": "casa-sigura-stick", "versiune": 1, "legat_de_serie": bool(serie),
        "sare": _b64(sare), "nonce": _b64(nonce), "cheie": _b64(criptat),
    }, indent=2) + "\n"


def citeste_fisier_stick(cale: Path, secret_pi_b64: str, serie: str | None) -> bytes:
    """Cheia privata din fisier. EroareStick daca fisierul nu e al acestei case / al acestui stick."""
    try:
        date = json.loads(Path(cale).read_text(encoding="utf-8"))
        if date.get("format") != "casa-sigura-stick" or date.get("versiune") != 1:
            raise EroareStick("Fisierul de pe stick nu are formatul cunoscut")
        sare = base64.b64decode(date["sare"])
        nonce = base64.b64decode(date["nonce"])
        criptat = base64.b64decode(date["cheie"])
    except EroareStick:
        raise
    except (OSError, ValueError, KeyError, TypeError):
        raise EroareStick("Fisierul de pe stick nu se poate citi") from None
    if date.get("legat_de_serie") and not serie:
        raise EroareStick("Numarul de serie al stick-ului nu se poate citi")
    secret_pi = _din_b64(secret_pi_b64, 32, "SECRET_PI")
    aad = _aad_fisier(serie or "" if date.get("legat_de_serie") else "")
    try:
        return AESGCM(_cheie_fisier(secret_pi, sare)).decrypt(nonce, criptat, aad)
    except InvalidTag:
        raise EroareStick("Cheia nu se potriveste: alt stick, fisier copiat sau alt Raspberry Pi") from None


def serie_stick(cale: Path) -> str | None:
    """Numarul de serie USB al stick-ului pe care se afla `cale` (doar Linux). None daca nu se afla."""
    if not sys.platform.startswith("linux"):
        return None

    def ruleaza(*cmd: str) -> str:
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=3)
            return r.stdout.strip() if r.returncode == 0 else ""
        except (OSError, subprocess.SubprocessError):
            return ""

    partitie = ruleaza("findmnt", "-n", "-o", "SOURCE", "--target", str(Path(cale).parent))
    if not partitie.startswith("/dev/"):
        return None
    disc = ruleaza("lsblk", "-ndo", "PKNAME", partitie)
    dispozitiv = f"/dev/{disc}" if disc else partitie
    serie = ruleaza("lsblk", "-ndo", "SERIAL", dispozitiv)
    return serie or None


# ---------------------------------------------------------------- seiful

class Seif:
    """Cripteaza orice valoare JSON. Citeste doar cat timp cheia privata (stick-ul) e prezenta."""

    def __init__(self, cheie_publica_b64: str, fernet_vechi: str | bytes | None = None):
        self._publica = X25519PublicKey.from_public_bytes(_din_b64(cheie_publica_b64, 32, "CHEIE_PUBLICA"))
        self._octeti_publici = _octeti_publica(self._publica)
        self._privata: X25519PrivateKey | None = None
        self.deblocat_prin: str | None = None        # "stick" | "recuperare"
        self._generatie = 0                          # creste la fiecare schimbare a cheii casei
        self._chei_citire: dict[bytes, AESGCM] = {}
        self._depozit = None
        self._scriere: tuple[bytes, AESGCM] | None = None
        self._lacat = threading.RLock()
        # Datele criptate inainte de stick (Fernet, FERNET_KEY): citite o singura data, la migrare
        self._fernet = None
        if fernet_vechi:
            from cryptography.fernet import Fernet
            self._fernet = Fernet(fernet_vechi)

    # ------------------------------------------------------------ legatura cu baza de date

    def leaga_depozit(self, depozit) -> None:
        """`depozit` salveaza cheile de date invelite: salveaza_cheie(id, invelita), cheie_invelita(id)."""
        with self._lacat:
            self._depozit = depozit
            self._scriere = None

    # ------------------------------------------------------------ stick

    @property
    def deblocat(self) -> bool:
        return self._privata is not None

    @property
    def publica_b64(self) -> str:
        return _b64(self._octeti_publici)

    def seteaza_publica(self, cheie_publica_b64: str) -> None:
        """Cheia publica actuala, din baza de date (dupa o „cheie noua”, .env-ul are inca cheia veche)."""
        octeti = _din_b64(cheie_publica_b64, 32, "cheia publica")
        with self._lacat:
            if octeti != self._octeti_publici:
                self._publica = X25519PublicKey.from_public_bytes(octeti)
                self._octeti_publici = octeti
                self._privata, self.deblocat_prin = None, None
                self._chei_citire.clear()
                self._scriere = None
                self._generatie += 1

    def privata(self) -> bytes:
        """Cheia privata (pentru un stick nou sau o parola de recuperare noua). Doar cu seiful deblocat."""
        with self._lacat:
            if self._privata is None:
                raise DateBlocate()
            return _octeti_privata(self._privata)

    def deblocheaza(self, privata: bytes, prin: str = "stick") -> None:
        try:
            cheie = X25519PrivateKey.from_private_bytes(privata)
        except ValueError:
            raise EroareStick("Cheia de pe stick e stricata") from None
        if _octeti_publica(cheie.public_key()) != self._octeti_publici:
            raise EroareStick("Stick-ul e al altei case (cheia nu se potriveste cu CHEIE_PUBLICA)")
        with self._lacat:
            self._privata = cheie
            self.deblocat_prin = prin

    def blocheaza(self) -> None:
        """Stick scos: cheia privata si cheile de citire dispar din memorie; scrierea merge mai
        departe cu o cheie de date noua, pe care nici procesul acesta nu o mai poate citi dupa."""
        with self._lacat:
            self._privata = None
            self.deblocat_prin = None
            self._chei_citire.clear()
            self._scriere = None

    # ------------------------------------------------------------ cheie noua (stick pierdut)

    def desface_cheie(self, invelita: bytes, id_cheie: bytes) -> bytes:
        with self._lacat:
            if self._privata is None:
                raise DateBlocate()
            return self._desface(invelita, id_cheie)

    def inveleste_pentru(self, publica: bytes, cheie_date: bytes, id_cheie: bytes) -> bytes:
        """Inveleste o cheie de date cu o cheie publica (ECIES: X25519 + HKDF-SHA256 + AES-256-GCM)."""
        pub = X25519PublicKey.from_public_bytes(publica)
        efemera = X25519PrivateKey.generate()
        publica_efemera = _octeti_publica(efemera.public_key())
        k = _hkdf(efemera.exchange(pub), publica_efemera + publica, _INFO_INVELIRE)
        nonce = os.urandom(12)
        return publica_efemera + nonce + AESGCM(k).encrypt(nonce, cheie_date, b"chei_date|" + id_cheie)

    def inlocuieste_cheia(self, privata_noua: bytes) -> None:
        """Dupa ce toate cheile de date au fost reinvelite: seiful trece pe cheia noua (deblocat)."""
        cheie = X25519PrivateKey.from_private_bytes(privata_noua)
        with self._lacat:
            self._privata = cheie
            self._publica = cheie.public_key()
            self._octeti_publici = _octeti_publica(self._publica)
            self._chei_citire.clear()
            self._scriere = None
            self._generatie += 1

    # ------------------------------------------------------------ cheile de date

    def _desface(self, invelita: bytes, id_cheie: bytes) -> bytes:
        publica_efemera, nonce, criptat = invelita[:32], invelita[32:44], invelita[44:]
        k = _hkdf(self._privata.exchange(X25519PublicKey.from_public_bytes(publica_efemera)),
                  publica_efemera + self._octeti_publici, _INFO_INVELIRE)
        try:
            return AESGCM(k).decrypt(nonce, criptat, b"chei_date|" + id_cheie)
        except InvalidTag:
            raise EroareCriptare("Cheie de date modificata") from None

    # Baza de date e apelata in afara lacatului seifului: baza tine lacatul ei cand cheama seiful,
    # deci seiful nu are voie sa astepte dupa ea tinandu-l pe al lui (blocaj reciproc).

    def _cheie_scriere(self) -> tuple[bytes, AESGCM]:
        while True:
            with self._lacat:
                if self._scriere is not None:
                    return self._scriere
                depozit, generatie = self._depozit, self._generatie
                invelita_pentru = self._octeti_publici
            if depozit is None:
                raise RuntimeError("Seiful nu e legat de baza de date")
            cheie_date, id_cheie = AESGCM.generate_key(bit_length=256), os.urandom(LUNGIME_ID)
            depozit.salveaza_cheie(id_cheie, self.inveleste_pentru(invelita_pentru, cheie_date, id_cheie))
            with self._lacat:
                if self._generatie != generatie:   # cheia casei s-a schimbat intre timp: inca o data
                    continue
                if self._scriere is None:  # alt fir poate a creat-o intre timp: o pastram pe a lui
                    self._scriere = (id_cheie, AESGCM(cheie_date))
                    if self.deblocat:
                        self._chei_citire[id_cheie] = self._scriere[1]
                return self._scriere

    def _cheie_citire(self, id_cheie: bytes) -> AESGCM:
        with self._lacat:
            aes = self._chei_citire.get(id_cheie)
            depozit = self._depozit
        if aes is not None:
            return aes
        invelita = depozit.cheie_invelita(id_cheie) if depozit else None
        if invelita is None:
            raise EroareCriptare("Cheie de date necunoscuta")
        with self._lacat:
            if not self.deblocat:
                raise DateBlocate()
            aes = AESGCM(self._desface(invelita, id_cheie))
            self._chei_citire[id_cheie] = aes
            return aes

    # ------------------------------------------------------------ valori

    @staticmethod
    def e_criptat(valoare) -> bool:
        return isinstance(valoare, (bytes, bytearray)) and bytes(valoare[:3]) == PREFIX

    def cripteaza(self, valoare, context: str):
        """Orice valoare JSON -> octeti criptati. None ramane None. Merge si cu stick-ul scos."""
        if valoare is None:
            return None
        text = json.dumps(valoare, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        id_cheie, aes = self._cheie_scriere()
        nonce = os.urandom(12)
        return PREFIX + id_cheie + nonce + aes.encrypt(nonce, text, PREFIX + id_cheie + context.encode())

    def decripteaza(self, date, context: str):
        """Octeti criptati -> valoarea. DateBlocate daca stick-ul lipseste."""
        if date is None:
            return None
        if not self.deblocat:
            raise DateBlocate()
        if not self.e_criptat(date):
            raise EroareCriptare("Valoare necriptata sau intr-un format necunoscut")
        date = bytes(date)
        id_cheie = date[3:3 + LUNGIME_ID]
        aes = self._cheie_citire(id_cheie)
        nonce, criptat = date[3 + LUNGIME_ID:15 + LUNGIME_ID], date[15 + LUNGIME_ID:]
        try:
            text = aes.decrypt(nonce, criptat, PREFIX + id_cheie + context.encode())
        except InvalidTag:
            raise EroareCriptare("Datele nu pot fi decriptate (modificate sau mutate)") from None
        return json.loads(text.decode("utf-8"))

    def citeste_vechi(self, date):
        """O valoare criptata cu Fernet, inainte de stick (doar la migrare)."""
        if self._fernet is None:
            raise EroareCriptare("FERNET_KEY lipseste: datele vechi nu se pot migra")
        from cryptography.fernet import InvalidToken
        try:
            return json.loads(self._fernet.decrypt(bytes(date)).decode("utf-8"))
        except InvalidToken:
            raise EroareCriptare("Date vechi modificate sau alta FERNET_KEY") from None
