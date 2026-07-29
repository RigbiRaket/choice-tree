// Тест канбана (этап 7.4): node tests/kanban.cjs
// Юнит: модель (операции, конверт, нормализация). Браузер: dist/kanban.html
// загружается без ошибок, доска рендерится, add/move/undo/redo работают вживую.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');

(async () => {
  const m = await import('../src/kanban/model.js');
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };

  // Пустая доска: 3 колонки, nextId за пределами id колонок
  const b = m.emptyBoard();
  ok(b.columns.length === 3 && b.nextId === 4, 'emptyBoard shape');

  // Операции
  ok(m.addCard(b, 1, 'задача 1') && b.columns[0].cards.length === 1, 'addCard');
  const cardId = b.columns[0].cards[0].id;
  ok(cardId === 4 && b.nextId === 5, 'card id from nextId');
  ok(m.editCard(b, cardId, 'правка') && b.columns[0].cards[0].text === 'правка', 'editCard');
  ok(m.moveCard(b, cardId, 2) && b.columns[1].cards.length === 1 && b.columns[0].cards.length === 0, 'moveCard to column');
  m.addCard(b, 2, 'вторая');
  ok(m.moveCard(b, b.columns[1].cards[1].id, 2, 0) && b.columns[1].cards[0].text === 'вторая', 'moveCard to index');
  ok(!m.moveCard(b, 99999, 2), 'moveCard unknown card = false');
  ok(m.addColumn(b, 'Новая') && b.columns.length === 4, 'addColumn');
  ok(m.renameColumn(b, b.columns[3].id, 'Переименована') && b.columns[3].title === 'Переименована', 'renameColumn');
  ok(m.deleteColumn(b, b.columns[3].id) && b.columns.length === 3, 'deleteColumn');
  ok(m.deleteCard(b, cardId) && b.columns[1].cards.length === 1, 'deleteCard');

  // Конверт: round-trip, отказ на чужом tool и новой версии
  const wrapped = m.wrapBoard(b);
  ok(wrapped.tool === 'kanban' && wrapped.formatVersion === 1, 'wrapBoard envelope');
  ok(JSON.stringify(m.unwrapBoard(JSON.parse(JSON.stringify(wrapped)))) === JSON.stringify(b), 'unwrap round-trip');
  let threw = false;
  try { m.unwrapBoard({ tool: 'decision-tree', formatVersion: 1, data: {} }); } catch { threw = true; }
  ok(threw, 'foreign tool rejected');
  threw = false;
  try { m.unwrapBoard({ tool: 'kanban', formatVersion: 99, data: {} }); } catch { threw = true; }
  ok(threw, 'newer version rejected');

  // Нормализация кривых данных: id восстанавливаются, nextId поднимается
  const norm = m.normalizeBoard({ columns: [{ title: 5, cards: [{ text: null }, { id: 500, text: 'x' }] }] });
  ok(norm.columns[0].title === '5' && norm.columns[0].cards.length === 2, 'normalize coerces types');
  ok(norm.nextId > 500, 'normalize lifts nextId above max id');

  if (fails.length) {
    console.error('FAIL (unit):\n  ' + fails.join('\n  '));
    process.exit(1);
  }
  console.log('PASS: kanban model 17 checks');

  // ===== Браузерная часть =====
  const KB_HTML = path.join(ROOT, 'dist', 'kanban.html');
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
window.addEventListener('load',()=>{setTimeout(()=>{
  const out=[];
  try{
    out.push('cols='+document.querySelectorAll('.kb-col').length);
    // add → карточка в DOM и в модели
    window.__kanban.addCard(1,'браузерный тест');
    const afterAdd=document.querySelectorAll('.kb-card').length;
    const b=window.__kanban.getBoard();
    const cardId=b.columns[0].cards[0].id;
    // move → карточка сменила колонку
    window.__kanban.moveCard(cardId,2);
    const moved=window.__kanban.getBoard().columns[1].cards.length===1;
    // undo/redo — через core/history
    window.__kanban.undo();
    const afterUndo=window.__kanban.getBoard().columns[1].cards.length===0;
    window.__kanban.redo();
    const afterRedo=window.__kanban.getBoard().columns[1].cards.length===1;
    out.push('ops='+((afterAdd===1&&moved&&afterUndo&&afterRedo)?'ok':'bad:'+afterAdd+','+moved+','+afterUndo+','+afterRedo));
    // конверт: wrap/unwrap в живой странице
    const rt=window.__kanban.unwrapBoard(JSON.parse(JSON.stringify(window.__kanban.wrapBoard(window.__kanban.getBoard()))));
    out.push('envelope='+((rt.columns.length===3)?'ok':'bad'));
    // тулбар
    out.push('toolbar='+((document.getElementById('kb-save')&&document.getElementById('kb-open')&&document.getElementById('kb-share')&&document.getElementById('kb-undo'))?'ok':'bad'));
  }catch(e){out.push('exception='+e.message);}
  out.push('errors='+JSON.stringify(window.__errors));
  document.title='KBTEST::'+out.join(';');
},300);});`;

  const wrapper = fs.readFileSync(KB_HTML, 'utf8')
    .replace('</body>', '<script src="/__test.js"><\/script></body>');

  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/' || p === '/kanban.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(wrapper); return; }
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
      const t = stdout.match(/<title>([^<]*)<\/title>/);
      const title = t ? t[1] : '';
      console.log(title || '(no title)');
      const okB = title.startsWith('KBTEST::')
        && title.includes('cols=3')
        && title.includes('ops=ok')
        && title.includes('envelope=ok')
        && title.includes('toolbar=ok')
        && title.includes('errors=[]');
      console.log(okB ? 'PASS' : 'FAIL');
      process.exit(okB ? 0 : 1);
    });
  });
})();
