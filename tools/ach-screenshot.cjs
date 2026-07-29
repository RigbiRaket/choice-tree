// Разовая проверка (Проблемы4 п.3–5): секции «Исключить достижения» и
// «Выбрать достижения» в панели путей на example.json (блок ID 10).
// node tools/ach-screenshot.cjs → tools/_ach-check.png
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean).filter(fs.existsSync);
const CHROME = CANDIDATES[0];
if (!CHROME) { console.error('FAIL: no Chrome'); process.exit(1); }

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'dist', 'tree.html'), 'utf8');
const example = fs.readFileSync(path.join(ROOT, 'example.json'), 'utf8');

const INJECT = `<script>window.__TEST_MODE__=true;<\/script>
<script type="application/json" id="__example">${example.replace(/<\//g, '<\\/')}<\/script>
<script>
window.addEventListener('load',()=>{setTimeout(async()=>{
  // Загружаем example.json как проект
  const raw=JSON.parse(document.getElementById('__example').textContent);
  // applyProjectData не в window — идём через showPathVariants после ручной загрузки:
  // используем import-json-путь: window.nodes/connections сеттеры + rebuildInitialStats
  const d=raw.data||raw;
  window.nodes=d.nodes.map(n=>{const nd=new window.Node(n.id,n.x||0,n.y||0,n.t||n.title,n.c||n.ch,n.d||n.desc,n.i||n.imp);nd.achievements=n.acs||[];nd.sp=n.sp||false;nd.requirements=n.rq||[];return nd;});
  window.connections=d.connections.map(c=>{const cn=new window.Connection(c.f||c.from,c.t||c.to,c.l1,c.l2);if(c.id!==undefined)cn.id=c.id;cn.isCustomLink=c.cl||false;cn.consequences=c.cs||[];cn.requirements=c.rq||[];return cn;});
  window.chapterSettings=d.settings||{};
  window.rebuildInitialStats();
  window.autoLayout();
  await window.showPathVariants(10);
  // Открываем обе секции достижений
  const chips=[...document.querySelectorAll('.pv-chip')];
  const excl=chips.find(b=>b.textContent.includes('Исключить'));
  if(excl)excl.click();
  setTimeout(async()=>{
    const incl=[...document.querySelectorAll('.pv-chip')].find(b=>b.textContent.includes('Выбрать достижения'));
    if(incl)incl.click();
    setTimeout(()=>{
      // Раскрываем дропдаун поиска (пустой запрос = все доступные достижения)
      const amber=document.querySelector('.pv-section-amber');
      const inp=amber&&amber.querySelector('.pv-search-input');
      if(inp)inp.oninput();
      const items=[...document.querySelectorAll('.pv-section-amber .pv-search-item')].map(i=>i.textContent);
      document.title='ACH::items='+items.length+'::'+items.join('|').slice(0,120);
    },400);
  },400);
},1500);});
<\/script>`;

const page = html.replace('</body>', INJECT + '</body>');
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(page);
});
server.listen(0, () => {
  const port = server.address().port;
  const out = path.join(__dirname, '_ach-check.png');
  execFile(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1400,900', '--virtual-time-budget=15000',
    '--dump-dom',
    `--screenshot=${out}`, `http://127.0.0.1:${port}/`,
  ], { maxBuffer: 64 * 1024 * 1024, timeout: 90000 }, (err, stdout) => {
    server.close();
    if (err && !stdout) { console.error('FAIL:', err.message); process.exit(1); }
    const m = (stdout || '').match(/<title>([^<]*)<\/title>/);
    console.log('TITLE:', m ? m[1] : '(none)');
    console.log('OK:', out);
  });
});
