// Разовая проверка (Проблемы2 п.6): раскладка пользовательских пресетов в меню.
// node tools/preset-screenshot.cjs → tools/_preset-check.png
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

// Пресеты кладём в localStorage ДО загрузки приложения (скрипт в <head>),
// после загрузки принудительно раскрываем меню
const INJECT_HEAD = `<script>
localStorage.setItem('decision-tree-user-presets', JSON.stringify([
  {name:'Мой пресет с длинным названием', data:{nodes:[{id:1,t:'A',c:'Гл'}],connections:[]}},
  {name:'Короткий', data:{nodes:[{id:1,t:'A',c:'Гл'}],connections:[]}}
]));
<\/script><style>.dropdown .dropdown-menu{display:block!important}<\/style>`;
const page = html.replace('<style>', INJECT_HEAD + '<style>');

const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(page);
});
server.listen(0, () => {
  const port = server.address().port;
  const out = path.join(__dirname, '_preset-check.png');
  execFile(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--window-size=900,900', '--virtual-time-budget=6000',
    `--screenshot=${out}`, `http://127.0.0.1:${port}/`,
  ], { timeout: 60000 }, (err) => {
    server.close();
    if (err) { console.error('FAIL:', err.message); process.exit(1); }
    console.log('OK:', out);
  });
});
