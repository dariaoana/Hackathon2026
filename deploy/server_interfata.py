"""Serveste interfata (folderul interfata/out) pe portul 3000, pe Raspberry Pi,
si face puntea spre serviciul de viziune (camera de la usa) pana la legarea de backend.

    python3 server_interfata.py /home/fourtrace/casa/interfata/out

Rute (toate cele de mai jos, DOAR de pe Pi insusi = ecranul casei; din retea: 403):
  POST /__iesi                  TEMPORAR: inchide interfata (kiosk) -> desktop
  GET  /viziune/video           fluxul camerei, cu chenarul si numele recunoscut; EXCEPTIE: merge si
                                din retea (telefon) cu ?bilet= de unica folosinta, dat de backend
                                (POST /api/camera/bilet, adult cu PIN), maxim 5 minute pe bilet
  GET  /viziune/stare           camera merge? ce model? cate fete inrolate?
  GET  /viziune/fete            ID-urile persoanelor cu fata inrolata (fara nume, fara embedding)
  GET  /viziune/evenimente      evenimentele viziunii, live (Server-Sent Events)
  POST /viziune/inrolare        "Scanare fata": {id, nume, consimtamant}
  POST /viziune/sterge/<id>     sterge fata persoanei (dreptul de a fi uitat)
  POST /viziune/prezenta        simuleaza senzorul de prezenta de la usa (demo)
  POST /intern/viziune          viziunea trimite evenimentele aici (antet X-Cheie-Interna);
                                le dam mai departe interfetei si backend-ului

  POST /__lumina                {"mod": "redus" | "stins" | "normal"}: lumina display-ului (pana de curent;
                                "stins" = display oprit sub pragul de baterie, ramane doar placa)

Interfata de urgenta a placii (ESP8266, arduino/casa_esp), pentru ecran SI pentru telefon:
  GET/POST /urgenta/...         dat mai departe la ESP (ESP_URL): /urgenta/standby = ora + bateria,
                                /urgenta/ = starea casei, /urgenta/detalii = valori + ventilator (parola).
                                La pana de curent, interfata trece singura aici; dupa ce Arduino taie
                                Pi-ul (baterie sub 50%), pagina ramane doar direct pe placa.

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
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import acces
import retea

DIRECTOR = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/casa/interfata/out")
PORT = int(os.environ.get("PORT_INTERFATA", "3000"))
IESIRE = os.environ.get("IESIRE_KIOSK", "1") == "1"
VIZIUNE = os.environ.get("VIZIUNE_URL", "http://127.0.0.1:8001")
BACKEND = os.environ.get("BACKEND_URL", "http://127.0.0.1:8000")
VIDEO_TELEFON_MAXIM_S = 300   # imaginea camerei pe telefon se opreste singura dupa 5 minute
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

# Placa ESP: pe Wi-Fi-ul casei (mDNS) sau, cand routerul e fara curent, in reteaua ei (192.168.4.1).
ESP_ADRESE = [a.strip().rstrip("/") for a in
              os.environ.get("ESP_URL", "http://dome-urgenta.local,http://192.168.4.1").split(",") if a.strip()]
ESP_TIMEOUT_S = float(os.environ.get("ESP_TIMEOUT_S", "3"))
LUMINA_REDUSA = float(os.environ.get("LUMINA_REDUSA", "0.15"))   # din lumina maxima, la pana de curent


# ---------------------------------------------------------------- placa ESP (interfata de urgenta)
class _FaraRedirect(urllib.request.HTTPRedirectHandler):
    """Redirectarile ESP-ului (303 dupa comanda ventilatorului) ajung la browser, nu le urmam aici."""
    def redirect_request(self, *args, **kwargs):
        return None


_DESCHIDE_ESP = urllib.request.build_opener(_FaraRedirect)
_esp_bun = [0]   # indexul ultimei adrese care a raspuns: incercata prima


def catre_esp(metoda: str, cale: str, corp: bytes | None, antete: dict):
    """(cod, antete, corp) de la ESP sau None daca nicio adresa nu raspunde."""
    n = len(ESP_ADRESE)
    for k in range(n):
        i = (_esp_bun[0] + k) % n
        cerere = urllib.request.Request(ESP_ADRESE[i] + cale, data=corp, method=metoda, headers=antete)
        try:
            with _DESCHIDE_ESP.open(cerere, timeout=ESP_TIMEOUT_S) as r:
                rez = (r.status, r.headers, r.read(200_000))
        except urllib.error.HTTPError as e:   # 401 (parola), 303, 404, 429: raspunsuri ale placii
            rez = (e.code, e.headers, e.read(200_000))
        except Exception:
            continue
        _esp_bun[0] = i
        return rez
    return None


# ---------------------------------------------------------------- lumina display-ului
# Display-ul oficial de 7": /sys/class/backlight/*/brightness. Scrierea cere drepturi: regula udev
# din deploy/README.md (grupul video). Fara display sau fara drepturi: {"ok": false}, nimic altceva.
_lumina = {"ceruta": "normal", "alarma": False, "originala": None}
_lacat_lumina = threading.Lock()


def _aplica_lumina() -> bool:
    # o alarma aprinde ecranul la normal, si cand e redus sau stins
    mod = "normal" if _lumina["alarma"] else _lumina["ceruta"]
    for d in sorted(Path("/sys/class/backlight").glob("*")):
        try:
            maxim = int((d / "max_brightness").read_text())
            actual = int((d / "brightness").read_text())
            if mod in ("redus", "stins"):
                if _lumina["originala"] is None:
                    _lumina["originala"] = actual
                tinta = 0 if mod == "stins" else max(1, round(maxim * LUMINA_REDUSA))
            else:
                tinta = _lumina["originala"] if _lumina["originala"] is not None else maxim
            if tinta != actual:
                (d / "brightness").write_text(str(tinta))
            return True
        except (OSError, ValueError):
            continue
    return False


def seteaza_lumina(ceruta: str | None = None, alarma: bool | None = None) -> bool:
    with _lacat_lumina:
        if ceruta is not None:
            _lumina["ceruta"] = ceruta
        if alarma is not None:
            if alarma == _lumina["alarma"] and ceruta is None:
                return True   # nimic nou (fiecare reincarcare a paginii de standby trece pe aici)
            _lumina["alarma"] = alarma
        ok = _aplica_lumina()
        if _lumina["ceruta"] == "normal" and not _lumina["alarma"]:
            _lumina["originala"] = None
        return ok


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


def rol_din_token(token: str | None) -> str | None:
    """Rolul contului dupa backend ("admin" / "locatar"), nu dupa ce spune pagina. None = fara cont valid."""
    if not token:
        return None
    for cale, rol in (("/admin/securitate", "admin"), ("/locatari", "locatar")):
        cerere = urllib.request.Request(f"{BACKEND}{cale}", headers={"Authorization": f"Bearer {token}"})
        try:
            with urllib.request.urlopen(cerere, timeout=4) as r:
                if r.status == 200:
                    return rol
        except (urllib.error.URLError, OSError, ValueError):
            continue
    return None


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):   # fara token-uri si bilete in jurnal
        sys.stderr.write("%s %s\n" % (self.client_address[0], re.sub(r"(bilet|token)=[^&\s\"]+", r"\1=***", fmt % args)))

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

    def _bilet_camera_bun(self) -> bool:
        """Telefonul (prin Tailscale): biletul de unica folosinta cerut de aplicatie la backend
        (POST /api/camera/bilet, cu PIN-ul unui adult). Backend-ul il verifica si il consuma."""
        from urllib.parse import parse_qs, urlparse
        bilet = (parse_qs(urlparse(self.path).query).get("bilet") or [""])[0]
        if not (20 <= len(bilet) <= 100) or not CHEIE_INTERNA:
            return False
        try:
            cerere = urllib.request.Request(f"{BACKEND}/intern/camera/bilet", data=json.dumps({"bilet": bilet}).encode(),
                                            method="POST", headers={"Content-Type": "application/json", "X-Cheie-Interna": CHEIE_INTERNA})
            with urllib.request.urlopen(cerere, timeout=5) as r:
                return r.status == 200
        except Exception:
            return False

    def _local(self) -> bool:
        if self._e_ecranul():
            return True
        self._json(403, {"detail": "Camera si fetele: doar de pe ecranul casei"})
        return False

    def _alt_site(self) -> bool:
        """POST trimis de alta pagina (formular sau script de pe alt site, ori dintr-un document cu
        origine "null"): refuzat. Interfata trimite doar de pe aceeasi adresa; viziunea (Python) nu
        trimite antetele astea."""
        site = self.headers.get("Sec-Fetch-Site")
        return (site is not None and site not in ("same-origin", "none")) or self.headers.get("Origin") == "null"

    # ------------------------------------------------------------ interfata de urgenta (ESP)
    def _urgenta(self, metoda: str) -> None:
        cale = self.path[len("/urgenta"):]
        if not cale.startswith("/"):   # "/urgenta" sau "/urgenta?x": fara "/" final, legaturile relative s-ar strica
            self.send_response(308)
            self.send_header("Location", "/urgenta/" + cale)
            self.end_headers()
            return
        corp = None
        if metoda == "POST":
            n = min(int(self.headers.get("Content-Length") or 0), 4096)
            corp = self.rfile.read(n)
        antete = {"X-Prin-Pi": "1", "X-Ora": str(int(time.time()))}   # ESP-ul nu are ceas
        for h in ("Authorization", "Content-Type"):
            if self.headers.get(h):
                antete[h] = self.headers[h]
        rez = catre_esp(metoda, cale, corp, antete)
        if rez is None:
            corp_err = ("<!doctype html><meta charset=utf-8><meta http-equiv=refresh content='5;url=/'>"
                        "<meta name=viewport content='width=device-width,initial-scale=1'>"
                        "<body style='margin:0;display:grid;place-items:center;height:100vh;background:#02060b;"
                        "color:#aab6c6;font:20px system-ui;text-align:center'>"
                        "<p>Placa de urgenta nu raspunde.<br><small>Revin la interfata casei...</small></p>").encode()
            self.send_response(502)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(corp_err)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(corp_err)
            return
        cod, antete_esp, continut = rez
        if self._e_ecranul():   # alarma pe placa: lumina ecranului revine la normal cat dureaza
            seteaza_lumina(alarma=antete_esp.get("X-Alarma") == "1")
        _, origine = self._origine()
        if not re.fullmatch(r"https?://[A-Za-z0-9.\-]+(:\d+)?", origine):   # antetul Host intra in CSP
            origine = "'none'"
        else:
            origine += "/urgenta/"
        self.send_response(cod)
        for h in ("Content-Type", "WWW-Authenticate"):
            if antete_esp.get(h):
                self.send_header(h, antete_esp[h])
        loc = antete_esp.get("Location")
        if loc:
            self.send_header("Location", "/urgenta" + loc if loc.startswith("/") else loc)
        # Pagina placii ruleaza pe adresa interfetei: FARA scripturi si cu formularele doar spre
        # /urgenta/. O placa falsa (alt ESP in retea) nu poate folosi drepturile ecranului.
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; style-src 'unsafe-inline'; img-src data:; "
                         f"form-action {origine}; frame-ancestors 'none'; base-uri 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(continut)))
        self.end_headers()
        self.wfile.write(continut)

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

    # ------------------------------------------------------------ Wi-Fi si Bluetooth (deploy/retea.py)
    def _retea(self, metoda: str) -> None:
        """Doar ecranul casei. Starea (iconitele din antet) fara cont; lista si schimbarile cer PIN:
        Bluetooth = locatar sau admin, Wi-Fi = doar admin (o retea gresita scoate casa de pe internet)."""
        if not self._e_ecranul():
            self._json(403, {"detail": "Wi-Fi si Bluetooth se schimba doar de pe ecranul casei"})
            return
        cale, _, query = self.path.partition("?")
        if metoda == "GET" and cale == "/__retea":
            self._json(200, {"wifi": retea.stare_wifi(), "bt": retea.stare_bt()})
            return
        antet = self.headers.get("Authorization", "")
        rol = rol_din_token(antet[7:].strip() if antet.lower().startswith("bearer ") else None)
        wifi = cale == "/__retea/wifi"
        if cale not in ("/__retea/wifi", "/__retea/bt"):
            self.send_error(404)
            return
        if rol is None or (wifi and rol != "admin"):
            self._json(403, {"detail": "Wi-Fi-ul il schimba doar administratorul" if wifi and rol else "Deblocati cu PIN-ul"})
            return
        if metoda == "GET":
            if wifi:
                self._json(200, {"retele": retea.retele_wifi(rescan="rescan=1" in query)})
            else:
                self._json(200, {"dispozitive": retea.dispozitive_bt(cauta="cauta=1" in query)})
            return
        corp = self._corp()
        if wifi:
            parola = corp.get("parola")
            ok, mesaj = retea.conecteaza_wifi(str(corp.get("ssid") or ""), str(parola) if parola else None)
        else:
            ok, mesaj = retea.actiune_bt(str(corp.get("mac") or ""), str(corp.get("actiune") or ""))
        self._json(200 if ok else 409, {"ok": ok, "detail": mesaj})

    # ------------------------------------------------------------ GET
    def do_GET(self):
        if self.path == "/__retea" or self.path.startswith(("/__retea/", "/__retea?")):
            self._retea("GET")
            return
        if self.path == "/urgenta" or self.path.startswith(("/urgenta/", "/urgenta?")):
            self._urgenta("GET")
            return
        if self.path.startswith("/viziune/video"):
            if self._e_ecranul():
                self._video()
            elif self._bilet_camera_bun():
                self._video(maxim_s=VIDEO_TELEFON_MAXIM_S)   # telefonul: cu bilet, cel mult 5 minute
            else:
                self._json(403, {"detail": "Camera: de pe ecranul casei sau din aplicatie, dupa PIN"})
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

    def _video(self, maxim_s: float | None = None) -> None:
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
        pana = time.monotonic() + maxim_s if maxim_s else None
        try:
            while pana is None or time.monotonic() < pana:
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
        if cale.startswith("/urgenta/"):   # formularul placii (are tokenul lui CSRF si parola)
            self._urgenta("POST")
            return
        if cale != "/intern/viziune" and self._alt_site():
            self._json(403, {"detail": "Cerere de pe alta pagina"})
            return
        if cale.startswith("/__retea/"):
            self._retea("POST")
            return
        if cale == "/__lumina":
            if not self._e_ecranul():
                self._json(403, {"detail": "Doar de pe ecranul casei"})
                return
            mod = self._corp().get("mod")
            if mod not in ("redus", "stins", "normal"):
                self._json(400, {"detail": "mod: redus, stins sau normal"})
                return
            self._json(200, {"ok": seteaza_lumina(ceruta=mod)})
            return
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


# ---------------------------------------------------------------- watchdog (systemd)
# deploy/casa-interfata.service: Type=notify, WatchdogSec=30. Un fir cere pagina de start de la
# serverul insusi la 5 s si anunta systemd ("WATCHDOG=1") doar daca a primit raspuns: un server
# blocat (toate firele agatate, portul mort) nu mai anunta si systemd il reporneste.
def notifica_systemd(stare: str) -> None:
    adresa = os.environ.get("NOTIFY_SOCKET")
    if not adresa:
        return   # pornit de mana / fara systemd
    import socket
    if adresa.startswith("@"):
        adresa = "\0" + adresa[1:]
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
            s.connect(adresa)
            s.sendall(stare.encode())
    except OSError as e:
        print(f"sd_notify a esuat: {e}", flush=True)


def paza_server() -> None:
    while True:
        time.sleep(5)
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=4) as r:
                if r.status == 200:
                    notifica_systemd("WATCHDOG=1")
        except Exception as e:   # fara anunt: systemd reporneste serverul dupa WatchdogSec
            print(f"watchdog: serverul nu raspunde ({e.__class__.__name__})", flush=True)


if __name__ == "__main__":
    seteaza_lumina(ceruta="normal")   # Pi-ul oprit pe baterie reporneste cu lumina redusa salvata
    server = http.server.ThreadingHTTPServer((ASCULTA, PORT), functools.partial(Handler, directory=DIRECTOR))
    server.daemon_threads = True
    print(f"Interfata: {DIRECTOR} pe portul {PORT} | iesire din kiosk: {'DA' if IESIRE else 'nu'} | "
          f"viziune: {VIZIUNE} ({'secrete OK' if JWT_SECRET and CHEIE_INTERNA else 'FARA secrete in ' + str(ENV_VIZIUNE)})",
          flush=True)
    threading.Thread(target=paza_server, name="watchdog", daemon=True).start()
    notifica_systemd("READY=1")
    server.serve_forever()
