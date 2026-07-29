// Браузерный тест: node tests/browser.cjs [--index=path/to/tree.html]
// Поднимает локальный HTTP-сервер, собирает обёртку tree.html + внедрённый
// тест-скрипт, открывает в headless Chrome и читает результат из <title>.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const indexArg = process.argv.find(a => a.startsWith('--index='));
const INDEX_HTML = indexArg
  ? path.resolve(ROOT, indexArg.slice('--index='.length))
  : path.join(ROOT, 'dist', 'tree.html');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if (!CHROME) { console.error('FAIL: Chrome/Edge not found (set CHROME_PATH)'); process.exit(1); }

// Тест, выполняющийся внутри страницы; результат — в document.title
const IN_PAGE_TEST = `
window.__errors=[];
window.__logs=[];
window.addEventListener('error',e=>window.__errors.push(String(e.message)));
console.log=(...args)=>window.__logs.push(args.map(String).join(' '));
console.warn=(...args)=>window.__logs.push('WARN: '+args.map(String).join(' '));
console.error=(...args)=>window.__logs.push('ERROR: '+args.map(String).join(' '));
fetch('example.json').then(r=>r.json()).then(async d=>{
  const out=[];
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
    const panelHidden=[],noValidShown=[];
    for(const n of nodes){
      const paths=await getPathsToNodeAsync(n.id);
      const hasValid=paths.some(p=>p.isFullyValid);
      selectedNodeId=n.id;
      await showPathVariants(n.id);
      const panel=document.getElementById('path-variants-panel');
      const list=document.getElementById('path-variants-list');
      if(paths.length&&panel.style.display==='none'){panelHidden.push(n.id);continue;}
      if(!hasValid)continue;
      const btns=[...list.querySelectorAll('button')];
      if(!btns.some(b=>b.textContent.trim().startsWith('\\u2713')))noValidShown.push(n.id);}
    out.push('panelHidden='+JSON.stringify(panelHidden));
    out.push('noValidShown='+JSON.stringify(noValidShown));
    const anyConn=connections[connections.length-1];
    selectedNodeId=anyConn.to;
    await showPathVariants(anyConn.to,anyConn.id);
    out.push('connButtons='+document.getElementById('path-variants-list').querySelectorAll('button').length);
    // undo/redo (этап 2.1): мутация -> commit -> undo возвращает, redo повторяет
    const n0=nodes.length;
    commitHistory('база');
    nodes.push(new Node(99991,0,0,'btest','Глава'));
    commitHistory('btest-add');
    const afterAdd=nodes.length;
    undo();
    const afterUndo=nodes.length;
    redo();
    const afterRedo=nodes.length;
    out.push('history='+((afterAdd===n0+1&&afterUndo===n0&&afterRedo===n0+1)?'ok':('bad:'+n0+','+afterAdd+','+afterUndo+','+afterRedo)));
    undo();
    // палитра (этап 4.1): переопределение цвета через редактор доходит до CSS.
    // transition:background .15s отдал бы стартовый цвет — отключаем переходы.
    const noTr=document.createElement('style');noTr.textContent='*{transition:none!important}';document.head.appendChild(noTr);
    document.getElementById('open-palette').click();
    const grp=document.getElementById('palette-groups').querySelector('.palette-group');
    const body=grp.children[1];
    const expRow=body.querySelectorAll('.color-row')[1]; // btnExport
    const expTxt=expRow.querySelector('input[type=text]');
    expTxt.value='#123456';expTxt.dispatchEvent(new Event('input'));
    const expBg=getComputedStyle(document.querySelector('.btn-success .dropdown-btn')).backgroundColor;
    expTxt.value='';expTxt.dispatchEvent(new Event('input')); // вернуть дефолт
    document.getElementById('palette-close').click();
    // смена темы: фон холста переключается dark<->light
    const cv=document.getElementById('canvas');
    const bgDark=getComputedStyle(cv).backgroundColor;
    document.getElementById('theme-toggle').click();
    const bgLight=getComputedStyle(cv).backgroundColor;
    document.getElementById('theme-toggle').click();
    out.push('palette='+((expBg==='rgb(18, 52, 86)'&&bgDark!==bgLight)?'ok':('bad:'+expBg+'|'+bgDark+'|'+bgLight)));
    // термины (этап 5.1): переопределение в панели «Другое» доходит до подписей UI
    document.getElementById('open-other').click();
    const termInp=document.getElementById('terms-list').querySelector('input');
    termInp.value='Событие';termInp.dispatchEvent(new Event('input'));
    const termApplied=document.getElementById('t-node-editor-title').textContent;
    termInp.value='';termInp.dispatchEvent(new Event('input'));
    const termReset=document.getElementById('t-node-editor-title').textContent;
    document.getElementById('other-close').click();
    out.push('terms='+((termApplied==='Событие'&&termReset!=='Событие')?'ok':('bad:'+termApplied+'|'+termReset)));
    // пресеты (этап 5.3): встроенные шаблоны парсятся и содержат данные
    const presetLinear=document.getElementById('preset-linear-data');
    const presetBranching=document.getElementById('preset-branching-data');
    const presetReq=document.getElementById('preset-requirements-data');
    let presetOk='bad:missing-els';
    if(presetLinear&&presetBranching&&presetReq){
      try{
        const pl=JSON.parse(presetLinear.textContent);
        const pb=JSON.parse(presetBranching.textContent);
        const pr=JSON.parse(presetReq.textContent);
        // Пресеты в формате конверта: {tool,formatVersion,data:{nodes,connections,settings,terms}}
        const plNodes=(pl.data?.nodes||pl.nodes||[]).length;
        const pbNodes=(pb.data?.nodes||pb.nodes||[]).length;
        const prNodes=(pr.data?.nodes||pr.nodes||[]).length;
        const dataOk=plNodes>=3&&pbNodes>=4&&prNodes>=4;
        if(!dataOk)presetOk='bad:counts='+plNodes+','+pbNodes+','+prNodes;
        else presetOk='ok-data';
      }catch(e){presetOk='bad:parse:'+e.message;}
    }
    const presetBtns=document.getElementById('preset-empty')&&document.getElementById('preset-linear')
      &&document.getElementById('preset-branching')&&document.getElementById('preset-requirements')
      &&document.getElementById('preset-save');
    out.push('preset='+(presetOk==='ok-data'&&presetBtns?'ok':presetOk+(presetBtns?'':'+no-btns')));
    // диагностика (этап 6.1): панель открывается, кнопка присутствует в меню
    const diagBtn=document.getElementById('open-diagnostics');
    let diagOk='bad';
    if(diagBtn){
      diagBtn.click();
      const panel=document.getElementById('diagnostics-panel');
      if(panel&&panel.style.display!=='none'){
        const content=document.getElementById('diagnostics-content');
        // Заголовок «Проблемы» в шапке панели (П6 v3); контент начинается со статистики
        diagOk=content&&content.textContent.includes('Недостижимые')?'ok':'bad:no-content';
      }else{diagOk='bad:panel-hidden';}
      if(panel)panel.style.display='none';
    }else{diagOk='bad:no-btn';}
    out.push('diagnostics='+diagOk);
    // режим прохождения (этап 6.2): панель открывается, показывает welcome или текущий узел
    const wtBtn=document.getElementById('open-walkthrough');
    let wtOk='bad';
    if(wtBtn){
      wtBtn.click();
      const panel=document.getElementById('walkthrough-panel');
      if(panel&&panel.style.display!=='none'){
        const content=document.getElementById('walkthrough-content');
        const title=document.getElementById('t-walkthrough-title');
        if(title&&title.textContent.includes('прохождения')){
          // Проверяем что контент содержит либо welcome-экран, либо состояние
          const hasWelcome=content&&content.textContent.includes('Начать');
          const hasState=content&&(content.querySelector('.wt-state')||content.querySelector('.wt-welcome'));
          wtOk=(hasWelcome||hasState)?'ok':'bad:no-content';
        }else{wtOk='bad:no-title';}
      }else{wtOk='bad:panel-hidden';}
      if(panel)panel.style.display='none';
    }else{wtOk='bad:no-btn';}
    out.push('walkthrough='+wtOk);
    // CSV удалён (Проблемы7 п.4): ни импорта, ни экспорта, ни глобалов не должно быть
    let csvGone=(!window.parseCSV&&!window.buildTreeFromCSV&&!window.exportToCSV
      &&!document.getElementById('export-csv')&&!document.getElementById('import-csv'))?'ok':'bad:still-present';
    out.push('csvgone='+csvGone);
    // экспорт в форматы (этап 6.5): кнопки присутствуют и функции доступны
    const btnMermaid=document.getElementById('export-mermaid');
    const btnGraphML=document.getElementById('export-graphml');
    const btnTwine=document.getElementById('export-twine');
    const btnSvg=document.getElementById('export-svg');
    let expOk=(btnMermaid&&btnGraphML&&btnTwine&&btnSvg&&window.exportToMermaid&&window.exportToGraphML&&window.exportToTwine)?'ok':'bad';
    out.push('export='+expOk);
    // PWA (этап 7.1): манифест подключён Blob URL-ом и содержит имя/иконку/standalone
    let pwaOk='bad:no-link';
    const mLink=document.querySelector('link[rel=manifest]');
    if(mLink&&mLink.href.startsWith('blob:')){
      try{
        const mf=await fetch(mLink.href).then(r=>r.json());
        pwaOk=(mf.name&&mf.display==='standalone'&&(mf.icons||[]).length>0&&mf.start_url)?'ok':'bad:fields';
      }catch(e){pwaOk='bad:'+e.message;}
    }
    out.push('pwa='+pwaOk);
    // шаринг через URL (этап 7.2): кнопка есть, round-trip encode/decode в живой странице
    let shareOk='bad';
    try{
      const btnShare=document.getElementById('share-url');
      const probe={nodes:[{id:1,t:'Тест'}],connections:[]};
      const h=window.encodeStateToHash(probe);
      const back=window.decodeStateFromHash(h);
      const urlOk=window.buildShareUrl('https://x.y/p#old',probe)==='https://x.y/p'+h;
      shareOk=(btnShare&&h.startsWith('#s=')&&back&&back.nodes[0].t==='Тест'&&urlOk)?'ok':'bad:logic';
    }catch(e){shareOk='bad:'+e.message;}
    out.push('share='+shareOk);
    // порядок связей (Проблемы9 задача 3): клик по каждой из связей блока с 2 входящими
    // выставляет счётчик на позицию этой связи в стабильном порядке getInConnsOrdered
    let ordOk='bad';
    try{
      const t0=nodes[0];
      const nA=new Node(88001,0,0,'A',t0.chapter),nB=new Node(88002,0,0,'B',t0.chapter),nT=new Node(88003,0,0,'T',t0.chapter);
      nodes.push(nA,nB,nT);
      const c1=new Connection(t0.id,88001),c2=new Connection(t0.id,88002);
      const c3=new Connection(88001,88003),c4=new Connection(88002,88003);
      connections.push(c1,c2,c3,c4);
      autoLayout();
      const ordered=window.getInConnsOrdered(88003);
      const results=[];
      for(const c of [c4,c3]){
        const g=document.querySelector('.connection-group[data-conn-id="'+c.id+'"]')||document.querySelector('.conn-ui-group[data-conn-id="'+c.id+'"]');
        if(!g){results.push('no-el:'+c.id);continue;}
        g.dispatchEvent(new MouseEvent('click',{bubbles:true}));
        results.push(document.getElementById('conn-counter').textContent+'@'+ordered.indexOf(c));}
      ordOk=(ordered.length===2&&results[0]==='2/2@1'&&results[1]==='1/2@0')?'ok':'bad:'+JSON.stringify(results);
      nodes.splice(nodes.indexOf(nA),3);
      connections.splice(connections.indexOf(c1),4);
      autoLayout();
    }catch(e){ordOk='bad:'+e.message;}
    out.push('connorder='+ordOk);
    // изменение порядка связей (Проблемы9 задача 4): «вниз» у первой связи меняет
    // порядок в getInConnsOrdered, undo возвращает исходный порядок
    let reordOk='bad';
    try{
      const t0=nodes[0];
      const nA=new Node(88011,0,0,'A',t0.chapter),nB=new Node(88012,0,0,'B',t0.chapter),nT=new Node(88013,0,0,'T',t0.chapter);
      nodes.push(nA,nB,nT);
      const c1=new Connection(t0.id,88011),c2=new Connection(t0.id,88012);
      const c3=new Connection(88011,88013),c4=new Connection(88012,88013);
      connections.push(c1,c2,c3,c4);
      autoLayout();
      commitHistory('reord-base');
      selectedNodeId=88013;
      const before=window.getInConnsOrdered(88013).map(c=>c.id);
      window.reorderConn(before[0],+1);
      const after=window.getInConnsOrdered(88013).map(c=>c.id);
      undo();
      const restored=window.getInConnsOrdered(88013).map(c=>c.id);
      const moved=after[0]===before[1]&&after[1]===before[0];
      const undone=restored[0]===before[0]&&restored[1]===before[1];
      reordOk=(moved&&undone)?'ok':'bad:moved='+moved+',undone='+undone;
      // после undo объекты пересозданы из снимка — чистим по id, не по ссылке
      const rmN=new Set([88011,88012,88013]);
      nodes=nodes.filter(n=>!rmN.has(n.id));
      connections=connections.filter(c=>!rmN.has(c.to)&&!rmN.has(c.from));
      selectedNodeId=null;
      autoLayout();
    }catch(e){reordOk='bad:'+e.message;}
    out.push('connreorder='+reordOk);
    // горячие клавиши (Проблемы9 задача 2): Ctrl+Tab вклинивание, стрелки, Alt+1/2/3
    let hkOk='bad';
    try{
      const kd=o=>document.dispatchEvent(new KeyboardEvent('keydown',Object.assign({bubbles:true,cancelable:true},o)));
      const t0=nodes[0];
      const nX=new Node(88021,0,0,'X',t0.chapter),nY=new Node(88022,0,0,'Y',t0.chapter);
      nodes.push(nX,nY);
      const cRX=new Connection(t0.id,88021),cXY=new Connection(88021,88022);
      connections.push(cRX,cXY);
      autoLayout();
      const probs=[];
      // 2.1 Ctrl+Tab: вклинить справа от X — X→новый→Y
      selectedNodeId=88021;
      const nBefore=nodes.length;
      kd({code:'Tab',key:'Tab',ctrlKey:true});
      const midId=selectedNodeId;
      if(nodes.length!==nBefore+1)probs.push('after:count');
      if(cXY.from!==midId)probs.push('after:rewire');
      if(!connections.some(c=>c.from===88021&&c.to===midId))probs.push('after:newconn');
      // 2.1 Ctrl+Shift+Tab: вклинить слева от Y — mid→новый→Y
      selectedNodeId=88022;
      kd({code:'Tab',key:'Tab',ctrlKey:true,shiftKey:true});
      const beforeId=selectedNodeId;
      if(beforeId===88022)probs.push('before:noselect');
      if(!connections.some(c=>c.from===midId&&c.to===beforeId))probs.push('before:rewire');
      if(!connections.some(c=>c.from===beforeId&&c.to===88022))probs.push('before:newconn');
      // 2.2 стрелки: от корня вправо — выбирается какой-то блок правее
      selectedNodeId=t0.id;
      kd({code:'ArrowRight',key:'ArrowRight'});
      const rightSel=nodes.find(n=>n.id===selectedNodeId);
      if(!rightSel||rightSel.id===t0.id||rightSel.x<=t0.x)probs.push('arrow:right');
      kd({code:'ArrowLeft',key:'ArrowLeft'});
      // 2.3 Alt+1/Alt+2: добавляем вторую входящую связь к Y и проверяем счётчик
      const cAlt=new Connection(t0.id,88022);cAlt.isCustomLink=true;connections.push(cAlt);
      autoLayout();
      selectedNodeId=88022;
      const incY=window.getInConnsOrdered(88022);
      if(incY.length!==2)probs.push('alt:inc='+incY.length);
      window.showPathVariants(88022,incY[0].id);
      kd({code:'Digit1',key:'1',altKey:true});
      const ctr1=document.getElementById('conn-counter').textContent;
      kd({code:'Digit2',key:'2',altKey:true});
      const ctr2=document.getElementById('conn-counter').textContent;
      if(!(ctr1.includes('/2')&&ctr2.includes('/2')&&ctr1!==ctr2))probs.push('alt:ctr='+ctr1+','+ctr2);
      // Alt+3: создать новую связь (новый блок-ребёнок)
      const nBefore3=nodes.length;
      kd({code:'Digit3',key:'3',altKey:true});
      if(nodes.length!==nBefore3+1)probs.push('alt3:count');
      hkOk=probs.length?'bad:'+probs.join('|'):'ok';
      // очистка: убираем все тестовые блоки (созданные вклиниванием/Alt+3 — потомки области)
      const keep=new Set(nodes.slice(0,nBefore-2).map(n=>n.id));
      keep.delete(88021);keep.delete(88022);
      nodes=nodes.filter(n=>keep.has(n.id));
      connections=connections.filter(c=>keep.has(c.from)&&keep.has(c.to));
      selectedNodeId=null;
      autoLayout();
    }catch(e){hkOk='bad:'+e.message;}
    out.push('hotkeys='+hkOk);
    // производные статы (Проблемы9 задача 1): формула в схеме доезжает до initialStats,
    // редактор критериев показывает селект режима и операнды
    let drvOk='bad';
    try{
      const probs=[];
      const savedCS=chapterSettings;
      chapterSettings={'ГлаваD':{categories:[{category:'Кат',stats:[
        {id:'vd1',name:'А',type:'number',initial:{value:2,text:''}},
        {id:'vd2',name:'Б',type:'number',initial:{value:3,text:''}},
        {id:'vd3',name:'В',type:'number',initial:{value:99,text:''},
          derived:{op:'sum',operands:[{varId:'vd1',category:'Кат',stat:'А'},{varId:'vd2',category:'Кат',stat:'Б'}]}}]}]}};
      rebuildInitialStats();
      // проверяем сквозной эффект: узел в ГлаваD, связь с эффектом на А — computedStats
      // должны показать пересчитанный производный В в каждой точке
      const t0=nodes[0];
      const nD=new Node(88031,0,0,'D',
        'ГлаваD');
      nodes.push(nD);
      const cD=new Connection(t0.id,88031);
      cD.consequences=[{category:'Кат',stat:'А',value:5}];
      connections.push(cD);
      autoLayout();
      const cs=nodes.find(n=>n.id===88031).computedStats;
      // старт: А=2,Б=3,В=2+3=5 (ручное 99 игнорируется); после эффекта +5: А=7, В=7+3=10
      if(cs['Кат/А']!==7)probs.push('A='+cs['Кат/А']);
      if(cs['Кат/В']!==10)probs.push('B='+cs['Кат/В']);
      // редактор: открыть настройки на ГлаваD — строка «В» имеет режим «Формула» и 2 операнда
      document.getElementById('open-settings').click();
      const chSel=document.getElementById('settings-chapter');
      chSel.value='ГлаваD';chSel.dispatchEvent(new Event('change'));
      const rows=[...document.querySelectorAll('#settings-schema-list .st-stat-row')];
      const rowV=rows.find(r=>r.querySelector('.st-inp-name')?.value==='В');
      if(!rowV)probs.push('no-row');
      else{
        if(rowV.querySelector('.st-init-mode')?.value!=='formula')probs.push('mode='+rowV.querySelector('.st-init-mode')?.value);
        const ops=[...rowV.querySelectorAll('.st-drv-operand')].map(s=>s.value);
        if(!(ops.length===2&&ops[0]==='vd1'&&ops[1]==='vd2'))probs.push('ops='+JSON.stringify(ops));
        // сохранение из редактора не теряет derived
        document.getElementById('save-settings').click();
        const stV=chapterSettings['ГлаваD'].categories[0].stats.find(s=>s.name==='В');
        if(!stV?.derived||stV.derived.op!=='sum'||stV.derived.operands.length!==2)probs.push('save-lost');}
      const sp=document.getElementById('settings-editor');
      if(sp)sp.style.display='none';
      drvOk=probs.length?'bad:'+probs.join('|'):'ok';
      // очистка
      nodes=nodes.filter(n=>n.id!==88031);
      connections=connections.filter(c=>c.to!==88031);
      chapterSettings=savedCS;
      rebuildInitialStats();
      autoLayout();
    }catch(e){drvOk='bad:'+e.message;}
    out.push('derived='+drvOk);
    out.push('errors='+JSON.stringify(window.__errors));
    out.push('logs='+JSON.stringify(window.__logs));
    document.title='BTEST::'+out.join(';');
  }catch(err){document.title='BTEST-FAIL::'+err.message+'::'+err.stack;}
});
`;

const wrapper = fs.readFileSync(INDEX_HTML, 'utf8')
  .replace('<body>', '<body><script>window.__TEST_MODE__=true;<\/script>')
  .replace('</body>', '<script src="/__test.js"><\/script></body>');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' || p === '/index.html' || p === '/tree.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(wrapper); return; }
  if (p === '/__test.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(IN_PAGE_TEST); return; }
  fs.readFile(path.join(ROOT, p), (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--virtual-time-budget=60000', '--dump-dom', `http://127.0.0.1:${port}/`];
  execFile(CHROME, args, { maxBuffer: 64 * 1024 * 1024, timeout: 90000 }, (err, stdout) => {
    server.close();
    if (err && !stdout) { console.error('FAIL: chrome error:', err.message); process.exit(1); }
    const m = stdout.match(/<title>([^<]*)<\/title>/);
    const title = m ? m[1] : '';
    console.log(title || '(no title)');
    const ok = title.startsWith('BTEST::')
      && title.includes('panelHidden=[]')
      && title.includes('noValidShown=[]')
      && title.includes('history=ok')
      && title.includes('palette=ok')
      && title.includes('terms=ok')
      && title.includes('preset=ok')
      && title.includes('diagnostics=ok')
      && title.includes('walkthrough=ok')
      && title.includes('csvgone=ok')
      && title.includes('export=ok')
      && title.includes('pwa=ok')
      && title.includes('share=ok')
      && title.includes('connorder=ok')
      && title.includes('connreorder=ok')
      && title.includes('hotkeys=ok')
      && title.includes('derived=ok')
      && title.includes('errors=[]');
    console.log(ok ? 'PASS' : 'FAIL');
    process.exit(ok ? 0 : 1);
  });
});
