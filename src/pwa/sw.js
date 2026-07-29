// Service worker (этап 7.1): офлайн-кэш дерева решений (tree.html). Шаблон — build.cjs
// подставляет в плейсхолдер версии хэш собранного tree.html, поэтому каждая
// сборка меняет байты sw.js → браузер видит обновление и перекачивает кэш.
// Стратегия: stale-while-revalidate для навигаций к tree.html — мгновенный старт из кэша,
// свежая версия подтягивается фоном и попадёт в кэш к следующему открытию.
const CACHE = 'decision-tree-__CACHE_VERSION__';
const DOC = './tree.html';

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll([DOC])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE && k.startsWith('decision-tree-'))
            .map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate' && e.request.destination !== 'document') return;
  // Кэшируем только tree.html — хаб (index.html) обслуживается сетью.
  const url = new URL(e.request.url);
  if (!url.pathname.endsWith('/tree.html')) return;
  e.respondWith(
    caches.match(DOC).then(cached => {
      const fresh = fetch(e.request).then(resp => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(DOC, copy));
        }
        return resp;
      }).catch(() => cached);
      return cached || fresh;
    }));
});
