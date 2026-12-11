// Naratorul (citire cu voce): Web Speech API, cu vocea instalata pe dispozitiv (merge offline).
// Optiune din Setari, OPRITA implicit; alegerea se tine pe dispozitiv (localStorage).
const CHEIE_VOCE = 'casa-voce';
let activa: boolean | null = null;   // null = inca necitita din localStorage

function citita(): boolean {
  if (activa === null) {
    try { activa = typeof window !== 'undefined' && localStorage.getItem(CHEIE_VOCE) === '1'; } catch { activa = false; }
  }
  return activa;
}

export function setVoce(on: boolean) {
  activa = on;
  try { localStorage.setItem(CHEIE_VOCE, on ? '1' : '0'); } catch { /* fara localStorage: doar pana la reincarcare */ }
  if (!on && typeof window !== 'undefined') window.speechSynthesis?.cancel();
}
export const voceActiva = () => citita();

export function spune(text: string, fortat = false) {
  if ((!fortat && !citita()) || typeof window === 'undefined' || !window.speechSynthesis) return;
  if (document.documentElement.hasAttribute('data-calm') && !fortat) return;   // mod calm: fara sunete
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ro-RO';
  // doar voci instalate pe dispozitiv (localService): unele voci din Chrome (ex. „Google”) trimit textul pe internet
  const voci = window.speechSynthesis.getVoices();
  const ro = voci.find((v) => v.lang.toLowerCase().startsWith('ro') && v.localService)
    ?? voci.find((v) => v.lang.toLowerCase().startsWith('ro'));
  if (ro) u.voice = ro;
  u.rate = 0.95;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
