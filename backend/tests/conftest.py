"""Configurarea testelor: rulează pe orice calculator, fără backend/.env.

Variabilele de aici sunt setate înainte de importul aplicației și au prioritate
față de .env (load_dotenv nu suprascrie variabilele existente), deci testele
nu folosesc niciodată cheile reale.
"""
import os

from cryptography.fernet import Fernet

os.environ["FERNET_KEY"] = Fernet.generate_key().decode()
os.environ["JWT_SECRET"] = "secret-doar-pentru-teste"
os.environ["SERIAL_URL"] = "socket://127.0.0.1:1"  # nimic nu ascultă acolo
os.environ["DB_PATH"] = ":memory:"  # testele nu ating baza de date reală
os.environ["CHEIE_INTERNA"] = "intern-test"
