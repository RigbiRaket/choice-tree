// Разовая проверка (Проблемы3 п.1–2): окна «Экспортировать как» и «Шаблоны»,
// кнопка «Сбросить данные» в панели «Другое».
// node tools/dialogs-screenshot.cjs → tools/_dialog-export.png, _dialog-tpl.png, _other-reset.png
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

const SHOTS = [
  { name: '_dialog-export.png', action: `document.getElementById('export-as-btn').click();` },
  { name: '_dialog-tpl.png', action: `document.getElementById('templates-btn').click();` },
  { name: '_dialog-tpl-custom.png', action: `document.getElementById('templates-btn').click();setTimeout(()=>{document.querySelectorAll('.tpl-tab')[1].click();},200);` },
  { name: '_other-reset.png', action: `document.getElementById('open-other').click();document.getElementById('other-panel').scrollTop=1e9;` },
];

const INJECT_HEAD = `<script>
localStorage.setItem('decision-tree-user-presets', JSON.stringify([
  {name:'Мой пресет с длинным названием', data:{nodes:[{id:1,t:'A',c:'Гл'}],connections:[]}},
  {name:'Короткий', data:{nodes:[{id:1,t:'A',c:'Гл'}],connections:[]}}
]));
<\/script>`;

let i = 0;
function next() {
  if (i >= SHOTS.length) { console.log('OK: all shots'); return; }
  const shot = SHOTS[i++];
  const page = html.replace('<style>', INJECT_HEAD + '<style>')
    .replace('</body>', `<script>setTimeout(()=>{${shot.action}},600);<\/script></body>`);
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(page);
  });
  server.listen(0, () => {
    const port = server.address().port;
    const out = path.join(__dirname, shot.name);
    execFile(CHROME, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars',
      '--window-size=900,900', '--virtual-time-budget=6000',
      `--screenshot=${out}`, `http://127.0.0.1:${port}/`,
    ], { timeout: 60000 }, (err) => {
      server.close();
      if (err) { console.error('FAIL:', shot.name, err.message); process.exit(1); }
      console.log('OK:', out);
      next();
    });
  });
}
next();
