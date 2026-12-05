const scope = new URL(self.registration.scope);
const prefix = 'boardline-shell:' + scope.pathname + ':';
const version = prefix + '2026-12-05.byok1';
const assets = [
  './', './index.html', './privacy.html', './boardline.css', './boardline-ui.mjs', './boardline-motion.mjs',
  './boardline.mjs', './boardline-syllabus.mjs', './boardline-browser-ai.mjs', './boardline-ai.mjs',
  './boardline-cbse.mjs', './boardline-calendar.mjs', './boardline-day.mjs', './boardline-planner-view.mjs',
];
const paths = new Set(assets.map((asset) => new URL(asset, scope).pathname));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    await cache.addAll(assets.map((asset) => new Request(new URL(asset, scope), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== version) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin || !paths.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch {
      return await cache.match(request, { ignoreSearch: true }) ||
        (request.mode === 'navigate' ? await cache.match(new URL('./', scope)) : null) ||
        Response.error();
    }
  })());
});
