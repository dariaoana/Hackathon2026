"""Seiful casei: toate datele criptate, iar cheia de citire stă pe un stick USB (cheia fizică).

Cum funcționează
----------------
- Casa are o pereche de chei X25519. Cheia PUBLICĂ stă pe Pi (CHEIE_PUBLICA în .env): cu ea
  backend-ul poate DOAR să cripteze. Cheia PRIVATĂ stă doar pe stick: fără ea nimic nu se
  poate citi.
- Datele se criptează cu AES-256-GCM, cu o cheie de date aleasă la întâmplare la fiecare
  pornire și la fiecare scoatere a stick-ului. Cheia de date se salvează în baza de date
  „învelită” cu cheia publică (ECIES: X25519 + HKDF-SHA256 + AES-256-GCM).
- Așa casa scrie în continuare citiri, alerte și jurnalul de acces și când stick-ul lipsește
  (siguranța nu se oprește), dar nu le mai poate citi până nu revine stick-ul.
- Pe stick, cheia privată e la rândul ei criptată cu SECRET_PI (din .env-ul Pi-ului) și legată
  de numărul de serie al stick-ului: stick-ul singur, cardul SD singur sau fișierul copiat pe
  alt stick nu deschid nimic. Trebuie Pi-ul ȘI stick-ul original.
- Fiecare valoare criptată e legată de locul ei („locatari.date_medicale”): o valoare mutată
  în altă coloană nu se mai decriptează.

Recuperarea (stick pierdut): la instalare se generează o parolă de recuperare (~100 de biți), afișată
o singură dată. Cheia privată se păstrează pe Pi și criptată cu această parolă (Argon2id + AES-256-GCM).
Cu ea, adminul deblochează datele de pe ecranul casei și face o cheie nouă: cheile de date se
reînvelesc cu noua cheie publică, iar stick-ul pierdut și parola veche nu mai deschid nimic.

Totul se întâmplă local, pe Raspberry Pi. Nicio cheie și nicio dată nu pleacă din casă.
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
    """Valoare modificată, mutată sau criptată cu altă cheie. Nu spunem nimic despre conținut."""


class EroareStick(Exception):
    """Fișierul de pe stick nu deschide seiful (alt stick, copiat, alt Pi, stricat)."""


def _b64(date: bytes) -> str:
    return base64.b64encode(date).decode("ascii")


def _din_b64(text: str, lungime: int, nume: str) -> bytes:
    try:
        date = base64.b64decode(text.strip(), validate=True)
    except (ValueError, TypeError):
        raise ValueError(f"{nume} nu e base64 valid") from None
    if len(date) != lungime:
        raise ValueError(f"{nume} trebuie să aibă {lungime} octeți")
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
    """(cheia privată, de pus DOAR pe stick; cheia publică în base64, pentru .env)."""
    privata = X25519PrivateKey.generate()
    return _octeti_privata(privata), _b64(_octeti_publica(privata.public_key()))


# ---------------------------------------------------------------- parola de recuperare

ALFABET_RECUPERARE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # 32 de semne, fără 0/O, 1/I
_AAD_RECUPERARE = b"casa-sigura/recuperare/v1"
# Argon2id: ~0,5 s pe Raspberry Pi 4 și 64 MB de memorie pentru fiecare încercare
ARGON2 = {"t": 3, "m": 65536, "p": 2}


def genereaza_parola_recuperare() -> str:
    """20 de semne din 32 = 100 de biți, în grupe de 5: K7QM2-XRT9P-LDW4H-Z6NVB."""
    semne = "".join(secrets.choice(ALFABET_RECUPERARE) for _ in range(20))
    return "-".join(semne[i:i + 5] for i in range(0, 20, 5))


def amprenta_cheie_acces(cheie: str, sare: bytes, param: dict | None = None) -> bytes:
    """Cheia de administrare de la distanță: se păstrează doar amprenta ei (Argon2id, ca parola de
    recuperare: ghicitul pe un Pi furat costă la fel de mult). Cheia nu deschide datele criptate."""
    return _cheie_recuperare(cheie, sare, dict(param or ARGON2))


def normalizeaza_parola(parola: str) -> str:
    return "".join(c for c in str(parola).upper() if c.isalnum()).replace("O", "0").replace("I", "1")


def _cheie_recuperare(parola: str, sare: bytes, param: dict) -> bytes:
    return hash_secret_raw(normalizeaza_parola(parola).encode(), sare, time_cost=param["t"],
                           memory_cost=param["m"], parallelism=param["p"], hash_len=32, type=Type.ID)


def invelire_recuperare(privata: bytes, parola: str, param: dict | None = None) -> dict:
    """Cheia privată, criptată cu parola de recuperare (se păstrează pe Pi, în baza de date)."""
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
        raise EroareStick("Parola de recuperare e greșită") from None


# ---------------------------------------------------------------- fișierul de pe stick

def _cheie_fisier(secret_pi: bytes, sare: bytes) -> bytes:
    return _hkdf(secret_pi, sare, _INFO_STICK)


def _aad_fisier(serie: str) -> bytes:
    return b"casa-sigura-stick|" + serie.encode("utf-8")


def continut_fisier_stick(privata: bytes, secret_pi_b64: str, serie: str | None) -> str:
    """Textul fișierului casa-sigura.cheie: cheia privată criptată cu SECRET_PI și legată de serie."""
    secret_pi = _din_b64(secret_pi_b64, 32, "SECRET_PI")
    sare, nonce = os.urandom(16), os.urandom(12)
    criptat = AESGCM(_cheie_fisier(secret_pi, sare)).encrypt(nonce, privata, _aad_fisier(serie or ""))
    return json.dumps({
        "format": "casa-sigura-stick", "versiune": 1, "legat_de_serie": bool(serie),
        "sare": _b64(sare), "nonce": _b64(nonce), "cheie": _b64(criptat),
    }, indent=2) + "\n"


def citeste_fisier_stick(cale: Path, secret_pi_b64: str, serie: str | None) -> bytes:
    """Cheia privată din fișier. EroareStick dacă fișierul nu e al acestei case / al acestui stick."""
    try:
        date = json.loads(Path(cale).read_text(encoding="utf-8"))
        if date.get("format") != "casa-sigura-stick" or date.get("versiune") != 1:
            raise EroareStick("Fișierul de pe stick nu are formatul cunoscut")
        sare = base64.b64decode(date["sare"])
        nonce = base64.b64decode(date["nonce"])
        criptat = base64.b64decode(date["cheie"])
    except EroareStick:
        raise
    except (OSError, ValueError, KeyError, TypeError):
        raise EroareStick("Fișierul de pe stick nu se poate citi") from None
    if date.get("legat_de_serie") and not serie:
        raise EroareStick("Numărul de serie al stick-ului nu se poate citi")
    secret_pi = _din_b64(secret_pi_b64, 32, "SECRET_PI")
    aad = _aad_fisier(serie or "" if date.get("legat_de_serie") else "")
    try:
        return AESGCM(_cheie_fisier(secret_pi, sare)).decrypt(nonce, criptat, aad)
    except InvalidTag:
        raise EroareStick("Cheia nu se potrivește: alt stick, fișier copiat sau alt Raspberry Pi") from None


def serie_stick(cale: Path) -> str | None:
    """Numărul de serie USB al stick-ului pe care se află `cale` (doar Linux). None dacă nu se află."""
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
    """Criptează orice valoare JSON. Citește doar cât timp cheia privată (stick-ul) e prezentă."""

    def __init__(self, cheie_publica_b64: str, fernet_vechi: str | bytes | None = None):
        self._publica = X25519PublicKey.from_public_bytes(_din_b64(cheie_publica_b64, 32, "CHEIE_PUBLICA"))
        self._octeti_publici = _octeti_publica(self._publica)
        self._privata: X25519PrivateKey | None = None
        self.deblocat_prin: str | None = None        # "stick" | "recuperare"
        self._generatie = 0                          # crește la fiecare schimbare a cheii casei
        self._chei_citire: dict[bytes, AESGCM] = {}
        self._depozit = None
        self._scriere: tuple[bytes, AESGCM] | None = None
        self._lacat = threading.RLock()
        # Datele criptate înainte de stick (Fernet, FERNET_KEY): citite o singură dată, la migrare
        self._fernet = None
        if fernet_vechi:
            from cryptography.fernet import Fernet
            self._fernet = Fernet(fernet_vechi)

    # ------------------------------------------------------------ legătura cu baza de date

    def leaga_depozit(self, depozit) -> None:
        """`depozit` salvează cheile de date învelite: salveaza_cheie(id, invelita), cheie_invelita(id)."""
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
        """Cheia publică actuală, din baza de date (după o „cheie nouă”, .env-ul are încă cheia veche)."""
        octeti = _din_b64(cheie_publica_b64, 32, "cheia publică")
        with self._lacat:
            if octeti != self._octeti_publici:
                self._publica = X25519PublicKey.from_public_bytes(octeti)
                self._octeti_publici = octeti
                self._privata, self.deblocat_prin = None, None
                self._chei_citire.clear()
                self._scriere = None
                self._generatie += 1

    def privata(self) -> bytes:
        """Cheia privată (pentru un stick nou sau o parolă de recuperare nouă). Doar cu seiful deblocat."""
        with self._lacat:
            if self._privata is None:
                raise DateBlocate()
            return _octeti_privata(self._privata)

    def deblocheaza(self, privata: bytes, prin: str = "stick") -> None:
        try:
            cheie = X25519PrivateKey.from_private_bytes(privata)
        except ValueError:
            raise EroareStick("Cheia de pe stick e stricată") from None
        if _octeti_publica(cheie.public_key()) != self._octeti_publici:
            raise EroareStick("Stick-ul e al altei case (cheia nu se potrivește cu CHEIE_PUBLICA)")
        with self._lacat:
            self._privata = cheie
            self.deblocat_prin = prin

    def blocheaza(self) -> None:
        """Stick scos: cheia privată și cheile de citire dispar din memorie; scrierea merge mai
        departe cu o cheie de date nouă, pe care nici procesul acesta nu o mai poate citi după."""
        with self._lacat:
            self._privata = None
            self.deblocat_prin = None
            self._chei_citire.clear()
            self._scriere = None

    # ------------------------------------------------------------ cheie nouă (stick pierdut)

    def desface_cheie(self, invelita: bytes, id_cheie: bytes) -> bytes:
        with self._lacat:
            if self._privata is None:
                raise DateBlocate()
            return self._desface(invelita, id_cheie)

    def inveleste_pentru(self, publica: bytes, cheie_date: bytes, id_cheie: bytes) -> bytes:
        """Învelește o cheie de date cu o cheie publică (ECIES: X25519 + HKDF-SHA256 + AES-256-GCM)."""
        pub = X25519PublicKey.from_public_bytes(publica)
        efemera = X25519PrivateKey.generate()
        publica_efemera = _octeti_publica(efemera.public_key())
        k = _hkdf(efemera.exchange(pub), publica_efemera + publica, _INFO_INVELIRE)
        nonce = os.urandom(12)
        return publica_efemera + nonce + AESGCM(k).encrypt(nonce, cheie_date, b"chei_date|" + id_cheie)

    def inlocuieste_cheia(self, privata_noua: bytes) -> None:
        """După ce toate cheile de date au fost reînvelite: seiful trece pe cheia nouă (deblocat)."""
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
            raise EroareCriptare("Cheie de date modificată") from None

    # Baza de date e apelată în afara lacătului seifului: baza ține lacătul ei când cheamă seiful,
    # deci seiful nu are voie să aștepte după ea ținându-l pe al lui (blocaj reciproc).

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
                if self._generatie != generatie:   # cheia casei s-a schimbat între timp: încă o dată
                    continue
                if self._scriere is None:  # alt fir poate a creat-o între timp: o păstrăm pe a lui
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
            raise EroareCriptare("Cheie de date necunoscută")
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
        """Orice valoare JSON -> octeți criptați. None rămâne None. Merge și cu stick-ul scos."""
        if valoare is None:
            return None
        text = json.dumps(valoare, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        id_cheie, aes = self._cheie_scriere()
        nonce = os.urandom(12)
        return PREFIX + id_cheie + nonce + aes.encrypt(nonce, text, PREFIX + id_cheie + context.encode())

    def decripteaza(self, date, context: str):
        """Octeți criptați -> valoarea. DateBlocate dacă stick-ul lipsește."""
        if date is None:
            return None
        if not self.deblocat:
            raise DateBlocate()
        if not self.e_criptat(date):
            raise EroareCriptare("Valoare necriptată sau într-un format necunoscut")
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
        """O valoare criptată cu Fernet, înainte de stick (doar la migrare)."""
        if self._fernet is None:
            raise EroareCriptare("FERNET_KEY lipsește: datele vechi nu se pot migra")
        from cryptography.fernet import InvalidToken
        try:
            return json.loads(self._fernet.decrypt(bytes(date)).decode("utf-8"))
        except InvalidToken:
            raise EroareCriptare("Date vechi modificate sau altă FERNET_KEY") from None
