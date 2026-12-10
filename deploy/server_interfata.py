"""Serveste interfata (folderul interfata/out) pe portul 3000, pe Raspberry Pi,
si face puntea spre serviciul de viziune (camera de la usa) pana la legarea de backend.

    python3 server_interfata.py /home/fourtrace/casa/interfata/out

Rute (toate cele de mai jos, DOAR de pe Pi insusi = ecranul casei; din retea: 403):
  POST /__iesi                  TEMPORAR: inchide interfata (kiosk) -> desktop
  GET  /viziune/video           fluxul camerei de la usa, cu chenarul si numele recunoscut
  GET  /viziune/stare           camera merge? ce model? cate fete inrolate?
  GET  /viziune/fete            ID-urile persoanelor cu fata inrolata (fara nume, fara embedding)
  GET  /viziune/evenimente      evenimentele viziunii, live (Server-Sent Events)
  POST /viziune/inrolare        "Scanare fata": {id, nume, consimtamant}
  POST /viziune/sterge/<id>     sterge fata persoanei (dreptul de a fi uitat)
  POST /viziune/prezenta        simuleaza senzorul de prezenta de la usa (demo)
  POST /intern/viziune          viziunea trimite evenimentele aici (antet X-Cheie-Interna);
                                le dam mai departe interfetei si backend-ului

Acces cu amprenta de pe telefon (deploy/acces.py, prin https Tailscale):
  POST /acces/cod               ecranul casei: cod de inregistrare (5 min) + adresa pentru QR
  GET  /acces/chei?nume=Ion     ecranul casei: cate telefoane are inregistrate persoana
  POST /acces/sterge            ecranul casei: sterge amprentele persoanei
  POST /acces/inregistrare/*    telefonul: inregistreaza cheia (amprenta ramane in telefon)
  POST /acces/usa/*             telefonul: amprenta -> usa se deschide (doar pe Wi-Fi-ul casei)
  POST /acces/login/*           telefonul: amprenta -> conectare in aplicatie (in locul PIN-ului)

Secretele (JWT_SECRET, CHEIE_INTERNA) se citesc din viziune/.env si NU ajung in browser.
"""
import base64
import functools
import hashlib
import hmac
import http.server
import json
import os
import queue
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import acces

DIRECTOR = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/casa/interfata/out")
PORT = int(os.environ.get("PORT_INTERFATA", "3000"))
IESIRE = os.environ.get("IESIRE_KIOSK", "1") == "1"
VIZIUNE = os.environ.get("VIZIUNE_URL", "http://127.0.0.1:8001")
BACKEND = os.environ.get("BACKEND_URL", "http://127.0.0.1:8000")
ENV_VIZIUNE = Path(os.environ.get("VIZIUNE_ENV", os.path.expanduser("~/casa/viziune/.env")))
LOCAL = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}


def citeste_env(cale: Path) -> dict:
    d = {}
    if cale.exists():
        for rand in cale.read_text(encoding="utf-8").splitlines():
            rand = rand.strip()
            if rand and not rand.startswith("#") and "=" in rand:
                k, v = rand.split("=", 1)
                d[k.strip()] = v.strip()
    return d


SECRETE = citeste_env(ENV_VIZIUNE)
JWT_SECRET = SECRETE.get("JWT_SECRET", "")
CHEIE_INTERNA = SECRETE.get("CHEIE_INTERNA", "")
acces.BACKEND, acces.CHEIE_INTERNA = BACKEND, CHEIE_INTERNA
# Doar pe Pi: ecranul (localhost) si telefonul prin `tailscale serve` (care vine tot de pe localhost).
# 0.0.0.0 ar deschide pagina si /acces/* oricui e pe Wi-Fi-ul casei, cu X-Forwarded-For falsificabil.
ASCULTA = os.environ.get("ASCULTA", "127.0.0.1")


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def token_ecran(minute: int = 10) -> str:
    """JWT HS256 de scurta durata pentru fluxul video, emis doar pentru ecranul Pi-ului."""
    acum = int(time.time())
    antet = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    corp = _b64(json.dumps({"sub": "ecran", "rol": "admin", "iat": acum, "exp": acum + minute * 60}).encode())
    semn = _b64(hmac.new(JWT_SECRET.encode(), f"{antet}.{corp}".encode(), hashlib.sha256).digest())
    return f"{antet}.{corp}.{semn}"


# ---------------------------------------------------------------- evenimente (SSE)
_abonati: list[queue.Queue] = []
_lacat = threading.Lock()


def difuzeaza(ev: dict) -> None:
    with _lacat:
        for q in list(_abonati):
            try:
                q.put_nowait(ev)
            except queue.Full:
                pass


def spre_backend(corp: bytes) -> None:
    """Evenimentele ajung si la backend (jurnalul de acces, usa), cand acesta le asteapta."""
    try:
        cerere = urllib.request.Request(f"{BACKEND}/intern/viziune", data=corp, method="POST",
                                        headers={"Content-Type": "application/json", "X-Cheie-Interna": CHEIE_INTERNA})
        urllib.request.urlopen(cerere, timeout=2).read()
    except Exception:
        pass


def catre_viziune(metoda: str, cale: str, corp: dict | None = None, timeout: float = 5.0):
    date = json.dumps(corp).encode() if corp is not None else None
    cerere = urllib.request.Request(f"{VIZIUNE}{cale}", data=date, method=metoda,
                                    headers={"Content-Type": "application/json", "X-Cheie-Interna": CHEIE_INTERNA})
    try:
        with urllib.request.urlopen(cerere, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {"detail": str(e)}
    except Exception as e:
        return 503, {"detail": f"Viziunea nu raspunde ({e.__class__.__name__})"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):   # fara token-uri in jurnal
        sys.stderr.write("%s %s\n" % (self.client_address[0], fmt % args))

    # Cache: fara antet, Chromium tinea paginile vechi si dupa o actualizare. Paginile si datele
    # Next.js (index.txt) amestecate din doua versiuni -> Next reincarca pagina -> PIN-ul se pierdea.
    # Paginile se verifica la fiecare cerere (304 daca nu s-au schimbat); /_next/static are hash in nume.
    def send_header(self, cheie, valoare):
        if cheie.lower() == "cache-control":
            self._cache_setat = True
        super().send_header(cheie, valoare)

    def end_headers(self):
        if not getattr(self, "_cache_setat", False):
            static = self.path.split("?", 1)[0].startswith("/_next/static/")
            self.send_header("Cache-Control", "public, max-age=31536000, immutable" if static else "no-cache")
        self._cache_setat = False
        super().end_headers()

    def _prin_proxy(self) -> bool:
        """Cererile prin Tailscale (https) vin si ele de la 127.0.0.1, dar cu antete de proxy:
        sunt telefoane, NU ecranul casei."""
        return any(self.headers.get(h) for h in ("X-Forwarded-For", "X-Forwarded-Host", "Tailscale-User-Login"))

    def _e_ecranul(self) -> bool:
        return self.client_address[0] in LOCAL and not self._prin_proxy()

    def _local(self) -> bool:
        if self._e_ecranul():
            return True
        self._json(403, {"detail": "Camera si fetele: doar de pe ecranul casei"})
        return False

    def _client(self) -> str:
        """IP-ul telefonului. X-Forwarded-For e crezut doar de la proxy-ul local (tailscale serve), si
        doar ULTIMA adresa (pusa de proxy); primele le poate scrie oricine (blocarea si regula
        "doar acasa" se ocoleau schimband antetul)."""
        xff = self.headers.get("X-Forwarded-For")
        if xff and self.client_address[0] in LOCAL:
            return xff.split(",")[-1].strip()
        return self.client_address[0]

    def _origine(self) -> tuple[str, str]:
        """(rp_id, origine) pentru WebAuthn: numele de domeniu al paginii (https prin Tailscale)."""
        host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "localhost"
        rp_id = host.split(":")[0]
        schema = "https" if self.headers.get("X-Forwarded-Proto") == "https" or rp_id.endswith(".ts.net") else "http"
        return rp_id, f"{schema}://{host}"

    def _json(self, cod: int, date: dict) -> None:
        corp = json.dumps(date).encode()
        self.send_response(cod)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(corp)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corp)

    def _corp(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(n) or b"{}") if n else {}
        except ValueError:
            return {}

    # ------------------------------------------------------------ GET
    def do_GET(self):
        if self.path.startswith("/viziune/video"):
            if self._local():
                self._video()
            return
        if self.path.startswith("/viziune/stare"):
            if self._local():
                self._json(*catre_viziune("GET", "/stare"))
            return
        if self.path.startswith("/viziune/fete"):   # ID-urile persoanelor cu fata inrolata
            if self._local():
                self._json(*catre_viziune("GET", "/intern/fete"))
            return
        if self.path.startswith("/viziune/evenimente"):
            if self._local():
                self._evenimente()
            return
        if self.path.startswith("/acces/adresa"):   # ecranul casei: adresa https pentru QR-ul de pe pagina /usa
            if self._local():
                self._json(200, {"url": acces.adresa_tailscale()})
            return
        if self.path.startswith("/acces/chei"):
            if self._local():
                from urllib.parse import parse_qs, urlparse
                nume = (parse_qs(urlparse(self.path).query).get("nume") or [""])[0]
                try:
                    self._json(200, {"chei": acces.chei_locatar(nume)})
                except acces.EroareAcces as e:
                    self._json(e.cod, {"detail": str(e)})
            return
        super().do_GET()

    def _video(self) -> None:
        if not JWT_SECRET:
            self._json(503, {"detail": "JWT_SECRET lipseste din viziune/.env"})
            return
        try:
            sursa = urllib.request.urlopen(f"{VIZIUNE}/video/usa?cutii=1&token={token_ecran()}", timeout=5)
        except Exception as e:
            self._json(503, {"detail": f"Camera nu raspunde ({e.__class__.__name__})"})
            return
        self.send_response(200)
        self.send_header("Content-Type", sursa.headers.get("Content-Type", "multipart/x-mixed-replace"))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            while True:
                bucata = sursa.read(8192)
                if not bucata:
                    break
                self.wfile.write(bucata)
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass   # fereastra s-a inchis
        finally:
            sursa.close()

    def _evenimente(self) -> None:
        q: queue.Queue = queue.Queue(maxsize=100)
        with _lacat:
            _abonati.append(q)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(b": conectat\n\n")
            self.wfile.flush()
            while True:
                try:
                    ev = q.get(timeout=15)
                    self.wfile.write(f"data: {json.dumps(ev, ensure_ascii=False)}\n\n".encode())
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")   # tine conexiunea deschisa
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with _lacat:
                if q in _abonati:
                    _abonati.remove(q)

    # ------------------------------------------------------------ POST
    def do_POST(self):
        cale = self.path.split("?")[0]
        if cale == "/__iesi":
            if not IESIRE:
                self.send_error(404)
            elif not self._e_ecranul():
                self.send_error(403, "Doar de pe ecranul Pi-ului")
            else:
                self.send_response(204)
                self.end_headers()
                # raspundem intai, apoi inchidem fereastra kiosk (serviciile raman pornite)
                subprocess.Popen(["sh", "-c", "sleep 0.3; pkill -f 'chromium.*casa-kios[k]'"])
            return
        if cale == "/intern/viziune":   # evenimentele de la serviciul de viziune
            ok = self._e_ecranul() and CHEIE_INTERNA and hmac.compare_digest(
                self.headers.get("X-Cheie-Interna", ""), CHEIE_INTERNA)
            if not ok:
                self._json(403, {"detail": "Acces interzis"})
                return
            n = int(self.headers.get("Content-Length") or 0)
            corp = self.rfile.read(n)
            try:
                difuzeaza(json.loads(corp))
            except ValueError:
                pass
            threading.Thread(target=spre_backend, args=(corp,), daemon=True).start()
            self._json(200, {"ok": True})
            return
        if cale.startswith("/acces/"):
            self._acces(cale)
            return
        if not cale.startswith("/viziune/") or not self._local():
            if not cale.startswith("/viziune/"):
                self.send_error(404)
            return
        if cale == "/viziune/inrolare":
            c = self._corp()
            cod, r = catre_viziune("POST", "/intern/inrolare", {
                "id": int(c.get("id", 0)), "nume": str(c.get("nume", ""))[:60],
                "consimtamant": bool(c.get("consimtamant"))}, timeout=45)
            r.pop("embedding", None)   # embedding-ul ramane pe Pi, criptat; nu-l trimitem in browser
            self._json(cod, r)
        elif cale.startswith("/viziune/sterge/"):
            pid = cale.rsplit("/", 1)[-1]
            self._json(*catre_viziune("DELETE", f"/intern/fete/{int(pid) if pid.isdigit() else 0}"))
        elif cale == "/viziune/prezenta":
            # demo: senzorul de prezenta de la usa (placeholder pe Arduino, S_PREZENTA)
            self._json(*catre_viziune("POST", "/intern/arduino", {"camera": "hol", "prezenta": 1, "curent": 1}))
        else:
            self.send_error(404)


def deschide_usa(persoana: dict) -> tuple[bool, str]:
    """Usa se deschide prin backend (singurul care vorbeste cu Arduino); intra in jurnalul de acces."""
    token = acces.token_backend(JWT_SECRET, persoana["locatar_id"], persoana["nume"], persoana["rol"])
    cerere = urllib.request.Request(f"{BACKEND}/comenzi/usa", data=b"{}", method="POST",
                                    headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(cerere, timeout=5) as r:
            d = json.loads(r.read() or b"{}")
            return True, str(d.get("motiv") or d.get("detail") or "")
    except urllib.error.HTTPError as e:
        try:
            return False, str(json.loads(e.read() or b"{}").get("detail", e.code))
        except ValueError:
            return False, str(e.code)
    except Exception as e:
        return False, f"backend indisponibil ({e.__class__.__name__})"


def token_amprenta(locatar_id: int) -> tuple[int, dict]:
    """Token-ul de sesiune pentru conectarea cu amprenta: il emite backend-ul (aceleasi reguli si
    acelasi jurnal ca la PIN). Puntea doar a verificat amprenta."""
    cerere = urllib.request.Request(f"{BACKEND}/intern/auth/amprenta", method="POST",
                                    data=json.dumps({"id": locatar_id}).encode(),
                                    headers={"Content-Type": "application/json", "X-Cheie-Interna": CHEIE_INTERNA})
    try:
        with urllib.request.urlopen(cerere, timeout=5) as r:
            return 200, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {"detail": "Conectarea a esuat"}
    except Exception as e:
        return 503, {"detail": f"Casa nu raspunde ({e.__class__.__name__})"}


def anunta_usa(nume: str) -> None:
    """Ecranul casei: "Usa deschisa - Bun venit, Ion!" + usa rosie pe plan 5 s."""
    difuzeaza({"tip": "cartela", "rezultat": "permis", "nume": nume, "metoda": "amprenta"})
    difuzeaza({"camera": "hol", "usa": 1, "curent": 1})
    threading.Timer(5.0, lambda: difuzeaza({"camera": "hol", "usa": 0, "curent": 1})).start()


ACCES = acces.Acces()


def _acces(self: Handler, cale: str) -> None:
    c = self._corp()
    rp_id, origine = self._origine()
    client = self._client()
    try:
        if cale == "/acces/cod":                        # pe ecranul casei
            if not self._local():
                return
            r = ACCES.cod_nou(str(c.get("nume", "")))
            adresa = acces.adresa_tailscale()
            r["url"] = f"{adresa}/usa/?cod={r['cod']}" if adresa else None
            self._json(200, r)
        elif cale == "/acces/sterge":
            if self._local():
                self._json(200, {"sterse": acces.sterge_chei(str(c.get("nume", "")))})
        elif cale == "/acces/inregistrare/start":
            self._json(200, ACCES.inregistrare_start(str(c.get("cod", "")), rp_id))
        elif cale == "/acces/inregistrare/final":
            self._json(200, ACCES.inregistrare_final(c["raspuns"], origine, self.headers.get("User-Agent", "")))
        elif cale == "/acces/login/start":            # telefonul: conectare in aplicatie cu amprenta
            ACCES.blocat(client)
            self._json(200, ACCES.login_start(rp_id))
        elif cale == "/acces/login/final":
            ACCES.blocat(client)
            try:
                persoana = ACCES.login_final(c["raspuns"], origine)
            except acces.EroareAcces:
                ACCES.esec(client)
                raise
            ACCES.succes(client)
            cod, raspuns = token_amprenta(persoana["locatar_id"])
            self._json(cod, raspuns)
        elif cale == "/acces/usa/start":
            ACCES.blocat(client)
            self._json(200, ACCES.usa_start(rp_id))
        elif cale == "/acces/usa/final":
            ACCES.blocat(client)
            try:
                persoana = ACCES.usa_final(c["raspuns"], origine)
            except acces.EroareAcces:
                ACCES.esec(client)
                raise
            # regula: doar de pe ecranul casei sau cu telefonul pe Wi-Fi-ul casei (conexiune directa)
            if not self._e_ecranul() and not acces.telefon_acasa(client):
                sys.stderr.write(f"[acces] REFUZAT {persoana['nume']}: telefonul nu e pe Wi-Fi-ul casei ({client})\n")
                raise acces.EroareAcces("Usa se deschide cu amprenta doar cand telefonul e pe Wi-Fi-ul casei.", 403)
            ACCES.succes(client)
            ok, motiv = deschide_usa(persoana)
            sys.stderr.write(f"[acces] amprenta {persoana['nume']}: usa {'DESCHISA' if ok else 'NU s-a deschis'} {motiv}\n")
            if ok:
                anunta_usa(persoana["nume"])
                self._json(200, {"ok": True, "nume": persoana["nume"], "mesaj": f"Bun venit, {persoana['nume']}! Usa s-a deschis."})
            else:
                self._json(502, {"ok": False, "detail": f"Amprenta e corecta, dar usa nu a raspuns ({motiv})."})
        else:
            self.send_error(404)
    except acces.EroareAcces as e:
        self._json(e.cod, {"detail": str(e)})
    except (KeyError, TypeError, ValueError):
        self._json(400, {"detail": "Cerere invalida"})


Handler._acces = _acces


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer((ASCULTA, PORT), functools.partial(Handler, directory=DIRECTOR))
    server.daemon_threads = True
    print(f"Interfata: {DIRECTOR} pe portul {PORT} | iesire din kiosk: {'DA' if IESIRE else 'nu'} | "
          f"viziune: {VIZIUNE} ({'secrete OK' if JWT_SECRET and CHEIE_INTERNA else 'FARA secrete in ' + str(ENV_VIZIUNE)})",
          flush=True)
    server.serve_forever()
