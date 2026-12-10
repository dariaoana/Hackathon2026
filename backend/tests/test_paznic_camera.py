"""Paznicul camerei (deploy/paznic_camera.py): cand reporneste viziunea si cand se opreste din
repornit. Camera si systemctl sunt inlocuite (testele merg pe orice PC)."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "deploy"))
import paznic_camera  # noqa: E402


@pytest.fixture
def paznic(monkeypatch, tmp_path):
    """Camera falsa (lista de raspunsuri), ceas fals si systemctl fals."""
    stare = {"camera": [], "timp": 1_000_000.0, "reporniri": 0}
    monkeypatch.setattr(paznic_camera, "FISIER", tmp_path / "stare.json")
    monkeypatch.setattr(paznic_camera, "camera_merge", lambda: (stare["camera"].pop(0), "test"))
    monkeypatch.setattr(paznic_camera.time, "time", lambda: stare["timp"])

    class Rezultat:
        returncode, stderr = 0, ""

    def systemctl(args, **_):
        assert args == ["systemctl", "--user", "restart", "casa-viziune"]
        stare["reporniri"] += 1
        return Rezultat()

    monkeypatch.setattr(paznic_camera.subprocess, "run", systemctl)

    def ruleaza(merge: bool, dupa_s: float = 30):
        stare["timp"] += dupa_s
        stare["camera"].append(merge)
        paznic_camera.main()
        return stare["reporniri"]

    return ruleaza


def test_camera_buna_nu_reporneste(paznic):
    assert [paznic(True) for _ in range(5)] == [0, 0, 0, 0, 0]


def test_reporneste_dupa_doua_esecuri_la_rand(paznic):
    assert paznic(False) == 0            # o singura data poate fi o clipa
    assert paznic(True) == 0             # si-a revenit: numaratoarea se reia
    assert paznic(False) == 0
    assert paznic(False) == 1            # a doua oara la rand: repornire


def test_asteapta_pornirea_dupa_repornire(paznic):
    paznic(False); paznic(False)
    assert paznic(False, dupa_s=30) == 1     # viziunea porneste: nu o judecam inca
    assert paznic(False, dupa_s=30) == 1
    paznic(False, dupa_s=60)                 # dupa pauza, iar 2 esecuri -> repornire
    assert paznic(False) == 2


def test_cel_mult_patru_reporniri_pe_ora(paznic):
    for _ in range(12):
        paznic(False, dupa_s=100)
    assert paznic(False, dupa_s=100) == paznic_camera.MAX_PE_ORA   # cablul scos: nu insista
    for _ in range(40):                                              # dupa o ora poate incerca iar
        paznic(False, dupa_s=100)
    assert paznic(False, dupa_s=100) > paznic_camera.MAX_PE_ORA
