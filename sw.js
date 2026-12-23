// Guarda o app no aparelho para abrir sem internet. Os dados ficam no cache do Firebase.
const CACHE = 'financas-v20';
const ARQUIVOS = ['./', './index.html', './app.js?v=20', './fb.js', './xlsx.mini.min.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png', './favicon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Primeiro tenta a internet (para pegar versões novas); sem conexão, usa a cópia guardada.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const chave = req.mode === 'navigate' ? './index.html' : req;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(req, { cache: 'no-cache', signal: ctrl.signal });
      clearTimeout(t);
      if (res && res.ok) cache.put(chave, res.clone());
      return res;
    } catch (_) {
      const hit = await cache.match(chave, { ignoreSearch: true });
      return hit || (await cache.match('./index.html')) || Response.error();
    }
  })());
});
