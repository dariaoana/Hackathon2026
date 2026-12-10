#!/bin/bash
# O singura data pe Pi, cu sudo:   sudo ~/casa/deploy/instaleaza_watchdog.sh
# Instaleaza tot ce cere drepturi de root:
#   1. serviciile backend + interfata cu watchdog systemd (Type=notify, WatchdogSec=30);
#   2. watchdog-ul hardware al Pi-ului (repornire daca tot sistemul ingheata 15 s);
#   3. regula polkit pentru Wi-Fi (butonul Wi-Fi de pe ecran; vezi 50-casa-retea.rules).
# Paznicul camerei e un serviciu al utilizatorului si nu cere sudo (vezi deploy/README.md).
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"
[ "$(id -u)" -eq 0 ] || { echo "Rulati cu sudo: sudo $0"; exit 1; }

install -m 644 "$D/casa-backend.service"   /etc/systemd/system/casa-backend.service
install -m 644 "$D/casa-interfata.service" /etc/systemd/system/casa-interfata.service
install -d /etc/systemd/system.conf.d
install -m 644 "$D/casa-watchdog.conf"     /etc/systemd/system.conf.d/casa-watchdog.conf
install -m 644 "$D/50-casa-retea.rules"    /etc/polkit-1/rules.d/50-casa-retea.rules

systemctl daemon-reload
systemctl daemon-reexec            # citeste RuntimeWatchdogSec fara repornirea Pi-ului
systemctl restart casa-backend casa-interfata
echo
systemctl show casa-backend casa-interfata -p Id -p WatchdogUSec -p ActiveState
systemctl show -p RuntimeWatchdogUSec
echo "Gata: watchdog pornit."
