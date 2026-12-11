#!/bin/bash
# Pregateste stick-ul DOME: cheia de citire a datelor + copia bazei de date.
# STERGE TOT ce e pe stick. O singura data, cu stick-ul in Pi:
#     sudo bash ~/casa/deploy/pregateste_stick_dome.sh
# Dupa asta stick-ul se monteaza singur in /media/fourtrace/DOME la fiecare introducere
# (si se demonteaza cand e scos), fara desktop si fara sudo.
set -euo pipefail

DEV=/dev/sda
TINTA=/media/fourtrace/DOME
UTILIZATOR=fourtrace

[ "$(id -u)" = 0 ] || { echo "Ruleaza cu sudo: sudo bash $0"; exit 1; }
[ -b "$DEV" ] || { echo "Nu gasesc stick-ul ($DEV). E introdus?"; exit 1; }
[ "$(lsblk -dno TRAN "$DEV" | tr -d ' ')" = usb ] || { echo "$DEV nu e un stick USB. Opresc."; exit 1; }
[ "$(lsblk -dno RM "$DEV" | tr -d ' ')" = 1 ] || { echo "$DEV nu e detasabil. Opresc."; exit 1; }
findmnt -no SOURCE / | grep -q mmcblk0 || { echo "Sistemul nu porneste de pe card. Opresc."; exit 1; }

echo "Stick: $(lsblk -dno SIZE,MODEL "$DEV")"
read -r -p "Sterg TOT de pe stick si il fac DOME? Scrie DA: " raspuns
[ "$raspuns" = DA ] || { echo "Anulat."; exit 1; }

for p in $(lsblk -lnpo NAME "$DEV" | tail -n +2); do umount "$p" 2>/dev/null || true; done
wipefs -aq "$DEV"
echo ',,83' | sfdisk -q "$DEV"
udevadm settle
mkfs.ext4 -q -F -L DOME "${DEV}1"

# montare automata la introducere (systemd o demonteaza singur cand stick-ul e scos).
# 99-: dupa 60-persistent-storage.rules, care citeste eticheta (ID_FS_LABEL); un numar mai mic n-o vede.
rm -f /etc/udev/rules.d/60-dome-stick.rules
cat > /etc/udev/rules.d/99-dome-stick.rules <<EOF
ACTION=="add", SUBSYSTEM=="block", ENV{ID_FS_LABEL}=="DOME", ENV{ID_FS_TYPE}=="ext4", RUN{program}+="/usr/bin/systemd-mount --no-block --collect -o noatime,nosuid,nodev \$env{DEVNAME} $TINTA"
EOF
udevadm control --reload

mkdir -p "$(dirname "$TINTA")"
systemd-mount --collect -o noatime,nosuid,nodev "${DEV}1" "$TINTA"
chown "$UTILIZATOR:$UTILIZATOR" "$TINTA"
chmod 700 "$TINTA"
echo "Gata: stick-ul DOME e montat in $TINTA"
