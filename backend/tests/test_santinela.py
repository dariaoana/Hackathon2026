"""Santinela: detectarea tentativelor de atac (app/santinela.py) și pagina /admin/paza."""
from app.santinela import Santinela, _adresa, clasifica
from tests.test_api import LOCAL, PROXY, Mediu


def tipuri(s: Santinela) -> set[str]:
    return {e.tip for e in s.evenimente}


def test_clasificarea_adreselor():
    assert clasifica("127.0.0.1") == "local"
    assert clasifica("::1") == "local"
    assert clasifica("100.101.7.40") == "tailscale"
    assert clasifica("192.168.1.20") == "lan"
    assert clasifica("10.178.139.5") == "lan"
    assert clasifica("::ffff:192.168.1.20") == "lan"
    assert clasifica("8.8.8.8") == "public"
    assert clasifica("nu-e-ip") == "necunoscut"


def test_scanari_traversari_si_injectii():
    s = Santinela(sistem=False)
    s.cerere("192.168.1.9", "GET", "/.env", "", 404)
    s.cerere("192.168.1.9", "GET", "/static/../../etc/passwd", "", 404)
    s.cerere("192.168.1.9", "GET", "/locatari", "id=1%27%20OR%201%3D1", 401)
    assert {"scanare_cai", "traversare", "injectie"} <= tipuri(s)


def test_cererile_normale_nu_sunt_semnalate():
    s = Santinela(sistem=False)
    for cale in ("/api/stare", "/camere/sufragerie", "/", "/_next/static/chunks/app.js", "/posturi/rockfm.png"):
        s.cerere("127.0.0.1", "GET", cale, "token=abc", 200, ecran=True)
    s.cerere("100.64.0.7", "GET", "/stare", "", 200)
    assert not s.evenimente


def test_forta_bruta_furt_si_distrugere():
    s = Santinela(sistem=False)
    for _ in range(5):
        s.cerere("192.168.1.77", "POST", "/auth/pin", "", 401)
    assert "forta_bruta" in tipuri(s)
    s.cerere("100.64.0.9", "GET", "/persoane", "", 403)
    s.cerere("100.64.0.9", "DELETE", "/locatari/2", "", 403)
    s.cerere("100.64.0.9", "POST", "/admin/cheie/noua", "", 403)
    assert {"furt_date", "distrugere", "admin_din_afara"} <= tipuri(s)


def test_acelasi_atac_se_numara_nu_se_repeta():
    s = Santinela(sistem=False)
    for cale in ("/.env", "/wp-admin", "/.git/config"):
        s.cerere("203.0.113.5", "GET", cale, "", 404)
    scanari = [e for e in s.evenimente if e.tip == "scanare_cai"]
    assert len(scanari) == 1 and scanari[0].numar == 3
    r = s.raport()
    assert r["nivel"] == "atentie"
    assert r["adrese"][0]["ip"] == "203.0.113.5" and r["adrese"][0]["clasa"] == "public"


def test_adresele_din_proc_net():
    assert _adresa("0100007F:1F40", "tcp") == ("127.0.0.1", 8000)
    assert _adresa("0000000000000000FFFF00000100007F:0016", "tcp6") == ("127.0.0.1", 22)


def test_conexiuni_tcp_noi_publice_si_scanare_porturi(tmp_path):
    antet = "  sl  local_address rem_address   st\n"
    rand = lambda loc, dep, st: f"   0: {loc} {dep} {st} 0 0 0\n"
    def hexip(ip):
        return "".join(f"{int(o):02X}" for o in reversed(ip.split(".")))
    linii = [rand("00000000:0016", "00000000:0000", "0A")]           # ssh ascultă pe 22
    linii.append(rand(f"{hexip('192.168.1.5')}:0016", f"{hexip('192.168.1.40')}:C350", "01"))
    linii.append(rand(f"{hexip('192.168.1.5')}:0016", f"{hexip('8.8.4.4')}:C351", "01"))
    for p in range(6):                                                 # SYN_RECV pe 6 porturi
        port = 0x16 if p == 0 else 0x1F40 + p
        linii.append(rand(f"00000000:{port:04X}", "00000000:0000", "0A"))
        linii.append(rand(f"{hexip('192.168.1.5')}:{port:04X}", f"{hexip('192.168.1.66')}:{0xC000 + p:04X}", "03"))
    linii.append(rand(f"{hexip('192.168.1.5')}:D000", f"{hexip('1.1.1.1')}:01BB", "01"))  # ieșire: ignorată
    (tmp_path / "tcp").write_text(antet + "".join(linii))
    s = Santinela(sistem=False, proc_net=tmp_path)
    s.verifica_tcp()
    t = tipuri(s)
    assert {"conexiune_noua", "conexiune_publica", "scanare_porturi"} <= t
    assert all(e.ip != "1.1.1.1" for e in s.evenimente)
    n = len(s.evenimente)
    s.verifica_tcp()                    # aceleași conexiuni: conexiune_noua nu se repetă
    assert len(s.evenimente) == n and all(e.numar == 1 for e in s.evenimente if e.tip == "conexiune_noua")


def test_ssh_si_firewall_din_jurnal():
    s = Santinela(sistem=False)
    s.analizeaza_ssh("Failed password for invalid user admin from 45.9.20.1 port 5022 ssh2\n"
                     "Invalid user oracle from 45.9.20.2 port 4022\n"
                     "Accepted publickey for fourtrace from 100.64.0.7 port 1 ssh2\n")
    s.analizeaza_firewall("[UFW BLOCK] IN=wlan0 OUT= SRC=45.9.20.3 DST=192.168.1.5 PROTO=TCP SPT=1 DPT=23\n")
    ips = {(e.tip, e.ip) for e in s.evenimente}
    assert ips == {("ssh_esuat", "45.9.20.1"), ("ssh_esuat", "45.9.20.2"), ("firewall", "45.9.20.3")}


def test_pagina_paza_doar_admin_pe_ecran_si_vede_atacul():
    m = Mediu(deblocat=True)
    with m.client(LOCAL) as c:
        maria = m.antet(c, "222222")
        ion = m.antet(c, "111111")
        assert c.get("/api/admin/paza", headers=ion).status_code == 403
        assert c.get("/api/admin/paza", headers={**maria, **PROXY}).status_code == 403
        c.get("/.env", headers=PROXY)                         # un telefon din tailnet scanează
        r = c.get("/api/admin/paza", headers=maria).json()
        ev = {(e["tip"], e["ip"]) for e in r["evenimente"]}
        assert ("scanare_cai", "100.64.0.7") in ev            # adresa reală, nu 127.0.0.1 al proxy-ului
        assert ("admin_din_afara", "100.64.0.7") in ev        # cererea de mai sus, prin proxy
        assert c.post("/api/admin/paza/demo", headers=maria).status_code == 200
        r = c.get("/api/admin/paza", headers=maria).json()
        assert r["nivel"] == "atac" and r["rezumat"]["pe_scop"]["distrugere"] >= 1
        assert c.post("/api/admin/paza/sterge", headers=maria).status_code == 200
        assert c.get("/api/admin/paza", headers=maria).json()["evenimente"] == []
