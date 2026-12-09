"""Watchdog-ul systemd (sd_notify), fără pachete în plus.

Pe Pi, serviciul rulează cu Type=notify și WatchdogSec=30 (deploy/backend.service):
backend-ul anunță „READY=1” la pornire și „WATCHDOG=1” la fiecare secundă, din bucla
asyncio. Dacă bucla se blochează, systemd repornește backend-ul.

Pe Windows sau fără systemd (NOTIFY_SOCKET lipsește) funcțiile nu fac nimic.
"""
from __future__ import annotations

import logging
import os
import socket

log = logging.getLogger("systemd")


def notifica(stare: str) -> bool:
    adresa = os.environ.get("NOTIFY_SOCKET")
    if not adresa or not hasattr(socket, "AF_UNIX"):
        return False
    if adresa.startswith("@"):  # socket abstract
        adresa = "\0" + adresa[1:]
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
            s.connect(adresa)
            s.sendall(stare.encode())
        return True
    except OSError as e:
        log.warning("sd_notify a eșuat: %s", e)
        return False
