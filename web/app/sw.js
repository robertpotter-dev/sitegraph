/**
 * SiteGraph 1 lived at /app/ and installed a service worker there that kept a copy of the
 * old app for use offline. This takes its place: it clears that copy and removes itself,
 * so a browser that still has the old worker follows the page at /app/ to the new app.
 */

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key);
      await self.registration.unregister();
      for (const client of await self.clients.matchAll({ type: 'window' }))
        client.navigate(client.url);
    })(),
  );
});
