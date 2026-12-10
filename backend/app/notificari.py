"""Notificari pe telefon (Web Push), direct din aplicatie: fara Telegram, SMS sau alt serviciu.

Cum merge: telefonul (pagina deschisa prin Tailscale, pe https) se aboneaza la serviciul de
notificari al browserului (Google pe Android, Apple pe iPhone) si ne da o adresa + doua chei.
Cand apare o alerta, un mesaj pe chat sau un reminder, Pi-ul trimite la adresa aceea un mesaj
CRIPTAT pentru telefon (RFC 8291, aes128gcm): Google / Apple il transmit, dar nu-l pot citi.
Pi-ul se semneaza cu o cheie VAPID (RFC 8292), ca serviciul sa stie ca vine de la noi.

Fara biblioteci noi: criptarea e cu `cryptography`, trimiterea cu `httpx` (amandoua deja in proiect).
Textele sunt scurte si FARA date medicale („Urgenta: cerere de ajutor in baie”, „Mesaj nou de la
Ion”); detaliile se vad doar in aplicatie.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

log = logging.getLogger("casa.notificari")

# Unde are voie Pi-ul sa trimita: doar la serviciile de notificari ale browserelor (altfel un cont
# ar putea pune orice adresa si ar face Pi-ul sa trimita cereri oriunde).
GAZDE_PERMISE = ("fcm.googleapis.com", "android.googleapis.com", ".push.apple.com",
                 ".push.services.mozilla.com", "push.services.mozilla.com", ".notify.windows.com")
MAX_PE_CONT = 10           # telefoane / browsere abonate pe acelasi cont
TTL_S = 6 * 3600           # cat timp pastreaza serviciul notificarea daca telefonul e oprit


def b64u(date: bytes) -> str:
    return base64.urlsafe_b64encode(date).rstrip(b"=").decode()


def din_b64u(text: str) -> bytes:
    text = text.strip()
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _hmac(cheie: bytes, date: bytes) -> bytes:
    h = hmac.HMAC(cheie, hashes.SHA256())
    h.update(date)
    return h.finalize()


def _punct(cheie_publica: ec.EllipticCurvePublicKey) -> bytes:
    return cheie_publica.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


# ------------------------------------------------------------------ cheia VAPID (din .env)

def genereaza_cheie_vapid() -> str:
    """Cheia privata noua, pentru VAPID_PRIVAT din .env (scripts/genereaza_vapid.py)."""
    k = ec.generate_private_key(ec.SECP256R1())
    return b64u(k.private_numbers().private_value.to_bytes(32, "big"))


class Vapid:
    def __init__(self, privat_b64u: str, subiect: str):
        d = int.from_bytes(din_b64u(privat_b64u), "big")
        self._k = ec.derive_private_key(d, ec.SECP256R1())
        self.publica = b64u(_punct(self._k.public_key()))   # o primeste browserul la abonare
        self.subiect = subiect

    def antet(self, endpoint: str, acum: float | None = None) -> str:
        """Authorization: vapid t=<JWT ES256>, k=<cheia publica>."""
        p = urlsplit(endpoint)
        corp = {"aud": f"{p.scheme}://{p.netloc}", "exp": int((acum or time.time()) + 12 * 3600), "sub": self.subiect}
        semnat = (b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode()) + "."
                  + b64u(json.dumps(corp, separators=(",", ":")).encode()))
        r, s = decode_dss_signature(self._k.sign(semnat.encode(), ec.ECDSA(hashes.SHA256())))
        return f"vapid t={semnat}.{b64u(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}, k={self.publica}"


def vapid_din_setari(setari) -> Vapid | None:
    """Din .env (VAPID_PRIVAT). Lipsa sau stricata: notificarile sunt oprite, restul merge."""
    if not getattr(setari, "vapid_privat", ""):
        log.info("Notificari pe telefon oprite: lipseste VAPID_PRIVAT (python scripts/genereaza_vapid.py)")
        return None
    try:
        return Vapid(setari.vapid_privat, setari.vapid_subiect)
    except Exception:  # noqa: BLE001
        log.error("VAPID_PRIVAT din .env e invalida: notificarile pe telefon sunt oprite")
        return None


# ------------------------------------------------------------------ criptarea (RFC 8291, aes128gcm)

def cripteaza(continut: bytes, p256dh_b64u: str, auth_b64u: str,
              _sare: bytes | None = None, _efemera: ec.EllipticCurvePrivateKey | None = None) -> bytes:
    """Corpul cererii: antet (sare, marimea inregistrarii, cheia noastra efemera) + text criptat."""
    ua_public = din_b64u(p256dh_b64u)
    auth = din_b64u(auth_b64u)
    if len(ua_public) != 65 or len(auth) < 16:
        raise ValueError("chei de abonare invalide")
    efemera = _efemera or ec.generate_private_key(ec.SECP256R1())
    as_public = _punct(efemera.public_key())
    secret = efemera.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public))
    ikm = _hmac(_hmac(auth, secret), b"WebPush: info\x00" + ua_public + as_public + b"\x01")
    sare = _sare or os.urandom(16)
    prk = _hmac(sare, ikm)
    cek = _hmac(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]
    nonce = _hmac(prk, b"Content-Encoding: nonce\x00\x01")[:12]
    criptat = AESGCM(cek).encrypt(nonce, continut + b"\x02", None)   # 0x02 = ultima inregistrare
    return sare + (4096).to_bytes(4, "big") + bytes([len(as_public)]) + as_public + criptat


# ------------------------------------------------------------------ abonamentele

@dataclass(frozen=True)
class Abonament:
    locatar_id: int
    endpoint: str
    p256dh: str
    auth: str


def verifica_abonament(endpoint: str, p256dh: str, auth: str) -> str | None:
    """None daca e bun, altfel motivul (pentru 422)."""
    p = urlsplit(endpoint or "")
    gazda = (p.hostname or "").lower()
    if p.scheme != "https" or not any(gazda == g.lstrip(".") or (g.startswith(".") and gazda.endswith(g)) for g in GAZDE_PERMISE):
        return "Adresa de notificari nu e a unui serviciu cunoscut (Google, Apple, Mozilla, Microsoft)"
    if len(endpoint) > 1000:
        return "Adresa de notificari e prea lunga"
    try:
        if len(din_b64u(p256dh)) != 65 or len(din_b64u(auth)) < 16:
            raise ValueError
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), din_b64u(p256dh))
    except Exception:  # noqa: BLE001 - orice cheie stricata = abonament invalid
        return "Cheile abonarii sunt invalide"
    return None


# ------------------------------------------------------------------ textele (scurte, fara date medicale)

# aceleasi titluri ca interfata (interfata/lib/instructiuni.ts, TITLU)
TITLU_REGULA = {
    "gaz": "gaz detectat", "co": "monoxid de carbon", "flacara": "flacara detectata", "incendiu": "incendiu",
    "apa": "apa pe podea", "inactivitate_baie": "posibila cadere", "inactivitate": "fara miscare",
    "pat_gol_noapte": "pat gol noaptea", "pat_fara_miscare": "fara miscare in pat", "ajutor": "cerere de ajutor",
    "senzori_offline": "senzori offline", "senzor_defect": "senzor defect", "camera_offline": "camera nu raporteaza",
    "pana_curent": "pana de curent", "baterie_critica": "baterie critica", "usa_fara_adult": "usa deschisa",
    "usa_deschisa": "usa deschisa", "iesire_noapte": "iesire din casa noaptea",
    "copil_singur_bucatarie": "copil singur in bucatarie", "cartela_necunoscuta": "cartela necunoscuta la usa",
    "cititor_blocat": "cititor de cartele blocat", "temperatura": "temperatura", "umiditate": "umiditate",
    "aer": "calitatea aerului", "rutina": "abatere de la rutina",
}
CAMERA = {"hol": "hol", "living": "living", "bucatarie": "bucatarie", "baie": "baie", "dormitor": "dormitor"}


def text_alerta(m: dict) -> dict:
    urgenta = m.get("nivel") == "urgenta"
    ce = TITLU_REGULA.get(str(m.get("regula") or ""), "alerta")
    unde = CAMERA.get(str(m.get("camera") or ""))
    return {
        "titlu": f"{'URGENTA' if urgenta else 'Atentie'}: {ce}",
        "text": (f"In {unde}. " if unde else "") + "Deschideti Dome.",
        "url": "/alerte/", "tag": f"alerta-{m.get('id')}", "urgent": urgenta,
    }


def text_chat(m: dict) -> dict:
    de = m.get("nume") or ("persoana din casa" if m.get("de") == "persoana" else "familie")
    return {"titlu": f"Mesaj nou de la {de}", "text": "Deschideti chat-ul din Dome.",
            "url": "/chat/", "tag": "chat", "urgent": False}


def text_reminder(r: dict) -> dict:
    pentru = f"Pentru {r['pentru']}. " if r.get("pentru") else ""
    return {"titlu": f"Reminder la {r.get('ora')}", "text": f"{pentru}Deschideti Dome.",
            "url": "/remindere/", "tag": f"reminder-{r.get('id')}", "urgent": False}


def remindere_de_sunat(lista: list, acum: float, trimise: set) -> list[dict]:
    """Aceeasi regula ca interfata (lib/remindere.ts, deSunat): cu ora, cu alarma, nebifat azi,
    in prima ora dupa momentul lui. Fiecare (id, zi) o singura data."""
    lt = time.localtime(acum)
    azi = time.strftime("%Y-%m-%d", lt)
    rezultat = []
    for r in lista:
        if not isinstance(r, dict) or not r.get("ora") or r.get("alarma") is False:
            continue
        rep, data = r.get("repetare"), str(r.get("data") or "")
        if (rep == "o_data" and data != azi) or (rep == "zilnic" and data > azi):
            continue
        facut = r.get("facutLa")
        if isinstance(facut, (int, float)) and time.strftime("%Y-%m-%d", time.localtime(facut / 1000)) == azi:
            continue
        try:
            h, mn = (int(x) for x in str(r["ora"]).split(":")[:2])
        except ValueError:
            continue
        moment = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, h, mn, 0, 0, 0, -1))
        amanat = r.get("amanatPana")
        if isinstance(amanat, (int, float)) and amanat / 1000 > moment:
            moment = amanat / 1000
        cheie = (str(r.get("id")), azi, moment)
        if moment <= acum < moment + 3600 and cheie not in trimise:
            trimise.add(cheie)
            rezultat.append(r)
    return rezultat


# ------------------------------------------------------------------ trimiterea

class Notificari:
    """Abonamentele (tinute si in memorie: merg si daca stick-ul e scos dupa pornire) si trimiterea."""

    def __init__(self, db, vapid: Vapid | None, client_http=None):
        self.db = db
        self.vapid = vapid
        self._http = client_http           # testele pun aici un client fals
        self._abonamente: list[Abonament] | None = None
        self.trimise_remindere: set = set()

    @property
    def activ(self) -> bool:
        return self.vapid is not None

    def abonamente(self) -> list[Abonament]:
        if self._abonamente is None and self.db.deblocat:
            self._abonamente = [Abonament(**a) for a in self.db.abonamente_push()]
        return list(self._abonamente or [])

    def aboneaza(self, locatar_id: int, endpoint: str, p256dh: str, auth: str) -> None:
        self.db.salveaza_abonament_push(locatar_id, endpoint, p256dh, auth, MAX_PE_CONT)
        self._abonamente = None

    def dezaboneaza(self, endpoint: str, locatar_id: int | None = None) -> bool:
        gata = self.db.sterge_abonament_push(endpoint, locatar_id)
        self._abonamente = None
        return gata

    async def trimite(self, notificare: dict, catre: list[Abonament], urgent: bool | None = None) -> int:
        """Trimite tuturor; abonamentele expirate (404 / 410) se sterg. Intoarce cate au plecat."""
        if not self.vapid or not catre:
            return 0
        import httpx
        corp = json.dumps(notificare, ensure_ascii=False).encode()
        urgenta = "high" if (notificare.get("urgent") if urgent is None else urgent) else "normal"
        client = self._http or httpx.AsyncClient(timeout=10)
        ok = 0
        try:
            for a in catre:
                try:
                    r = await client.post(a.endpoint, content=cripteaza(corp, a.p256dh, a.auth), headers={
                        "Authorization": self.vapid.antet(a.endpoint), "Content-Encoding": "aes128gcm",
                        "Content-Type": "application/octet-stream", "TTL": str(TTL_S), "Urgency": urgenta,
                    })
                except Exception as e:  # noqa: BLE001 - un telefon picat nu opreste restul
                    log.warning("Notificare netrimisa (%s): %s", urlsplit(a.endpoint).hostname, type(e).__name__)
                    continue
                if r.status_code in (404, 410):
                    self.dezaboneaza(a.endpoint)
                elif r.status_code >= 400:
                    log.warning("Serviciul de notificari a raspuns %s (%s)", r.status_code, urlsplit(a.endpoint).hostname)
                else:
                    ok += 1
        finally:
            if self._http is None:
                await client.aclose()
        return ok

    async def la_alerta(self, m: dict) -> int:
        """Din nucleu.distribuie: alertele noi de urgenta si de atentie (info nu)."""
        if m.get("nivel") not in ("urgenta", "atentie") or m.get("confirmata"):
            return 0
        return await self.trimite(text_alerta(m), self.abonamente())

    async def la_chat(self, m: dict, autor_id: int | None) -> int:
        """Mesaj pe chat: tuturor, in afara de telefoanele celui care l-a scris."""
        return await self.trimite(text_chat(m), [a for a in self.abonamente() if a.locatar_id != autor_id])

    async def verifica_remindere(self, acum: float | None = None) -> int:
        """O data pe minut (nucleu): reminderele care tocmai trebuie sa sune."""
        if not self.vapid or not self.db.deblocat:
            return 0
        abonamente = self.abonamente()
        if not abonamente:
            return 0
        n = 0
        for r in remindere_de_sunat(self.db.remindere(), acum or time.time(), self.trimise_remindere):
            n += await self.trimite(text_reminder(r), abonamente)
        return n
