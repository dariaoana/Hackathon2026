// Notificarile pe telefon (Web Push), direct din aplicatie: fara Telegram, SMS sau alt serviciu.
//
// Live (Pi): telefonul se aboneaza la serviciul de notificari al browserului si da adresa + cheile
// backend-ului (POST /notificari/abonare); backend-ul trimite alertele, mesajele de pe chat si
// reminderele criptat (backend/app/notificari.py). public/sw.js le arata si cu aplicatia inchisa.
//
// Simulator (fara Pi): aceleasi notificari, facute chiar de pagina (prin acelasi service worker),
// cand aplicatia nu e in fata (alta fila / alta aplicatie / ecran stins). Asa se poate testa tot.
//
// Merge doar pe https (adresa Tailscale) sau pe localhost; pe iPhone doar din aplicatia adaugata
// pe ecranul principal (iOS 16.4+). Textele sunt scurte si fara date medicale.
import { TITLU } from './instructiuni';
import { NUME_CAMERA, type Alerta, type Reminder } from './tipuri';

export interface Notificare { titlu: string; text: string; url: string; tag: string; urgent: boolean }

export type StareNotificari =
  | 'necunoscut'   // inca se verifica
  | 'http'         // pagina pe http simplu (ex. http://10.x): browserul nu permite notificari
  | 'ios-acasa'    // iPhone: doar din aplicatia adaugata pe ecranul principal
  | 'nesuportat'   // browserul nu stie Web Push
  | 'blocat'       // permisiunea a fost refuzata (se schimba din setarile browserului)
  | 'oprit'
  | 'pornit';

const CHEIE_SIM = 'casa-notificari-sim';   // simulatorul: notificarile locale sunt pornite pe acest dispozitiv

export const eIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const instalata = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const suportat = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function dinB64u(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function inregistrare(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

export async function stareNotificari(simulator: boolean): Promise<StareNotificari> {
  if (typeof window === 'undefined') return 'necunoscut';
  if (!window.isSecureContext) return 'http';
  if (eIos() && !instalata()) return 'ios-acasa';
  if (!suportat()) return 'nesuportat';
  if (Notification.permission === 'denied') return 'blocat';
  if (Notification.permission !== 'granted') return 'oprit';
  if (simulator) return localStorage.getItem(CHEIE_SIM) === '1' ? 'pornit' : 'oprit';
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ? 'pornit' : 'oprit';
}

async function api(metoda: 'GET' | 'POST', baza: string, cale: string, token?: string, corp?: unknown) {
  const r = await fetch(`${baza}/${cale}`, {
    method: metoda,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: metoda === 'POST' ? JSON.stringify(corp ?? {}) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof d?.detail === 'string' ? d.detail : `Eroare ${r.status}`);
  return d;
}

/** Cere permisiunea, inregistreaza service worker-ul si (live) aboneaza telefonul. null = gata, altfel eroarea. */
export async function activeaza(simulator: boolean, baza: string, token?: string): Promise<string | null> {
  try {
    const permisiune = await Notification.requestPermission();
    if (permisiune !== 'granted') return 'Notificarile nu au fost permise. Le puteti permite din setarile browserului.';
    const reg = await inregistrare();
    if (simulator) { localStorage.setItem(CHEIE_SIM, '1'); return null; }
    const info = await api('GET', baza, 'notificari', token);
    if (!info.activ || !info.cheie_publica) return 'Notificarile nu sunt pornite pe Raspberry Pi (lipseste cheia VAPID).';
    let ab = await reg.pushManager.getSubscription();
    const cheie = dinB64u(info.cheie_publica);
    // abonament facut cu alta cheie (cheia Pi-ului s-a schimbat): il refacem
    const veche = ab?.options.applicationServerKey;
    if (ab && veche && new Uint8Array(veche).join() !== cheie.join()) { await ab.unsubscribe(); ab = null; }
    ab ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cheie });
    await api('POST', baza, 'notificari/abonare', token, ab.toJSON());
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Nu am putut porni notificarile';
  }
}

export async function dezactiveaza(simulator: boolean, baza: string, token?: string): Promise<void> {
  if (simulator) { localStorage.removeItem(CHEIE_SIM); return; }
  const reg = await navigator.serviceWorker.getRegistration('/');
  const ab = await reg?.pushManager.getSubscription();
  if (!ab) return;
  await api('POST', baza, 'notificari/dezabonare', token, { endpoint: ab.endpoint }).catch(() => {});
  await ab.unsubscribe().catch(() => {});
}

/** O notificare de proba: live o trimite Pi-ul (drumul complet), in simulator o face pagina. */
export async function testeaza(simulator: boolean, baza: string, token?: string): Promise<string> {
  if (simulator) {
    await notificaLocal({ titlu: 'Dome: notificarile merg', text: 'Asa vor arata alertele, reminderele si mesajele.', url: '/', tag: 'test', urgent: false }, true);
    return 'Notificarea de test a fost afisata.';
  }
  try {
    const r = await api('POST', baza, 'notificari/test', token);
    return r.trimise > 0 ? 'Trimisa. Ar trebui sa apara in cateva secunde.' : 'Telefonul nu e abonat; activati din nou notificarile.';
  } catch (e) {
    return e instanceof Error ? e.message : 'Nu am putut trimite';
  }
}

/** Simulator: notificarea o face pagina, doar cand aplicatia nu e in fata (altfel o vedeti deja pe ecran). */
export async function notificaLocal(n: Notificare, mereu = false): Promise<void> {
  if (typeof window === 'undefined' || !suportat() || Notification.permission !== 'granted') return;
  if (localStorage.getItem(CHEIE_SIM) !== '1') return;
  if (!mereu && document.visibilityState === 'visible' && document.hasFocus()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (reg?.active) reg.active.postMessage({ tip: 'notificare', notificare: n });
}

// ------------------------------------------------------------ textele (aceleasi ca backend-ul)

export function textAlerta(a: Pick<Alerta, 'id' | 'regula' | 'nivel' | 'camera'>): Notificare | null {
  if (a.nivel !== 'urgenta' && a.nivel !== 'atentie') return null;
  const urgent = a.nivel === 'urgenta';
  return {
    titlu: `${urgent ? 'URGENTA' : 'Atentie'}: ${(TITLU[a.regula] ?? 'alerta').toLowerCase()}`,
    text: `${a.camera ? `In ${NUME_CAMERA[a.camera].toLowerCase()}. ` : ''}Deschideti Dome.`,
    url: '/alerte/', tag: `alerta-${a.id}`, urgent,
  };
}

export const textChat = (de: string): Notificare =>
  ({ titlu: `Mesaj nou de la ${de}`, text: 'Deschideti chat-ul din Dome.', url: '/chat/', tag: 'chat', urgent: false });

export const textReminder = (r: Pick<Reminder, 'id' | 'ora' | 'pentru'>): Notificare =>
  ({ titlu: `Reminder la ${r.ora}`, text: `${r.pentru ? `Pentru ${r.pentru}. ` : ''}Deschideti Dome.`, url: '/remindere/', tag: `reminder-${r.id}`, urgent: false });
