#!/bin/bash
# Redeschide interfata pe tot ecranul. Merge si din SSH.
export WAYLAND_DISPLAY=${WAYLAND_DISPLAY:-wayland-0} XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
pgrep -f "chromium.*casa-kios[k]" >/dev/null && { echo "Interfata e deja deschisa."; exit 0; }
nohup /home/fourtrace/casa/deploy/kiosk.sh > /home/fourtrace/casa/logs/kiosk.log 2>&1 < /dev/null &
echo "Interfata se deschide pe ecran..."
