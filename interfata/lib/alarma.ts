// Alarma sonora a casei: o sirena generata (Web Audio, fara fisiere) si, dupa ea, anuntul rostit.
// Doar pe ecranul casei: sunetul lui iese pe boxa (inclusiv boxa Bluetooth legata la Pi).
// Chromium din kiosk porneste cu --autoplay-policy=no-user-gesture-required, deci merge fara atingere.

let ctx: AudioContext | null = null;
let active: OscillatorNode[] = [];

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

/** Ton care urca si coboara intre `jos` si `sus` (Hz), o data la `perioada` secunde, `secunde` lungime. */
function ton(c: AudioContext, start: number, secunde: number, jos: number, sus: number, perioada: number, volum: number) {
  const osc = c.createOscillator();
  const vol = c.createGain();
  osc.type = 'square';
  for (let t = 0; t < secunde; t += perioada) {
    osc.frequency.setValueAtTime(jos, start + t);
    osc.frequency.linearRampToValueAtTime(sus, start + t + perioada / 2);
    osc.frequency.linearRampToValueAtTime(jos, start + t + perioada);
  }
  vol.gain.setValueAtTime(0, start);
  vol.gain.linearRampToValueAtTime(volum, start + 0.05);
  vol.gain.setValueAtTime(volum, start + secunde - 0.1);
  vol.gain.linearRampToValueAtTime(0, start + secunde);
  osc.connect(vol).connect(c.destination);
  osc.start(start);
  osc.stop(start + secunde);
  active.push(osc);
  osc.onended = () => { active = active.filter((o) => o !== osc); };
}

/** Urgenta: sirena de ~3 s. Atentie: doua tonuri scurte. Rezolva cand s-a terminat sunetul. */
export function sunaAlarma(fel: 'urgenta' | 'atentie'): Promise<void> {
  const c = context();
  if (!c) return Promise.resolve();
  const acum = c.currentTime + 0.05;
  if (fel === 'urgenta') {
    ton(c, acum, 3, 650, 1250, 1, 0.18);
    return new Promise((r) => setTimeout(r, 3200));
  }
  ton(c, acum, 0.35, 880, 880, 0.35, 0.14);
  ton(c, acum + 0.45, 0.5, 660, 660, 0.5, 0.14);
  return new Promise((r) => setTimeout(r, 1100));
}

export function opresteAlarma() {
  for (const o of active) { try { o.stop(); } catch { /* deja oprit */ } }
  active = [];
}
