// Comenzi vocale pe microfonul TELEFONULUI: sunetul (PCM 16 kHz, 16 biti, mono) merge pe WebSocket-ul /voce
// al Pi-ului, unde ruleaza Vosk (offline). Raspunsul („Am aprins luminile.”) se rosteste pe telefon.
// Nimic nu se salveaza; sunetul trece doar prin reteaua privata telefon -> Pi (Tailscale).
import { useCallback, useEffect, useRef, useState } from 'react';
import { spune } from './voce';

export type StareVoce = 'oprit' | 'conectez' | 'ascult';
interface Resurse { ws?: WebSocket; ctx?: AudioContext; flux?: MediaStream; proc?: ScriptProcessorNode }

const RATA = 16000;

function adresaVoce(token: string): string {
  const { protocol, host } = window.location;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/voce?token=${encodeURIComponent(token)}`;
}

/** 4096 esantioane float la rata placii de sunet -> int16 la 16 kHz (media pe fiecare grup). */
export function laPcm16(intrare: Float32Array, rataIntrare: number): Int16Array {
  const raport = rataIntrare / RATA;
  const n = Math.floor(intrare.length / raport);
  const iesire = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const de = Math.floor(i * raport), pana = Math.min(intrare.length, Math.floor((i + 1) * raport));
    let suma = 0;
    for (let k = de; k < pana; k++) suma += intrare[k];
    const v = Math.max(-1, Math.min(1, suma / Math.max(1, pana - de)));
    iesire[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return iesire;
}

export function disponibilPeTelefon(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
}

export function useVoceTelefon(token: string | undefined) {
  const [stare, setStare] = useState<StareVoce>('oprit');
  const [mesaj, setMesaj] = useState<string | null>(null);
  const resurse = useRef<Resurse | null>(null);

  const opreste = useCallback(() => {
    const r = resurse.current;
    resurse.current = null;
    if (r) {
      r.proc?.disconnect();
      r.flux?.getTracks().forEach((t) => t.stop());
      void r.ctx?.close().catch(() => {});
      if (r.ws && r.ws.readyState <= 1) r.ws.close();
    }
    setStare('oprit');
  }, []);

  const porneste = useCallback(async () => {
    if (!token || resurse.current) return;
    setMesaj(null);
    setStare('conectez');
    const r: Resurse = {};
    resurse.current = r;
    try {
      r.flux = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const ws = r.ws = new WebSocket(adresaVoce(token));
      ws.binaryType = 'arraybuffer';
      ws.onmessage = (e) => {
        try {
          const d = JSON.parse(String(e.data));
          if (d.eroare) {
            setMesaj(d.eroare === 'indisponibil' ? 'Comenzile vocale nu sunt pornite pe Pi (lipseste modelul).' : 'Comenzile vocale sunt deja pornite pe alt dispozitiv.');
            opreste();
          } else if (d.gata) {
            const ctx = r.ctx = new AudioContext();
            const sursa = ctx.createMediaStreamSource(r.flux!);
            const proc = r.proc = ctx.createScriptProcessor(4096, 1, 1);
            proc.onaudioprocess = (ev) => {
              if (ws.readyState !== 1) return;
              ws.send(laPcm16(ev.inputBuffer.getChannelData(0), ctx.sampleRate).buffer);
            };
            sursa.connect(proc);
            proc.connect(ctx.destination);   // ScriptProcessor cere iesire conectata; intrarea nu se aude (iesire goala)
            setStare('ascult');
          } else if (typeof d.text === 'string' && d.text) {
            setMesaj(d.text);
            spune(d.text, true);
          }
        } catch { /* mesaj invalid: ignorat */ }
      };
      ws.onclose = () => { if (resurse.current === r) opreste(); };
      ws.onerror = () => { setMesaj('Nu m-am putut conecta la casa.'); };
    } catch {
      setMesaj('Microfonul nu e permis sau nu exista. Permite-l din setarile browserului.');
      opreste();
    }
  }, [token, opreste]);

  useEffect(() => opreste, [opreste, token]);   // sesiune blocata / schimbata: oprim microfonul
  return { stare, mesaj, porneste, opreste };
}
