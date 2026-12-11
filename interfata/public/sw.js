// Dome: service worker-ul pentru notificarile pe telefon (Web Push).
// Ruleaza in fundal, si cu aplicatia inchisa: primeste mesajul de la Pi (criptat; browserul il
// decripteaza), arata notificarea si, la atingere, deschide pagina potrivita din Dome.
// Nu tine nimic in cache: aplicatia se incarca mereu de pe Pi (ca sa nu ramana o versiune veche).

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

function arata(n) {
  const urgent = !!n.urgent;
  return self.registration.showNotification(n.titlu || 'Dome', {
    body: n.text || '',
    tag: n.tag || undefined,          // aceeasi alerta / acelasi chat: inlocuieste notificarea veche
    renotify: !!n.tag,
    requireInteraction: urgent,       // urgentele raman pe ecran pana le atingi
    vibrate: urgent ? [400, 150, 400, 150, 400] : [120],
    icon: '/icon-192.png',
    badge: '/icon-badge.png',
    data: { url: n.url || '/' },
  });
}

self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data ? e.data.json() : {}; } catch { n = { titlu: 'Dome', text: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    // aplicatia e deschisa si in fata: mesajul si reminderul se vad deja pe ecran; urgentele apar oricum,
    // la fel testul („mereu”: butonul se apasa chiar din aplicatie, deschisa)
    if (!n.urgent && !n.mereu) {
      const ferestre = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (ferestre.some((f) => f.visibilityState === 'visible' && f.focused)) return;
    }
    await arata(n);
  })());
});

// din pagina (modul simulator, fara Pi): aceeasi notificare, ca sa se poata testa
self.addEventListener('message', (e) => {
  if (e.data && e.data.tip === 'notificare') e.waitUntil(arata(e.data.notificare || {}));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const ferestre = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const f of ferestre) {
      if (new URL(f.url).origin === self.location.origin) {
        // aplicatia deschisa: schimba ea pagina (fara reincarcare, ca sesiunea cu PIN sa ramana)
        await f.focus();
        f.postMessage({ tip: 'deschide', cale: new URL(url).pathname });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
