// L'essai est terminé : son service worker vide son cache et se retire.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  await caches.delete('taches-essai-v1');
  await self.registration.unregister();
})()));
