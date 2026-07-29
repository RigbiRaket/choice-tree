// Сравнение раскладки: node tools/layout-compare.cjs — dist/tree.html vs tests/golden/layout-ref.html
// (эталон — сборка шага 1.2, зафиксировавшая корректный алгоритм autoLayout)
// Загружает example.json, зовёт autoLayout(), дампит x/y узлов и d-атрибуты стрелок.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if (!CHROME) { console.error('FAIL: Chrome/Edge not found'); process.exit(1); }

const IN_PAGE = `
fetch('example.json').then(r=>r.json()).then(d=>{
  try{
    nodes=(d.nodes||[]).map(n=>{
      const nd=new Node(n.id,n.x||0,n.y||0,n.t||n.title,n.c||n.ch,n.d||n.desc,n.i||n.imp);
      nd.achievements=n.acs||[];nd.sp=n.sp||false;nd.requirements=n.rq||[];
      return nd;});
    connections=(d.connections||[]).map(c=>{
      const cn=new Connection(c.f||c.from,c.t||c.to,c.l1,c.l2);
      cn.isCustomLink=c.cl||false;cn.consequences=c.cs||[];cn.requirements=c.rq||[];
      return cn;});
    chapterSettings=d.settings||{};
    rebuildInitialStats();
    autoLayout();
    const layout=nodes.map(n=>n.id+':'+Math.round(n.x)+','+Math.round(n.y)).join(';');
    const paths=[...document.querySelectorAll('.connection-group path')].map(p=>p.getAttribute('d')).join('|');
    document.title='LC::'+layout+'##'+paths;
  }catch(e){document.title='LC-FAIL::'+e.message;}
});
`;

function run(indexFile) {
  return new Promise((resolve, reject) => {
    const wrapper = fs.readFileSync(indexFile, 'utf8')
      .replace('</body>', '<script src="/__t.js"><\/script></body>');
    const server = http.createServer((req, res) => {
      const p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') { res.writeHead(200, {'Content-Type':'text/html'}); res.end(wrapper); return; }
      if (p === '/__t.js') { res.writeHead(200, {'Content-Type':'text/javascript'}); res.end(IN_PAGE); return; }
      fs.readFile(path.join(ROOT, p), (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200); res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      execFile(CHROME, ['--headless=new','--disable-gpu','--virtual-time-budget=30000','--dump-dom',`http://127.0.0.1:${port}/`],
        { maxBuffer: 64*1024*1024, timeout: 90000 }, (err, stdout) => {
          server.close();
          const m = stdout && stdout.match(/<title>([^<]*)<\/title>/);
          if (!m || !m[1].startsWith('LC::')) return reject(new Error('no result: ' + (m ? m[1].slice(0,200) : 'no title')));
          const [layout, paths] = m[1].slice(4).split('##');
          resolve({ layout, paths });
        });
    });
  });
}

(async () => {
  const ref = await run(path.join(ROOT, 'tests', 'golden', 'layout-ref.html'));
  const cur = await run(path.join(ROOT, 'dist', 'tree.html'));
  const layoutOk = ref.layout === cur.layout;
  const pathsOk = ref.paths === cur.paths;
  console.log('node layout identical to 1.2:', layoutOk);
  console.log('arrow paths identical to 1.2:', pathsOk);
  if (!layoutOk) {
    const a = ref.layout.split(';'), b = cur.layout.split(';');
    for (let i = 0; i < Math.max(a.length, b.length); i++)
      if (a[i] !== b[i]) console.log('  diff:', a[i], 'vs', b[i]);
  }
  if (!pathsOk) {
    const a = ref.paths.split('|'), b = cur.paths.split('|');
    console.log('  arrow count:', a.length, 'vs', b.length);
    let shown = 0;
    for (let i = 0; i < Math.max(a.length, b.length) && shown < 5; i++)
      if (a[i] !== b[i]) { console.log('  diff:', a[i], '\n   vs:', b[i]); shown++; }
  }
  process.exit(layoutOk && pathsOk ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
