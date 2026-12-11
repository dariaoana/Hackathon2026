"""Cheile casei pentru teste: generate la fiecare rulare, niciodata cele reale."""
from app.seif import Seif, genereaza_pereche, genereaza_secret_pi

PRIVATA, PUBLICA = genereaza_pereche()
SECRET_PI = genereaza_secret_pi()


def seif(deblocat: bool = True) -> Seif:
    """Seiful casei de test; deblocat = ca si cum stick-ul ar fi introdus."""
    s = Seif(PUBLICA)
    if deblocat:
        s.deblocheaza(PRIVATA)
    return s
