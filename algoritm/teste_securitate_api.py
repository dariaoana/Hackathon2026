"""Teste de securitate pentru API-ul Persoanei 2 (pasul 3.11).

Doar biblioteca standard (rulează direct pe Pi sau pe laptop, fără pip install).

  python -m algoritm.teste_securitate_api --url https://localhost:8443 --insecure
  python -m algoritm.teste_securitate_api --url https://localhost:8443 --insecure \
         --cheie-jwt "$(grep JWT_SECRET .env | cut -d= -f2)" --raport docs/rezultate_securitate.md

Cu --cheie-jwt se pot fabrica tokenuri EXPIRATE și de VIZITATOR semnate corect
(testează logica de expirare și RBAC, nu doar semnătura). Numele câmpurilor din
token se ajustează cu --claim-rol / --claim-user după ce le stabiliți cu Persoana 2.

Rezultat: un tabel Markdown (ce s-a testat, ce era așteptat, ce s-a obținut).
NU rulați scriptul pe sisteme care nu vă aparțin.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import ssl
import sys
import time
import urllib.error
import urllib.request
from typing import List, Optional, Tuple


def _b64(d: bytes) -> str:
    return base64.urlsafe_b64encode(d).rstrip(b"=").decode()


def jwt(payload: dict, cheie: Optional[str], alg: str = "HS256") -> str:
    h = _b64(json.dumps({"alg": alg, "typ": "JWT"}, separators=(",", ":")).encode())
    p = _b64(json.dumps(payload, separators=(",", ":")).encode())
    if alg == "none":
        return f"{h}.{p}."
    sig = hmac.new((cheie or "").encode(), f"{h}.{p}".encode(), hashlib.sha256).digest()
    return f"{h}.{p}.{_b64(sig)}"


class Tester:
    def __init__(self, url: str, insecure: bool):
        self.url = url.rstrip("/")
        self.ctx = ssl._create_unverified_context() if insecure else ssl.create_default_context()
        self.rezultate: List[Tuple[str, str, str, bool]] = []

    def cerere(self, metoda: str, cale: str, token: Optional[str] = None,
               corp: Optional[dict] = None, antete: Optional[dict] = None):
        h = {"Accept": "application/json"}
        if token:
            h["Authorization"] = f"Bearer {token}"
        if antete:
            h.update(antete)
        data = None
        if corp is not None:
            data = json.dumps(corp).encode()
            h["Content-Type"] = "application/json"
        req = urllib.request.Request(self.url + cale, data=data, method=metoda, headers=h)
        try:
            with urllib.request.urlopen(req, context=self.ctx, timeout=5) as r:
                return r.status, dict(r.headers), r.read(4096).decode(errors="replace")
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers), e.read(4096).decode(errors="replace")
        except Exception as e:
            return 0, {}, f"{type(e).__name__}: {e}"

    def noteaza(self, test: str, asteptat: str, obtinut: str, ok: bool):
        self.rezultate.append((test, asteptat, obtinut, ok))
        print(f"[{'OK ' if ok else 'EȘEC'}] {test}: {obtinut}")


def ruleaza(a) -> Tester:
    t = Tester(a.url, a.insecure)
    acum = int(time.time())
    protejate = [("GET", "/locatari"), ("GET", "/jurnal-acces"),
                 ("POST", "/comenzi/usa"), ("POST", "/comenzi/releu")]

    # 0. serverul răspunde
    st, h, corp = t.cerere("GET", "/camere")
    t.noteaza("GET /camere (public)", "200", str(st), st == 200)
    if st == 0:
        print("Serverul nu răspunde – verificați --url / --insecure.")
        return t

    # 1. header-e de securitate (10.7)
    hl = {k.lower(): v for k, v in h.items()}
    for antet in ("content-security-policy", "x-frame-options", "strict-transport-security"):
        t.noteaza(f"Header {antet}", "prezent", hl.get(antet, "LIPSĂ"), antet in hl)

    # 2. fără token / token invalid / alg=none / cheie greșită
    falsuri = {
        "fără token": None,
        "token gunoi": "abc.def.ghi",
        "token alg=none": jwt({a.claim_user: "admin", a.claim_rol: "admin", "exp": acum + 600},
                              None, "none"),
        "token semnat cu altă cheie": jwt({a.claim_user: "admin", a.claim_rol: "admin",
                                           "exp": acum + 600}, "cheie-ghicita-de-atacator"),
    }
    for nume, tok in falsuri.items():
        for metoda, cale in protejate:
            st, _, _ = t.cerere(metoda, cale, tok, {} if metoda == "POST" else None)
            t.noteaza(f"{metoda} {cale} cu {nume}", "401/403", str(st), st in (401, 403))

    # 3. token expirat + rol de vizitator (necesită cheia reală)
    if a.cheie_jwt:
        expirat = jwt({a.claim_user: "admin", a.claim_rol: "admin", "exp": acum - 60}, a.cheie_jwt)
        for metoda, cale in protejate:
            st, _, _ = t.cerere(metoda, cale, expirat, {} if metoda == "POST" else None)
            t.noteaza(f"{metoda} {cale} cu token EXPIRAT", "401", str(st), st in (401, 403))
        viz = jwt({a.claim_user: "vizitator", a.claim_rol: "vizitator", "exp": acum + 600},
                  a.cheie_jwt)
        for metoda, cale, corp in [("GET", "/jurnal-acces", None), ("POST", "/comenzi/usa", {}),
                                   ("POST", "/locatari", {"nume": "x"}),
                                   ("DELETE", "/locatari/1", None)]:
            st, _, _ = t.cerere(metoda, cale, viz, corp)
            t.noteaza(f"{metoda} {cale} ca VIZITATOR", "403", str(st), st == 403)
        st, _, corp = t.cerere("GET", "/locatari", viz)
        scurgere = any(k in corp for k in ("date_medicale", "contact_urgenta", "embedding"))
        t.noteaza("GET /locatari ca VIZITATOR nu arată date medicale", "403 sau fără câmpuri "
                  "medicale", f"{st}{' + DATE MEDICALE' if scurgere else ''}",
                  st == 403 or (st == 200 and not scurgere))
    else:
        t.noteaza("Token expirat / rol vizitator", "-", "SĂRIT (lipsește --cheie-jwt)", True)

    # 4. SQL injection / intrări invalide (nu trebuie 500 sau detalii interne)
    for cale in ["/camere/'%20OR%201=1--/istoric", "/camere/baie%3BDROP%20TABLE%20citiri/istoric",
                 "/alerte/1%20OR%201=1/confirma"]:
        metoda = "POST" if cale.endswith("confirma") else "GET"
        st, _, corp = t.cerere(metoda, cale, None, {} if metoda == "POST" else None)
        scurge = "Traceback" in corp or "sqlite" in corp.lower()
        t.noteaza(f"Injecție {metoda} {cale}", "4xx, fără detalii interne",
                  f"{st}{' + DETALII INTERNE' if scurge else ''}",
                  400 <= st < 500 and not scurge)

    # 5. CORS restricționat (10.7)
    st, h, _ = t.cerere("GET", "/camere", antete={"Origin": "https://atacator.example"})
    acao = {k.lower(): v for k, v in h.items()}.get("access-control-allow-origin", "")
    t.noteaza("CORS pentru origine străină", "fără Access-Control-Allow-Origin",
              acao or "absent", acao not in ("*", "https://atacator.example"))

    # 6. WebSocket fără token (handshake manual)
    st, _, _ = t.cerere("GET", "/ws", antete={"Connection": "Upgrade", "Upgrade": "websocket",
                                              "Sec-WebSocket-Version": "13",
                                              "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ=="})
    t.noteaza("WS /ws fără token", "refuzat (nu 101)", str(st), st != 101)

    # 7. forță brută PIN (2.9, 2.15) – ULTIMUL, pentru că blochează sursa
    coduri = []
    for i in range(a.incercari_pin):
        st, _, _ = t.cerere("POST", "/auth/pin", corp={a.camp_pin: f"{i:06d}"[-6:]})
        coduri.append(st)
    blocat = any(c in (423, 429) for c in coduri)
    t.noteaza(f"{a.incercari_pin} PIN-uri greșite la rând", "blocare (429/423) după 5",
              ",".join(map(str, coduri)), blocat)
    return t


def raport(t: Tester) -> str:
    linii = [f"# Rezultatele testelor de securitate\n",
             f"Țintă: `{t.url}` – {time.strftime('%Y-%m-%d %H:%M')}\n",
             "| # | Test | Așteptat | Obținut | Rezultat |", "|---|---|---|---|---|"]
    for i, (test, exp, obt, ok) in enumerate(t.rezultate, 1):
        linii.append(f"| {i} | {test} | {exp} | {obt} | {'✅' if ok else '❌'} |")
    n_ok = sum(r[3] for r in t.rezultate)
    linii.append(f"\n**{n_ok}/{len(t.rezultate)} teste trecute.**")
    return "\n".join(linii) + "\n"


def main(argv=None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="https://localhost:8443")
    ap.add_argument("--insecure", action="store_true", help="acceptă certificatul mkcert")
    ap.add_argument("--cheie-jwt", default=None)
    ap.add_argument("--claim-rol", default="rol")
    ap.add_argument("--claim-user", default="sub")
    ap.add_argument("--camp-pin", default="pin")
    ap.add_argument("--incercari-pin", type=int, default=7)
    ap.add_argument("--raport", default=None, help="salvează tabelul Markdown")
    a = ap.parse_args(argv)
    t = ruleaza(a)
    text = raport(t)
    if a.raport:
        with open(a.raport, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"\nRaport salvat în {a.raport}")
    return 0 if all(r[3] for r in t.rezultate) else 1


if __name__ == "__main__":
    sys.exit(main())
