"""Serveste interfata (folderul interfata/out) pe portul 3000, pe Raspberry Pi.

    python3 server_interfata.py /home/fourtrace/casa/interfata/out

TEMPORAR, pentru teste: POST /__iesi inchide interfata de pe ecran (Chromium in kiosk)
si ramane desktop-ul Raspberry Pi OS. O apeleaza logo-ul din stanga sus al interfetei.
Se accepta DOAR de pe Pi insusi (127.0.0.1): un telefon din retea nu poate inchide ecranul.
Dezactivare: IESIRE_KIOSK=0 in serviciu (sau LOGO_IESE_IN_OS = false in interfata).
"""
import functools
import http.server
import os
import subprocess
import sys

DIRECTOR = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/casa/interfata/out")
PORT = int(os.environ.get("PORT_INTERFATA", "3000"))
IESIRE = os.environ.get("IESIRE_KIOSK", "1") == "1"
LOCAL = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/__iesi" or not IESIRE:
            self.send_error(404)
            return
        if self.client_address[0] not in LOCAL:
            self.send_error(403, "Doar de pe ecranul Pi-ului")
            return
        self.send_response(204)
        self.end_headers()
        # raspundem intai, apoi inchidem fereastra kiosk (serviciile raman pornite)
        subprocess.Popen(["sh", "-c", "sleep 0.3; pkill -f 'chromium.*casa-kios[k]'"])


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), functools.partial(Handler, directory=DIRECTOR))
    print(f"Interfata: {DIRECTOR} pe portul {PORT} (iesire din kiosk: {'DA' if IESIRE else 'nu'})", flush=True)
    server.serve_forever()
