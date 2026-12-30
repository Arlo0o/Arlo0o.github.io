// Retire the old encrypted site for returning visitors. New pages never register a worker.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    await self.clients.claim();
    const tabs = await self.clients.matchAll({type: 'window'});
    indexedDB.deleteDatabase('OmniNWM-fast-session');
    await self.registration.unregister();
    await Promise.allSettled(tabs.filter(tab => tab.url.startsWith(scope))
      .map(tab => tab.navigate(tab.url)));
  })());
});
