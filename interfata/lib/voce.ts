// Citirea cu voce: Web Speech API, cu vocea instalata pe dispozitiv (merge offline).
let activa = true;

export function setVoce(on: boolean) {
  activa = on;
  if (!on && typeof window !== 'undefined') window.speechSynthesis?.cancel();
}
export const voceActiva = () => activa;

export function spune(text: string) {
  if (!activa || typeof window === 'undefined' || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ro-RO';
  const ro = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('ro'));
  if (ro) u.voice = ro;
  u.rate = 0.95;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
