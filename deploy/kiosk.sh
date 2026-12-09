#!/bin/bash
# Deschide interfata pe ecranul Pi-ului, pe tot ecranul (fara F11).
# Adresa: cu ?simulator cat timp interfata nu e legata de backend (plan, punctul 5.1).
URL="http://localhost:3000/?simulator&kiosk"   # kiosk = scroll cu degetul, fara bare de scroll
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3000/ && break; sleep 1; done
exec chromium --kiosk --ozone-platform=wayland --touch-events=enabled --noerrdialogs --disable-infobars \
  --disable-session-crashed-bubble --no-first-run --password-store=basic \
  --check-for-update-interval=31536000 --user-data-dir="$HOME/.config/casa-kiosk" "$URL"
