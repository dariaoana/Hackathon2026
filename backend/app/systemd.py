"""Watchdog-ul systemd (sd_notify), fara pachete in plus.

Pe Pi, serviciul ruleaza cu Type=notify si WatchdogSec=30 (deploy/backend.service):
backend-ul anunta „READY=1” la pornire si „WATCHDOG=1” la fiecare secunda, din bucla
asyncio. Daca bucla se blocheaza, systemd reporneste backend-ul.

Pe Windows sau fara systemd (NOTIFY_SOCKET lipseste) functiile nu fac nimic.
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
        log.warning("sd_notify a esuat: %s", e)
        return False
