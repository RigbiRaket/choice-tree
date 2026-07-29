// Тест хаба (этап 7.3): node tests/hub.cjs
// Юнит: реестр и маршрутизация файлов по конверту (src/hub/router.js).
// Браузер: dist/index.html (хаб — точка входа сайта) загружается без ошибок,
// карточки отрендерены, resolveOpenUrl в живой странице собирает URL инструмента
// с share-hash. Дерево живёт по имени tree.html (см. router.js: page: 'tree.html').
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');

(async () => {
  const { TOOLS, resolveTool, resolveOpenUrl } = await import('../src/hub/router.js');
  const { decodeStateFromHash } = await import('../src/core/share.js');
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };

  ok(TOOLS.length >= 2 && TOOLS[0].id === 'decision-tree', 'registry has decision-tree');
  ok(TOOLS.some(t => t.id === 'kanban' && t.page === 'kanban.html'), 'registry has kanban (7.4)');
  ok(TOOLS.every(t => t.id && t.page && t.name && t.description), 'registry entries complete');

  // Конверт → инструмент
  const wrapped = { tool: 'decision-tree', formatVersion: 3, data: { nodes: [] } };
  const r1 = resolveTool(wrapped);
  ok('tool' in r1 && r1.tool.id === 'decision-tree', 'envelope routes to decision-tree');
  // Без конверта → исторический v1 дерева решений
  const legacy = { nodes: [{ id: 1 }], connections: [] };
  const r2 = resolveTool(legacy);
  ok('tool' in r2 && r2.tool.id === 'decision-tree', 'legacy v1 routes to decision-tree');
  // Файл канбана → страница канбана (маршрутизация по конверту, не только дефолт)
  const kb = { tool: 'kanban', formatVersion: 1, data: { columns: [] } };
  const rKb = resolveOpenUrl(kb);
  ok('url' in rKb && rKb.url.startsWith('kanban.html#s='), 'kanban file routes to kanban.html');
  // Чужой инструмент и мусор → ошибка
  ok('error' in resolveTool({ tool: 'no-such-tool', formatVersion: 1 }), 'unknown tool rejected');
  ok('error' in resolveTool(null) && 'error' in resolveTool([1]), 'non-project rejected');

  // URL открытия: страница инструмента + share-hash, round-trip сохраняет файл
  const r3 = resolveOpenUrl(wrapped);
  ok('url' in r3 && r3.url.startsWith('tree.html#s='), 'open url = tool page + share hash');
  const back = decodeStateFromHash(r3.url.slice('tree.html'.length));
  ok(JSON.stringify(back) === JSON.stringify(wrapped), 'hash round-trips the file');

  if (fails.length) {
    console.error('FAIL (unit):\n  ' + fails.join('\n  '));
    process.exit(1);
  }
  console.log('PASS: hub router 10 checks');

  // ===== Браузерная часть =====
  const HUB_HTML = path.join(ROOT, 'dist', 'index.html');
  const CHROME_CANDIDATES = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  const CHROME = CHROME_CANDIDATES.find(p => fs.existsSync(p));
  if (!CHROME) { console.error('FAIL: Chrome/Edge not found (set CHROME_PATH)'); process.exit(1); }

  const IN_PAGE = `
window.__errors=[];
window.addEventListener('error',e=>window.__errors.push(String(e.message)));
window.addEventListener('load',()=>{
  const out=[];
  out.push('cards='+document.querySelectorAll('.hub-card').length);
  out.push('openBtn='+(document.getElementById('hub-open')?'ok':'missing'));
  let routeOk='bad';
  try{
    const r=window.__hub.resolveOpenUrl({tool:'decision-tree',formatVersion:3,data:{nodes:[]}});
    const rKb=window.__hub.resolveOpenUrl({tool:'kanban',formatVersion:1,data:{columns:[]}});
    const bad=window.__hub.resolveOpenUrl({tool:'no-such-tool'});
    routeOk=(r.url&&r.url.startsWith('tree.html#s=')&&rKb.url&&rKb.url.startsWith('kanban.html#s=')&&bad.error)?'ok':'bad:logic';
  }catch(e){routeOk='bad:'+e.message;}
  out.push('route='+routeOk);
  out.push('errors='+JSON.stringify(window.__errors));
  document.title='HUBTEST::'+out.join(';');
});`;

  const wrapper = fs.readFileSync(HUB_HTML, 'utf8')
    .replace('</body>', '<script src="/__test.js"><\/script></body>');

  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(wrapper); return; }
    if (p === '/__test.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(IN_PAGE); return; }
    res.writeHead(404); res.end();
  });

  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--virtual-time-budget=20000', '--dump-dom', `http://127.0.0.1:${port}/`];
    execFile(CHROME, args, { maxBuffer: 16 * 1024 * 1024, timeout: 60000 }, (err, stdout) => {
      server.close();
      if (err && !stdout) { console.error('FAIL: chrome error:', err.message); process.exit(1); }
      const m = stdout.match(/<title>([^<]*)<\/title>/);
      const title = m ? m[1] : '';
      console.log(title || '(no title)');
      const okB = title.startsWith('HUBTEST::')
        && title.includes('cards=2')
        && title.includes('openBtn=ok')
        && title.includes('route=ok')
        && title.includes('errors=[]');
      console.log(okB ? 'PASS' : 'FAIL');
      process.exit(okB ? 0 : 1);
    });
  });
})();
