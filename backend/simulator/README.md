# Simulatoarele: lucrati fara Arduino si fara Raspberry Pi

Doua programe, pentru doua tipuri de nevoi:

| Program | Pentru cine | Ce imita | Adresa |
|---|---|---|---|
| `ws_simulator` | **Ana** (interfata), **Stefan** (algoritmul), **Sebi** (soneria) | backend-ul: mesaje live pe WebSocket | `ws://localhost:8001/ws` |
| `arduino_fals` | **Daria** (backend) | placa Arduino: linii JSON+CRC pe „serial” | `socket://localhost:7000` |

## Instalare (o singura data)

```powershell
cd backend
py -3.13 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## Simulatorul WebSocket

```powershell
cd backend
.venv\Scripts\activate
python -m simulator.ws_simulator --scenariu demo
```

- Deschide **http://localhost:8001/**: o pagina de test arata camerele, unde e Ion si mesajele live.
- Din codul vostru va conectati la `ws://localhost:8001/ws?token=orice`. Simulatorul ignora token-ul, backend-ul real il va cere.
- La conectare primiti imediat starea curenta (sistem, persoana, toate camerele), apoi actualizari la fiecare 2 s.
- **Ca sa-l foloseasca un coleg din aceeasi retea Wi-Fi:** `--host 0.0.0.0`, iar colegul se conecteaza la `ws://<IP-ul tau>:8001/ws`.

### Mesajele (formatul fixat la Pasul 0)

```json
{"tip":"senzori","camera":"baie","date":{"t":25.1,"h":65,"gaz":180,"co":40,"aer":210,"flacara":0,"pir":1,"apa":0,"pat":0,"curent":1}}
{"tip":"persoana","id":1,"nume":"Ion","camera":"living"}
{"tip":"alerta","id":17,"timp":"2026-12-09T16:12:08+02:00","nivel":"urgenta","camera":"baie","mesaj":"Ion nu s-a mai miscat de 30 s in baie. Posibila cadere!"}
{"tip":"sistem","curent":0,"baterie":78,"mod":"standby"}
{"tip":"sonerie","stream":"/video/usa","identificat":"Ion"}
```

- `nivel`: `info`, `atentie`, `urgenta` (ca in motorul lui Stefan).
- `camera` poate fi `null`: o alerta generala, sau Ion care e afara, la usa.

## Scenarii (`--scenariu`)

| Scenariu | Ce se intampla | Ciclu |
|---|---|---|
| `demo` | **Scenariul de demo complet**: sonerie → Ion se plimba → cade in baie (alerta la ~30 s) → scurgere de gaz → pana de curent → raport la revenire | 130 s |
| `normal` | Ion se plimba prin toate camerele | 60 s |
| `gaz` | Gazul creste in bucatarie, alarma, apoi scade | 60 s |
| `cadere` | Ion intra in baie si nu se mai misca | 60 s |
| `pana_curent` | Curentul cade 30 s, apoi revine | 60 s |

Alte optiuni: `--interval 1` (mai des), `--seed 42` (aceleasi valori la fiecare rulare), `--port 8002`.

## Arduino-ul fals

```powershell
python -m simulator.arduino_fals --scenariu demo
```

Te conectezi cu pyserial **exact ca la placa reala**:

```python
import serial
port = serial.serial_for_url("socket://localhost:7000", timeout=3)  # pe Pi: "/dev/ttyUSB0" (CH340)
print(port.readline())          # {"seq":1,"camera":"hol",...}*3F
port.write(b"BUZZER:ON\n")      # -> {"seq":7,"tip":"ack","cmd":"BUZZER:ON","ok":1}*..
```

Cartela RFID (deschide usa la fiecare sonerie, daca e inregistrata cu `scripts/adauga_locatar.py --demo`):

```powershell
python -m simulator.arduino_fals --cartela 04A1B2C3
```

Pentru testarea erorilor:

```powershell
python -m simulator.arduino_fals --corupt 0.05 --pierde 0.02   # 5% CRC gresit, 2% mesaje pierdute
```

Contractul complet pentru interfata: [docs/api.md](../../docs/api.md). Pentru algoritm si viziune: [docs/integrare.md](../../docs/integrare.md).

Protocolul complet e descris in [docs/protocol_arduino_pi.md](../../docs/protocol_arduino_pi.md).

> Regulile de alerta din simulator (cadere dupa 30 s, gaz ≥ 400) sunt doar pentru simulare.
> Cele reale vin din algoritmul lui Stefan si din pragurile calibrate de Paul.
