#!/bin/bash
# Deschide interfata pe ecranul Pi-ului, pe tot ecranul (fara F11).
# Adresa: cu ?simulator cat timp interfata nu e legata de backend (plan, punctul 5.1).
URL="http://localhost:3000/?kiosk&pornire"   # kiosk = scroll cu degetul, fara bare de scroll
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3000/ && break; sleep 1; done
# Vocea (narator, „Spune”, raspunsurile la comenzi): speechSynthesis prin speech-dispatcher + espeak-ng
# (sudo apt install speech-dispatcher espeak-ng), cu --enable-speech-dispatcher mai jos. Sunetul trece prin
# PipeWire, ca radioul: boxa Bluetooth conectata sau iesirea aleasa.
# fara bara Google Translate (acoperea butoanele SOS / Deblocheaza): preferinta din profilul kiosk
python3 - <<'PY'
import json, os
p = os.path.expanduser("~/.config/casa-kiosk/Default/Preferences")
try:
    d = json.load(open(p))
except Exception:
    d = {}
    os.makedirs(os.path.dirname(p), exist_ok=True)
d.setdefault("translate", {})["enabled"] = False
json.dump(d, open(p, "w"))
PY
exec chromium --kiosk --autoplay-policy=no-user-gesture-required --ozone-platform=wayland --touch-events=enabled --hide-scrollbars --disable-features=Translate,TranslateUI --lang=ro --noerrdialogs --disable-infobars \
  --disable-session-crashed-bubble --no-first-run --password-store=basic \
  --enable-speech-dispatcher \
  --check-for-update-interval=31536000 --user-data-dir="$HOME/.config/casa-kiosk" "$URL"
