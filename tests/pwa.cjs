// Тест PWA-артефактов (этап 7.1): dist/sw.js существует, версия кэша
// подставлена из хэша сборки, стратегия покрывает install/activate/fetch;
// dist/tree.html содержит theme-color, JS-бандл — регистрацию SW и манифест.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const sw = fs.readFileSync(path.join(ROOT, 'dist', 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'dist', 'tree.html'), 'utf8');

let checks = 0;
function ok(cond, msg) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  checks++;
}

ok(!sw.includes('__CACHE_VERSION__'), 'sw.js: cache version placeholder not replaced');
const m = sw.match(/decision-tree-([0-9a-f]{12})/);
ok(m, 'sw.js: versioned cache name missing');
const crypto = require('crypto');
ok(m[1] === crypto.createHash('sha256').update(html).digest('hex').slice(0, 12),
  'sw.js: cache version does not match dist/tree.html hash');
ok(sw.includes("addEventListener('install'"), 'sw.js: no install handler');
ok(sw.includes("addEventListener('activate'"), 'sw.js: no activate handler');
ok(sw.includes("addEventListener('fetch'"), 'sw.js: no fetch handler');
ok(sw.includes('caches.delete'), 'sw.js: old caches are not cleaned up');

ok(html.includes('name="theme-color"'), 'tree.html: theme-color meta missing');
ok(html.includes('serviceWorker'), 'tree.html: SW registration code missing');
ok(html.includes('application/manifest+json'), 'tree.html: manifest code missing');
ok(html.includes('standalone'), 'tree.html: display standalone missing');

console.log('PASS: pwa ' + checks + ' checks');
