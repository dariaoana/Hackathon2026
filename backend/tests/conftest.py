"""Configurarea testelor: ruleaza pe orice calculator, fara backend/.env.

Variabilele de aici sunt setate inainte de importul aplicatiei si au prioritate
fata de .env (load_dotenv nu suprascrie variabilele existente), deci testele
nu folosesc niciodata cheile reale.
"""
import os

from tests.chei import PUBLICA, SECRET_PI

os.environ["CHEIE_PUBLICA"] = PUBLICA
os.environ["SECRET_PI"] = SECRET_PI
os.environ["STICK_CAUTA"] = "/nu-exista/casa-sigura.cheie"  # stick-ul il simuleaza fiecare test
os.environ["FERNET_KEY"] = ""
os.environ["JWT_SECRET"] = "secret-doar-pentru-teste"
os.environ["SERIAL_URL"] = "socket://127.0.0.1:1"  # nimic nu asculta acolo
os.environ["DB_PATH"] = ":memory:"  # testele nu ating baza de date reala
os.environ["CHEIE_INTERNA"] = "intern-test"
