# Simulatoarele: lucrați fără Arduino și fără Raspberry Pi

Două programe, pentru două tipuri de nevoi:

| Program | Pentru cine | Ce imită | Adresă |
|---|---|---|---|
| `ws_simulator` | **Ana** (interfața), **Ștefan** (algoritmul), **Sebi** (soneria) | backend-ul: mesaje live pe WebSocket | `ws://localhost:8001/ws` |
| `arduino_fals` | **Daria** (backend) | placa Arduino: linii JSON+CRC pe „serial” | `socket://localhost:7000` |

## Instalare (o singură dată)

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

- Deschide **http://localhost:8001/**: o pagină de test arată camerele, unde e Ion și mesajele live.
- Din codul vostru vă conectați la `ws://localhost:8001/ws?token=orice`. Simulatorul ignoră token-ul, backend-ul real îl va cere.
- La conectare primiți imediat starea curentă (sistem, persoana, toate camerele), apoi actualizări la fiecare 2 s.
- **Ca să-l folosească un coleg din aceeași rețea Wi-Fi:** `--host 0.0.0.0`, iar colegul se conectează la `ws://<IP-ul tău>:8001/ws`.

### Mesajele (formatul fixat la Pasul 0)

```json
{"tip":"senzori","camera":"baie","date":{"t":25.1,"h":65,"gaz":180,"co":40,"aer":210,"flacara":0,"pir":1,"apa":0,"pat":0,"curent":1}}
{"tip":"persoana","id":1,"nume":"Ion","camera":"living"}
{"tip":"alerta","id":17,"timp":"2026-12-09T16:12:08+02:00","nivel":"urgenta","camera":"baie","mesaj":"Ion nu s-a mai mișcat de 30 s în baie. Posibilă cădere!"}
{"tip":"sistem","curent":0,"baterie":78,"mod":"standby"}
{"tip":"sonerie","stream":"/video/usa","identificat":"Ion"}
```

- `nivel`: `info`, `atentie`, `urgenta` (ca în motorul lui Ștefan).
- `camera` poate fi `null`: o alertă generală, sau Ion care e afară, la ușă.

## Scenarii (`--scenariu`)

| Scenariu | Ce se întâmplă | Ciclu |
|---|---|---|
| `demo` | **Scenariul de demo complet**: sonerie → Ion se plimbă → cade în baie (alertă la ~30 s) → scurgere de gaz → pană de curent → raport la revenire | 130 s |
| `normal` | Ion se plimbă prin toate camerele | 60 s |
| `gaz` | Gazul crește în bucătărie, alarmă, apoi scade | 60 s |
| `cadere` | Ion intră în baie și nu se mai mișcă | 60 s |
| `pana_curent` | Curentul cade 30 s, apoi revine | 60 s |

Alte opțiuni: `--interval 1` (mai des), `--seed 42` (aceleași valori la fiecare rulare), `--port 8002`.

## Arduino-ul fals

```powershell
python -m simulator.arduino_fals --scenariu demo
```

Te conectezi cu pyserial **exact ca la placa reală**:

```python
import serial
port = serial.serial_for_url("socket://localhost:7000", timeout=3)  # pe Pi: "/dev/ttyUSB0" (CH340)
print(port.readline())          # {"seq":1,"camera":"hol",...}*3F
port.write(b"BUZZER:ON\n")      # -> {"seq":7,"tip":"ack","cmd":"BUZZER:ON","ok":1}*..
```

Cartelă RFID (deschide ușa la fiecare sonerie, dacă e înregistrată cu `scripts/adauga_locatar.py --demo`):

```powershell
python -m simulator.arduino_fals --cartela 04A1B2C3
```

Pentru testarea erorilor:

```powershell
python -m simulator.arduino_fals --corupt 0.05 --pierde 0.02   # 5% CRC greșit, 2% mesaje pierdute
```

Contractul complet pentru interfață: [docs/api.md](../../docs/api.md). Pentru algoritm și viziune: [docs/integrare.md](../../docs/integrare.md).

Protocolul complet e descris în [docs/protocol_arduino_pi.md](../../docs/protocol_arduino_pi.md).

> Regulile de alertă din simulator (cădere după 30 s, gaz ≥ 400) sunt doar pentru simulare.
> Cele reale vin din algoritmul lui Ștefan și din pragurile calibrate de Paul.
