// Разовая проверка (Проблемы4 п.7–8): рамки глав + межглавные пунктирные стрелки,
// и стрелка к свёрнутой главе. → tools/_cross-frames.png, _cross-collapsed.png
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

const SETUP = `
  window.nodes=[
    new window.Node(1,0,0,'Старт','Глава 1'),
    new window.Node(2,0,0,'Развилка','Глава 1'),
    new window.Node(3,0,0,'Начало второй','Глава 2'),
    new window.Node(4,0,0,'Продолжение','Глава 2'),
  ];
  const c1=new window.Connection(1,2,'Дальше','');
  const c2=new window.Connection(2,3,'В главу 2','');
  const c3=new window.Connection(3,4,'Вперёд','');
  window.connections=[c1,c2,c3];
  window.chapterSettings={};
  window.rebuildInitialStats();
  window.autoLayout();
`;

const SHOTS = [
  { name: '_cross-frames.png', extra: '' },
  { name: '_cross-collapsed.png', extra: `
    // Сворачиваем «Глава 2» кликом по кнопке −
    setTimeout(()=>{
      const btns=[...document.querySelectorAll('.chapter-collapse-btn')];
      if(btns[1])btns[1].dispatchEvent(new MouseEvent('click',{bubbles:true}));
    },400);` },
];

let i = 0;
function next() {
  if (i >= SHOTS.length) { console.log('OK: all'); return; }
  const shot = SHOTS[i++];
  const inject = `<script>window.__TEST_MODE__=true;<\/script><script>
  window.addEventListener('load',()=>{setTimeout(()=>{${SETUP}${shot.extra}},800);});
  <\/script>`;
  const page = html.replace('</body>', inject + '</body>');
  const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(page); });
  server.listen(0, () => {
    const port = server.address().port;
    const out = path.join(__dirname, shot.name);
    execFile(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars',
      '--window-size=1600,900', '--virtual-time-budget=8000',
      `--screenshot=${out}`, `http://127.0.0.1:${port}/`],
      { timeout: 90000 }, (err) => {
        server.close();
        if (err) { console.error('FAIL:', shot.name, err.message); process.exit(1); }
        console.log('OK:', out);
        next();
      });
  });
}
next();
