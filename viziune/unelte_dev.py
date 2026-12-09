"""Unelte pentru dezvoltare, cât backend-ul (Persoana 2) încă nu e gata.

  python unelte_dev.py token [admin|locatar|vizitator]   token JWT de 15 min
  python unelte_dev.py inroleaza <id> <nume>             înrolează fața din fața camerei
  python unelte_dev.py sterge <id>                       dreptul de a fi uitat
  python unelte_dev.py verifica                          „deblocare cu fața”
  python unelte_dev.py alerta <camera>                   salvează clipul de 10 s
  python unelte_dev.py mod <intrare|supraveghere>
  python unelte_dev.py secrete                           generează JWT_SECRET și CHEIE_INTERNA

Serviciul (python serviciu.py) trebuie să ruleze în alt terminal.
"""
import json
import secrets
import sys
import time

import config

URL = f"http://{config.HOST}:{config.PORT}"


def _cerere(metoda: str, cale: str, corp=None):
    import requests

    r = requests.request(metoda, URL + cale, json=corp, timeout=40,
                         headers={"X-Cheie-Interna": config.CHEIE_INTERNA})
    print(r.status_code, json.dumps(r.json(), ensure_ascii=False, indent=2) if r.content else "")


def main(a: list) -> None:
    if not a:
        print(__doc__)
        return
    c = a[0]
    if c == "secrete":
        print(f"JWT_SECRET={secrets.token_hex(32)}\nCHEIE_INTERNA={secrets.token_hex(32)}")
    elif c == "token":
        from jose import jwt

        if not config.JWT_SECRET:
            print("Lipsește JWT_SECRET în .env (python unelte_dev.py secrete)")
            return
        rol = a[1] if len(a) > 1 else "locatar"
        t = jwt.encode({"sub": "test", "rol": rol, "exp": int(time.time()) + 900}, config.JWT_SECRET, algorithm="HS256")
        print(t)
        print(f"\nVideo live: {URL}/video/usa?token={t}")
    elif c == "inroleaza" and len(a) == 3:
        print("Stai în fața camerei și întoarce ușor capul (aprox. 5 secunde)...")
        _cerere("POST", "/intern/inrolare", {"id": int(a[1]), "nume": a[2], "consimtamant": True})
    elif c == "sterge" and len(a) == 2:
        _cerere("DELETE", f"/intern/fete/{int(a[1])}")
    elif c == "verifica":
        print("Privește camera și întoarce ușor capul...")
        _cerere("POST", "/intern/verifica")
    elif c == "alerta" and len(a) == 2:
        _cerere("POST", "/intern/alerta", {"camera": a[1], "motiv": "test"})
    elif c == "mod" and len(a) == 2:
        _cerere("POST", "/intern/mod", {"mod": a[1]})
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
