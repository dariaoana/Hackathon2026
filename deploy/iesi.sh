#!/bin/bash
# Inchide interfata de pe ecran (kiosk). Serviciile (backend, interfata) raman pornite.
pkill -f "chromium.*casa-kios[k]" && echo "Interfata inchisa." || echo "Interfata nu era deschisa."
