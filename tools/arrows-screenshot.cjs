// Скриншот-сцены для переработки стрелок (Проблемы/6 - стрелки):
// базовая сетка А–З из критерия 9 + сценарии 9.1 (Б→В), 9.2 (обратные),
// 9.3 (А→третий столбец), веер 10 связей, параллельные А→Б, раскрытые эффекты.
// node tools/arrows-screenshot.cjs [имя-сцены]  → tools/_arrows-<сцена>.png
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

// Базовая сетка из критерия 9 (буквы → id): А=1 Б=2 В=3 Г=4 Д=5 Е=6 Ж=7 З=8
const BASE = `
  const mk=(id,t)=>new window.Node(id,0,0,t,'Глава 1');
  window.nodes=[mk(1,'Блок А'),mk(2,'Блок Б'),mk(3,'Блок В'),mk(4,'Блок Г'),
                mk(5,'Блок Д'),mk(6,'Блок Е'),mk(7,'Блок Ж'),mk(8,'Блок З')];
  const conn=(f,t,l)=>{const c=new window.Connection(f,t,l||('→'+t),'');return c;};
  window.connections=[conn(1,3,'А-В'),conn(1,2,'А-Б'),conn(1,4,'А-Г'),
                      conn(2,5,'Б-Д'),conn(2,6,'Б-Е'),conn(3,6,'В-Е'),
                      conn(4,7,'Г-Ж'),conn(4,8,'Г-З')];
`;

const SCENES = {
  // Критерий 9: базовая сетка
  base: BASE,
  // 9.1: Б→В (пользовательская связь «Связать») — блок В должен уехать в следующую колонку
  's91': BASE + `{const c=conn(2,3,'Б-В');c.isCustomLink=true;window.connections.push(c);}`,
  // 9.1б: Б→В обычной связью
  's91t': BASE + `window.connections.push(conn(2,3,'Б-В'));`,
  // 9.2: связи из 3-го столбца назад (Д→Б, Е→А, З→Г) — аккуратный обход
  's92': BASE + `window.connections.push(conn(5,2,'Д-Б'),conn(6,1,'Е-А'),conn(8,4,'З-Г'));
    window.connections.slice(-3).forEach(c=>c.isCustomLink=true);`,
  // 9.3: А→третий столбец через колонку
  's93': BASE + `window.connections.push(conn(1,6,'А-Е'),conn(1,8,'А-З'));`,
  // Веер: 10 исходящих из одного блока
  fan: `
    const mk=(id,t)=>new window.Node(id,0,0,t,'Глава 1');
    window.nodes=[mk(1,'Центр')];
    for(let i=2;i<=11;i++)window.nodes.push(mk(i,'Цель '+(i-1)));
    const conn=(f,t,l)=>new window.Connection(f,t,l,'');
    window.connections=[];
    for(let i=2;i<=11;i++)window.connections.push(conn(1,i,'Вариант '+(i-1)));
  `,
  // Параллельные: 4 связи А→Б — выходы не из одной точки
  par: `
    const mk=(id,t)=>new window.Node(id,0,0,t,'Глава 1');
    window.nodes=[mk(1,'Блок А'),mk(2,'Блок Б')];
    const conn=(f,t,l)=>new window.Connection(f,t,l,'');
    window.connections=[conn(1,2,'Вариант 1'),conn(1,2,'Вариант 2'),conn(1,2,'Вариант 3'),conn(1,2,'Вариант 4')];
  `,
  // Раскрытые эффекты: плашки со статами не должны налезать
  eff: BASE + `
    window.connections.forEach(c=>{
      c.consequences=[{category:'Статы',stat:'Сила',value:5},{category:'Статы',stat:'Ум',value:-3},{category:'Прочее',stat:'Золото',value:10}];
      c.showStats=true;});
  `,
  // Требования на связях (чип) + обход 9.2 с требованиями (требования видимы по умолчанию)
  req: BASE + `
    window.connections.push(conn(5,2,'Д-Б назад'));
    window.connections[window.connections.length-1].isCustomLink=true;
    window.connections.forEach(c=>{
      c.requirements=[{category:'Статы',stat:'Сила',operator:'>=',value:10}];});
  `,
};

const sceneNames = process.argv[2] ? [process.argv[2]] : Object.keys(SCENES);

let queue = [...sceneNames];
function next() {
  const name = queue.shift();
  if (!name) { console.log('OK: all scenes'); return; }
  const inject = `<script>window.__TEST_MODE__=true;<\/script><script>
  window.addEventListener('load',()=>{setTimeout(()=>{
    ${SCENES[name]}
    window.chapterSettings={};
    window.rebuildInitialStats();
    window.autoLayout();
    // Вписать всё дерево в кадр: масштабирование через transform viewport
    setTimeout(()=>{
      const vp=document.getElementById('viewport');
      const bb=vp.getBBox();
      const W=1600,H=1000;
      const sc=Math.min(W/(bb.width+80),H/(bb.height+80),1);
      vp.setAttribute('transform','translate('+(40-bb.x*sc)+','+(40-bb.y*sc)+') scale('+sc+')');
    },300);
  },600);});
  <\/script>`;
  const page = html.replace('</body>', inject + '</body>');
  const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(page); });
  server.listen(0, () => {
    const port = server.address().port;
    const out = path.join(__dirname, `_arrows-${name}.png`);
    execFile(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars',
      '--window-size=1600,1000', '--virtual-time-budget=8000',
      `--screenshot=${out}`, `http://127.0.0.1:${port}/`],
      { timeout: 90000 }, (err) => {
        server.close();
        if (err) { console.error('FAIL:', name, err.message); process.exit(1); }
        console.log('OK:', out);
        next();
      });
  });
}
next();
