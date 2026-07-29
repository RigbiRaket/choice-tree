// Скриншот-сравнение двух сборок (этап 4): node tools/screenshot-compare.cjs <ref.html> <cur.html>
// example.json инлайнится в страницу и применяется синхронно до события load,
// поэтому --screenshot после load снимает уже готовое дерево (без ожиданий).
// Скриншоты кладутся в tools/_shots/ для ручного осмотра при расхождении.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const refArg = process.argv[2] || path.join('tests', 'golden', 'screenshot-ref.html');
const curArg = process.argv[3] || path.join('dist', 'tree.html');
const SHOTS = path.join(__dirname, '_shots');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if (!CHROME) { console.error('FAIL: Chrome/Edge not found'); process.exit(1); }

const EXAMPLE = fs.readFileSync(path.join(ROOT, 'example.json'), 'utf8');

// Синхронный скрипт: к моменту события load всё уже отрисовано
const IN_PAGE = theme => `
const st=document.createElement('style');st.textContent='*{transition:none!important;animation:none!important;caret-color:transparent!important}';document.head.appendChild(st);
const d=${EXAMPLE};
nodes=(d.nodes||[]).map(n=>{const nd=new Node(n.id,n.x||0,n.y||0,n.t||n.title,n.c||n.ch,n.d||n.desc,n.i||n.imp);nd.achievements=n.acs||[];nd.sp=n.sp||false;nd.requirements=n.rq||[];return nd;});
connections=(d.connections||[]).map(c=>{const cn=new Connection(c.f||c.from,c.t||c.to,c.l1,c.l2);cn.isCustomLink=c.cl||false;cn.consequences=c.cs||[];cn.requirements=c.rq||[];return cn;});
chapterSettings=d.settings||{};
rebuildInitialStats();
const wantDark=${JSON.stringify(theme)}==='dark';
if(document.body.classList.contains('dark-theme')!==wantDark)document.getElementById('theme-toggle').click();
autoLayout();
`;

function serve(indexFile, theme) {
  const wrapper = fs.readFileSync(path.join(ROOT, indexFile), 'utf8')
    .replace('</body>', `<script src="/__t.js"><\/script></body>`);
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/') { res.writeHead(200, {'Content-Type':'text/html'}); res.end(wrapper); return; }
    if (p === '/__t.js') { res.writeHead(200, {'Content-Type':'text/javascript'}); res.end(IN_PAGE(theme)); return; }
    res.writeHead(404); res.end();
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function shoot(indexFile, theme, outPng) {
  const server = await serve(indexFile, theme);
  const port = server.address().port;
  try {
    await new Promise((resolve, reject) => {
      execFile(CHROME, [
        '--headless=new', '--disable-gpu', '--force-device-scale-factor=1',
        '--window-size=1400,900', '--hide-scrollbars',
        `--screenshot=${path.resolve(outPng)}`,
        `http://127.0.0.1:${port}/`,
      ], { timeout: 120000 }, err => err ? reject(err) : resolve());
    });
  } finally { server.close(); }
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  let allSame = true;
  for (const theme of ['dark', 'light']) {
    const refPng = path.join(SHOTS, `ref-${theme}.png`);
    const curPng = path.join(SHOTS, `cur-${theme}.png`);
    await shoot(refArg, theme, refPng);
    await shoot(curArg, theme, curPng);
    const a = fs.readFileSync(refPng), b = fs.readFileSync(curPng);
    const same = a.equals(b);
    console.log(`${theme}: ${same ? 'identical' : 'DIFFERENT'} (${a.length} vs ${b.length} bytes)`);
    if (!same) allSame = false;
  }
  console.log(allSame ? 'PASS' : 'FAIL (см. tools/_shots/*.png)');
  process.exit(allSame ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
