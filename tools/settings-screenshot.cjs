// Разовая проверка (Проблемы2 п.4): скриншот открытого редактора критериев
// на данных example.json. node tools/settings-screenshot.cjs → tools/_settings-check-{dark,light}.png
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

// Тот же способ загрузки, что в tests/browser.cjs: глобалы window-экспортов
const INJECT = (theme) => `<script>
window.addEventListener('load',()=>{
  fetch('example.json').then(r=>r.json()).then(d=>{
    nodes=(d.nodes||[]).map(n=>{const nd=new Node(n.id,n.x||0,n.y||0,n.t||n.title,n.c||n.ch,n.d||n.desc,n.i||n.imp);nd.achievements=n.acs||[];nd.sp=n.sp||false;nd.requirements=n.rq||[];return nd;});
    connections=(d.connections||[]).map(c=>{const cn=new Connection(c.f||c.from,c.t||c.to,c.l1,c.l2);cn.isCustomLink=c.cl||false;cn.consequences=c.cs||[];cn.requirements=c.rq||[];return cn;});
    chapterSettings=d.settings||{};
    rebuildInitialStats();autoLayout();
    ${theme === 'light' ? "if(document.body.classList.contains('dark-theme'))document.getElementById('theme-toggle').click();" : ''}
    document.getElementById('open-settings').click();
    document.title='SHOT-READY';
  }).catch(e=>{document.title='ERR:'+e.message;});
});
<\/script></body>`;

function shoot(theme) {
  return new Promise((resolve, reject) => {
    const page = html.replace('</body>', INJECT(theme));
    const server = http.createServer((req, res) => {
      if (req.url.includes('example.json')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(fs.readFileSync(path.join(ROOT, 'example.json')));
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(page);
    });
    server.listen(0, () => {
      const port = server.address().port;
      const out = path.join(__dirname, `_settings-check-${theme}.png`);
      execFile(CHROME, [
        '--headless=new', '--disable-gpu', '--hide-scrollbars',
        '--window-size=1280,900', '--virtual-time-budget=8000',
        `--screenshot=${out}`, `http://127.0.0.1:${port}/`,
      ], { timeout: 60000 }, (err) => {
        server.close();
        if (err) reject(err); else { console.log('OK:', out); resolve(); }
      });
    });
  });
}

(async () => {
  await shoot('dark');
  await shoot('light');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
