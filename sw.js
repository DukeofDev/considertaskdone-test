// Garde la page sur l'appareil pour l'ouvrir sans réseau. Réseau d'abord : en ligne, rien ne vieillit.
const CACHE = 'taches-v1';
const FILES = [
  './', './index.html', './css/style.css', './css/inter.woff2', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png', './icons/sceau.png', './icons/google-g.svg', './icons/vague-haut.svg', './icons/vague-bas.svg', './manifest.webmanifest',
  './js/actions.js',
  './js/alarms.js',
  './js/app.js',
  './js/background.js',
  './js/boards.js',
  './js/card.js',
  './js/config.js',
  './js/dates.js',
  './js/demo.js',
  './js/dom.js',
  './js/effects.js',
  './js/en.js',
  './js/env.js',
  './js/form.js',
  './js/google.js',
  './js/guide.js',
  './js/help.js',
  './js/i18n.js',
  './js/icons.js',
  './js/interpret.js',
  './js/invite.js',
  './js/join.js',
  './js/license.js',
  './js/local.js',
  './js/members.js',
  './js/memory.js',
  './js/mirror.js',
  './js/people.js',
  './js/quick.js',
  './js/schema.js',
  './js/session.js',
  './js/share.js',
  './js/sheetlang.js',
  './js/sheets.js',
  './js/store.js',
  './js/themes.js',
  './js/ui.js',
  './js/views.js',
  './js/widget.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Seulement les fichiers de la page : les appels à Google passent sans être gardés.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request);
      if (response.ok) cache.put(event.request, response.clone());
      return response;
    } catch (error) {
      const kept = await cache.match(event.request, { ignoreSearch: true });
      if (kept) return kept;
      throw error;
    }
  })());
});
