// Guarda o app no aparelho: abre na hora, mesmo sem internet. Os dados ficam no cache do Firebase.
// Quando sai uma versão nova, ela é baixada em segundo plano e o app mostra "Atualizar".
const VERSAO = '104';
const CACHE = 'financas-v' + VERSAO;
const ARQUIVOS = ['./', './index.html', './app.js?v=' + VERSAO, './fb.js', './xlsx.mini.min.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png', './favicon.png'];

self.addEventListener('install', e => {
  // no-cache: confere com o servidor (rápido quando o arquivo não mudou) para não guardar cópia velha
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ARQUIVOS.map(u => new Request(u, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('financas-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
    .then(() => self.clients.matchAll({ type: 'window' }))
    .then(cs => { for (const c of cs) c.postMessage({ tipo: 'versao', v: VERSAO }); }));
});
// Primeiro a cópia guardada (abre na hora); só vai à internet para o que não estiver guardado.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.searchParams.has('verifica')) return;   // botão de atualizar: confere direto no servidor
  const pagina = req.mode === 'navigate';
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(pagina ? './index.html' : req);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.ok && !pagina) cache.put(req, res.clone());
      return res;
    } catch (_) {
      return (pagina && await cache.match('./index.html')) || Response.error();
    }
  })());
});
