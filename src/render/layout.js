// src/render/layout.js — autoLayout: расчёт позиций узлов, размеров связей
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {rebuildIndexes,getNode,getOutConns,getInConns,recalcAllStats} from '../model/livegraph.js';
import {formatRequirements} from '../model/stats.js';
import {getWrappedLines} from '../ui/dom.js';
import {measureFields} from '../ui/nodefields.js';

export function generateId(){return Math.max(0,...S.nodes.map(n=>parseInt(n.id)||0))+1;}

export function calcNodeDimensions(node){
  // Мемоизация: пересчёт только если содержимое или флаги отображения изменились
  const dimKey=(S.allSpoilersVisible?1:0)+''+(S.achsHidden?1:0)+''+(S.allReqsVisible?1:0)+''+(S.uiHideTop?1:0)+'|'+node.title+'|'+node.chapter+'|'+(node.showDescription?node.description:'')+'|'+(node.isSpoiler?1:0)+'|'+JSON.stringify(node.achievements||[]);
  if(node._dimKey===dimKey)return;
  node._dimKey=dimKey;
  node.width=320;let y=S.uiHideTop?8:46;
  if (node.isSpoiler&&!S.allSpoilersVisible){
    node.titleLines=[t('spoilerTitle')];node.descLines=[];node.achLines=[];
    node.height=y+32;return;}
  node.titleLines=getWrappedLines(node.title,28);
  y+=node.titleLines.length*20+8;
  node.chapterLines=getWrappedLines(node.chapter,36);
  y+=node.chapterLines.length*16+16;
  node.descLines=[];
  if (node.showDescription&&node.description){node.descLines=getWrappedLines(node.description,40);y+=node.descLines.length*16+10;}
  // Подключаемые поля узла (этап 5.4): каждое поле добавляет свою высоту
  y=measureFields(node,y);
  node.height=y+12;}

// Connection anchors historically target the center of the visible body below
// the 46px header. When B6 hides that header completely, the physical card
// itself becomes the body, so anchors must use its true vertical center.
export function getNodeConnectionAnchorY(node){
  const h=Math.max(Number(node?.height)||0,S.uiHideTop?1:46);
  return S.uiHideTop?Number(node?.y||0)+h/2:Number(node?.y||0)+46+(h-46)/2;
}

export function estimateConnContentWidth(c,wrappedDescriptionLines=null){
  const label=c.label1||'Вариант';
  const hasDescription=!!String(c.description||'').trim();
  // Две кнопки справа (описание + эффекты) резервируются только когда описание есть.
  let w=Math.max(label.length*8.4,80)+(hasDescription?88:56);
  if(c.showDescription&&hasDescription){
    const lines=wrappedDescriptionLines||getWrappedLines(String(c.description),42);
    lines.forEach(line=>{w=Math.max(w,line.length*7+34);});}
  if(S.allReqsVisible&&c.requirements&&c.requirements.length){
    const reqText='[Требования: '+formatRequirements(c.requirements)+']';
    w=Math.max(w,reqText.length*6.9+28);}
  if((c.showStats||S.showAllStats)&&c.consequences&&c.consequences.length){
    let statsW=180;
    c.consequences.forEach(e=>{
      if(!e)return;
      if(e.text&&String(e.text).trim())statsW=Math.max(statsW,(`${e.stat||''}:${e.text}`).length*7+30);
      if(e.value!==undefined&&e.value!==null&&e.value!==''&&e.value!==0)
        statsW=Math.max(statsW,(`${e.stat||''}:${(e.value>0?'+':'')+e.value}`).length*7+30);});
    w=Math.max(w,statsW);}
  return w;}

export function estimateConnLabelWidth(c){
  const w=estimateConnContentWidth(c);
  const elbowPad=w>200?110:85;
  return w+elbowPad;}

export function estimateConnUiMetrics(c){
  // Одна общая метрика используется и layout, и SVG: описание, эффекты и
  // соседние плашки резервируют идентичную высоту.
  const mKey=(S.allReqsVisible?1:0)+''+(S.showAllStats?1:0)+''+(c.showStats?1:0)+''+(c.showDescription?1:0)+'|'+(c.label1||'')+'|'+(c.description||'')+'|'+JSON.stringify(c.requirements||[])+'|'+JSON.stringify(c.consequences||[]);
  if(c._mKey===mKey&&c._mVal)return c._mVal;
  const cached=c._mCache&&c._mCache.get(mKey);
  if(cached){c._mKey=mKey;c._mVal=cached;return cached;}
  let validEffs=[],groupedStats={};
  if(c.consequences&&c.consequences.length){
    validEffs=c.consequences.filter(e=>e&&((e.text&&String(e.text).trim()!=='')||(e.value!==undefined&&e.value!==null&&e.value!=='')));
    validEffs.forEach(e=>{if(!groupedStats[e.category])groupedStats[e.category]=[];groupedStats[e.category].push(e);});}
  const showReq=S.allReqsVisible&&c.requirements&&c.requirements.length;
  const topOffset=showReq?-56:-18;
  const descriptionLines=(c.showDescription&&String(c.description||'').trim())?getWrappedLines(String(c.description),42):[];
  const descriptionTop=22;
  const descriptionHeight=descriptionLines.length?descriptionLines.length*15+24:0;
  const statsVisible=(c.showStats||S.showAllStats)&&validEffs.length;
  const statsTop=descriptionTop+descriptionHeight+(descriptionHeight&&statsVisible?8:0);
  let bottomOffset=descriptionHeight?descriptionTop+descriptionHeight:18;
  if(statsVisible){
    let sY=statsTop+16;
    Object.keys(groupedStats).forEach(cat=>{
      sY+=20;
      groupedStats[cat].forEach(e=>{
        const ht=e.text&&String(e.text).trim()!=='';
        const hn=e.value!==undefined&&e.value!==null&&e.value!==''&&e.value!==0;
        if(ht)sY+=16;if(hn)sY+=16;if(!ht&&!hn)sY+=16;});
      sY+=4;});
    bottomOffset=sY;}
  c._mKey=mKey;
  c._mVal={topOffset,bottomOffset,uiHeight:bottomOffset-topOffset,uiWidth:estimateConnContentWidth(c,descriptionLines),validEffs,groupedStats,descriptionLines,descriptionTop,descriptionHeight,statsTop};
  if(!c._mCache)c._mCache=new Map();
  c._mCache.set(mKey,c._mVal);
  if(c._mCache.size>4)c._mCache.delete(c._mCache.keys().next().value);
  return c._mVal;}

export function estimatePairLayoutStackHeight(conns){
  if(!conns||!conns.length)return 0;
  // STACK_GAP синхронен с render/svg.js (там фиксировано 20): резерв места не должен
  // быть меньше того, что реально рисуется, иначе стопки соседних связей налезают
  const STACK_GAP=20;
  let h=0;
  conns.forEach(c=>{
    const m=estimateConnUiMetrics(c);
    // Высота элемента = bottomOffset − topOffset (Проблемы8 п.2 / инвариант 14а):
    // topOffset при видимом чипе требований = −56, а не −18 — иначе резерв занижен
    // на 38px на связь и веер к разным блокам (31→32/33/34) перекрывает сам себя
    h+=m.bottomOffset-m.topOffset;});
  return h+STACK_GAP*Math.max(0,conns.length-1);}

export function estimatePairCorridorWidth(conns){
  if(!conns||!conns.length)return 120;
  let w=0;
  conns.forEach(c=>{w=Math.max(w,estimateConnLabelWidth(c));});
  w+=110;
  if(conns.length>1){
    const n=conns.length;
    w+=Math.min(n-1,8)*24+30;}
  return Math.max(w,130);}

function expandVerticalForConnStacks(){
  const BUNDLE_GAP=22;
  const midY=n=>getNodeConnectionAnchorY(n);
  const nodeBot=n=>n.y+Math.max(n.height||46,46);
  const pairMap=new Map();
  for(let i=0;i<S.connections.length;i++){
    const conn=S.connections[i];
    const fr=getNode(conn.from),to=getNode(conn.to);
    if(!fr||!to)continue;
    if(S.collapsedChapters.has(fr.chapter)||S.collapsedChapters.has(to.chapter))continue;
    const key=conn.from+'->'+conn.to;
    let p=pairMap.get(key);
    if(!p){p={fromId:conn.from,toId:conn.to,conns:[]};pairMap.set(key,p);}
    p.conns.push(conn);}
  if(!pairMap.size)return;
  const treeChildren=S.treeChildrenMap;
  const shiftTreeSubtree=(rootId,dy)=>{
    if(dy<=0.5)return false;
    const stack=[rootId];
    const seen=new Set();
    let hit=false;
    while(stack.length){
      const id=stack.pop();
      if(seen.has(id))continue;
      seen.add(id);
      const n=getNode(id);
      if(n){n.y+=dy;hit=true;}
      const kids=treeChildren.get(id);
      if(kids)for(let k=0;k<kids.length;k++)stack.push(kids[k]);}
    return hit;};
  for(let pass=0;pass<8;pass++){
    let moved=false;
    const bundles=[];
    pairMap.forEach(p=>{
      const from=getNode(p.fromId),to=getNode(p.toId);
      if(!from||!to)return;
      const stackH=estimatePairLayoutStackHeight(p.conns);
      const needsRoom=p.conns.length>1||stackH>38;
      const idealMid=(midY(from)+midY(to))/2;
      bundles.push({
        from,to,conns:p.conns,stackH,needsRoom,idealMid,
        stackTop:idealMid-stackH/2,
        stackBot:idealMid+stackH/2});});
    const byFrom=new Map();
    bundles.forEach(b=>{
      if(!byFrom.has(b.from.id))byFrom.set(b.from.id,[]);
      byFrom.get(b.from.id).push(b);});
    byFrom.forEach(list=>{
      if(list.length<=1)return;
      list.sort((a,b)=>a.to.y-b.to.y||a.to.id-b.to.id);
      let cursorBot=-Infinity;
      list.forEach((b,i)=>{
        const im=(midY(b.from)+midY(b.to))/2;
        const st=im-b.stackH/2;
        const clearTop=b.needsRoom?Math.min(b.to.y,st):b.to.y;
        if(i>0&&clearTop<cursorBot+BUNDLE_GAP){
          const dy=cursorBot+BUNDLE_GAP-clearTop;
          if(shiftTreeSubtree(b.to.id,dy))moved=true;}
        const im2=(midY(b.from)+midY(b.to))/2;
        const sb2=im2+b.stackH/2;
        // Переработка стрелок (Проблемы6): cursorBot БЕЗ subtreeBottom — на «ромбах»
        // (общий потомок у двух веток) низ чужого поддерева включал уже сдвинутые
        // узлы, и каждый проход двигал ветки всё дальше (раскладка разлеталась на
        // тысячи px при раскрытых эффектах). Поддеревья разводит fixSiblingGaps.
        if(b.needsRoom){
          cursorBot=Math.max(cursorBot,sb2,nodeBot(b.to));}else{
          cursorBot=Math.max(cursorBot,im2+24,nodeBot(b.to));}});});
    bundles.forEach(b=>{
      if(!b.needsRoom)return;
      const kids=treeChildren.get(b.to.id)||[];
      if(!kids.length)return;
      const im=(midY(b.from)+midY(b.to))/2;
      const stackTop=im-b.stackH/2;
      const stackBot=im+b.stackH/2;
      const sorted=[...kids].map(id=>getNode(id)).filter(Boolean).sort((a,c)=>a.y-c.y||a.id-c.id);
      sorted.forEach(kid=>{
        const kBot=nodeBot(kid);
        if(kid.y<stackBot+12&&kBot>stackTop-8){
          const dy=stackBot+18-kid.y;
          if(dy>0.5&&shiftTreeSubtree(kid.id,dy))moved=true;}});});
    if(!moved)break;}}

function alignSingleChildChains(){
  const byParent=S.treeChildrenMap;
  const shiftSubtree=(rootId,dy)=>{
    if(!dy)return;
    const stack=[rootId],seen=new Set();
    while(stack.length){
      const id=stack.pop();
      if(seen.has(id))continue;
      seen.add(id);
      const n=getNode(id);
      if(n)n.y+=dy;
      const kids=byParent.get(id);
      if(kids)for(let k=0;k<kids.length;k++)stack.push(kids[k]);}};
  for(let pass=0;pass<4;pass++){
    let changed=false;
    byParent.forEach((kids,pid)=>{
      const parent=getNode(pid);
      if(!parent)return;
      // П9.3 п.2: единственный ОСНОВНОЙ (не-sp) ребёнок выравнивается по линии
      // родителя, даже если рядом есть sp-сиблинги (их стек строит limitSpLift).
      // Иначе fixSiblingGaps, отцентрировав такого ребёнка по ЕГО детям,
      // уводил его с линии родителя навсегда (last3: 75 повисал выше 72,
      // тогда как 63 при 61 стоит на линии — у него нет тянущих вверх детей).
      const ks=kids.map(id=>getNode(id)).filter(Boolean);
      const mains=ks.filter(n=>!n.sp);
      let child=null;
      if(mains.length===1)child=mains[0];
      else if(ks.length===1)child=ks[0]; // единственный sp-ребёнок — как раньше (инвариант 16)
      if(!child)return;
      const targetY=parent.y+(parent.height-child.height)/2;
      const dy=targetY-child.y;
      if(Math.abs(dy)>0.5){
        shiftSubtree(child.id,dy);
        changed=true;}});
    if(!changed)break;}}

function fixSiblingGaps(){
  const MIN_GAP=72;
  const byParent=S.treeChildrenMap;
  function shiftSubtree(rootId,dy){
    if(!dy)return;
    const stack=[rootId],seen=new Set();
    while(stack.length){
      const id=stack.pop();
      if(seen.has(id))continue;
      seen.add(id);
      const n=getNode(id);
      if(n)n.y+=dy;
      const kids=byParent.get(id);
      if(kids)for(let k=0;k<kids.length;k++)stack.push(kids[k]);}}
  let changed=true,guard=0;
  while(changed&&guard++<80){
    changed=false;
    byParent.forEach((kids,pid)=>{
      if(kids.length<2)return;
      const parent=getNode(pid);
      if(!parent)return;
      // Проблемы9.2 п.3: зазоры выравниваем только между ОСНОВНЫМИ детьми.
      // Раньше sp-дети входили в цепочку (sp-first) и выталкивали основного
      // ребёнка вниз под весь sp-стек (last3: ID89 → ID85 проседал на 378px);
      // вертикальный стек sp-блоков строит limitSpLift, здесь они не участвуют.
      const ordered=kids.map(id=>getNode(id)).filter(Boolean).filter(n=>!n.sp).sort((a,b)=>a.y-b.y||a.id-b.id);
      for(let i=1;i<ordered.length;i++){
        const prev=ordered[i-1],cur=ordered[i];
        const gap=cur.y-(prev.y+prev.height);
        if(gap<MIN_GAP){
          shiftSubtree(cur.id,MIN_GAP-gap);
          changed=true;}}
      const ord2=kids.map(id=>getNode(id)).filter(Boolean).sort((a,b)=>(a.sp?0:1)-(b.sp?0:1)||a.y-b.y||a.id-b.id);
      // Центрируем по основным детям (не-sp), чтобы sp-события оставались выше линии (Проблемы8 п.3)
      const mains=ord2.filter(n=>!n.sp),anch=mains.length?mains:ord2;
      const top=anch[0].y,bot=anch[anch.length-1].y+anch[anch.length-1].height;
      parent.y=(top+bot)/2-parent.height/2;});}}

// Переработка стрелок (Проблемы6, кр.8): глобальное разрешение пересечений
// узлов ОДНОЙ колонки из РАЗНЫХ поддеревьев (fixSiblingGaps работает только
// внутри одного родителя — «ромбы» и связи через колонку могли наложить блоки).
// Узел сдвигается вниз вместе со своим поддеревом; несколько проходов до стабильности.
function resolveLevelOverlaps(){
  const MIN_GAP=48;
  const byParent=S.treeChildrenMap;
  const shiftSubtree=(rootId,dy)=>{
    const stack=[rootId],seen=new Set();
    while(stack.length){
      const id=stack.pop();
      if(seen.has(id))continue;
      seen.add(id);
      const n=getNode(id);
      if(n)n.y+=dy;
      const kids=byParent.get(id);
      if(kids)for(let k=0;k<kids.length;k++)stack.push(kids[k]);}};
  for(let pass=0;pass<6;pass++){
    let moved=false;
    const byLevel=new Map();
    S.nodes.forEach(n=>{
      const l=n.level||0;
      if(!byLevel.has(l))byLevel.set(l,[]);
      byLevel.get(l).push(n);});
    byLevel.forEach(list=>{
      if(list.length<2)return;
      list.sort((a,b)=>a.y-b.y||a.id-b.id);
      for(let i=1;i<list.length;i++){
        const prev=list[i-1],cur=list[i];
        if(prev.chapter!==cur.chapter)continue; // главы разводит doChSep
        const gap=cur.y-(prev.y+prev.height);
        if(gap<MIN_GAP){
          shiftSubtree(cur.id,MIN_GAP-gap);
          moved=true;}}});
    if(!moved)break;}}

// Проблемы9 з.6.5: второстепенные события поднимаются над линией родителя
// (инвариант 16), но в assignY они занимают верх полосы ВСЕГО поддерева — при
// высоких основных ветках sp-блок «улетал» на тысячи px выше родителя.
// Подтягиваем sp-детей вниз: стек НАД родителем с фиксированным зазором,
// снизу вверх. Только вниз (dy>0) — выше их уже поднял assignY, и трогать
// правило «sp выше линии» не нужно. Единственный sp-ребёнок без основных
// сиблингов не трогается (центрируется как обычно — инвариант 16).
function limitSpLift(){
  const SP_LIFT_GAP=40;   // зазор между низом нижнего sp и верхом якоря
  const SP_STACK_GAP=28;  // зазор между sp-блоками в стеке
  const byParent=S.treeChildrenMap;
  const shiftSubtree=(rootId,dy)=>{
    const stack=[rootId],seen=new Set();
    while(stack.length){
      const id=stack.pop();
      if(seen.has(id))continue;
      seen.add(id);
      const n=getNode(id);
      if(n)n.y+=dy;
      const kids=byParent.get(id);
      if(kids)for(let k=0;k<kids.length;k++)stack.push(kids[k]);}};
  // Проблемы9.2 п.1: место в стеке = max(высота блока, высота стопки входящих
  // связей) — иначе связи с чипами требований (31→33/34 на last3) наезжают друг
  // на друга: стопка из 3 связей с требованиями ~220px, а блок всего ~100px.
  const spRowHeight=n=>{
    let h=n.height;
    const inn=getInConns(n.id);
    const byFrom=new Map();
    for(let i=0;i<inn.length;i++){
      const c=inn[i];
      let arr=byFrom.get(c.from);
      if(!arr){arr=[];byFrom.set(c.from,arr);}
      arr.push(c);}
    byFrom.forEach(conns=>{h=Math.max(h,estimatePairLayoutStackHeight(conns));});
    return h;};
  byParent.forEach((kids,pid)=>{
    const parent=getNode(pid);
    if(!parent)return;
    const ks=kids.map(id=>getNode(id)).filter(Boolean);
    const sps=ks.filter(n=>n.sp),mains=ks.filter(n=>!n.sp);
    if(!sps.length||!mains.length)return;
    // Якорь — верх родителя ИЛИ верхний основной сиблинг (что выше): стек sp
    // не должен налезть на основные ветки того же родителя
    let bottom=Math.min(parent.y,...mains.map(m=>m.y))-SP_LIFT_GAP;
    sps.sort((a,b)=>b.y-a.y); // снизу вверх
    sps.forEach(n=>{
      const rowH=spRowHeight(n);
      // Блок центрируется в своей полосе rowH (стопка связей растёт от середины)
      const targetY=bottom-rowH+(rowH-n.height)/2;
      const dy=targetY-n.y;
      if(dy>0.5)shiftSubtree(n.id,dy);
      bottom=n.y-(rowH-n.height)/2-SP_STACK_GAP;});});}

// Проблемы9.2 п.3: сжатие ИЗБЫТОЧНЫХ зазоров между поддеревьями сиблингов.
// assignY центрирует ребёнка в полосе высотой subtreeHeight — оценка сверху;
// у «плоских» цепочек (77→78→…→85 на last3) полоса почти пуста, и сосед (76)
// повисает на тысячи px выше. fixSiblingGaps только РАЗДВИГАЕТ узкие зазоры —
// этот проход, наоборот, подтягивает поддеревья ближе, оставляя место под
// стопки связей пары (estimatePairLayoutStackHeight — та же оценка, что резервирует expand).
function compactSiblingGaps(){
  const MIN_GAP=72;
  const byParent=S.treeChildrenMap;
  const shiftSubtree=(rootId,dy)=>{
    const stack=[rootId],seen=new Set();
    while(stack.length){
      const id=stack.pop();
      if(seen.has(id))continue;
      seen.add(id);
      const n=getNode(id);
      if(n)n.y+=dy;
      const kids=byParent.get(id);
      if(kids)for(let k=0;k<kids.length;k++)stack.push(kids[k]);}};
  const subtreeExtent=rootId=>{
    let top=Infinity,bot=-Infinity;
    const stack=[rootId],seen=new Set();
    while(stack.length){
      const id=stack.pop();
      if(seen.has(id))continue;
      seen.add(id);
      const n=getNode(id);
      if(n){top=Math.min(top,n.y);bot=Math.max(bot,n.y+n.height);}
      const kids=byParent.get(id);
      if(kids)for(let k=0;k<kids.length;k++)stack.push(kids[k]);}
    return{top,bot};};
  const pairStackH=(pid,cid)=>{
    const out=getOutConns(pid),conns=[];
    for(let i=0;i<out.length;i++)if(out[i].to===cid)conns.push(out[i]);
    return conns.length?estimatePairLayoutStackHeight(conns):0;};
  for(let pass=0;pass<4;pass++){
    let changed=false;
    byParent.forEach((kids,pid)=>{
      const mains=kids.map(id=>getNode(id)).filter(n=>n&&!n.sp).sort((a,b)=>a.y-b.y||a.id-b.id);
      if(mains.length<2)return;
      for(let i=1;i<mains.length;i++){
        const prev=mains[i-1],cur=mains[i];
        const pe=subtreeExtent(prev.id),ce=subtreeExtent(cur.id);
        const gap=ce.top-pe.bot;
        // Зазор должен вмещать стопки связей обеих пар (растут от середины линии
        // родитель→ребёнок, т.е. заходят в зазор примерно наполовину каждая)
        const need=Math.max(MIN_GAP,pairStackH(pid,prev.id)/2+pairStackH(pid,cur.id)/2+24);
        if(gap>need+1){
          shiftSubtree(cur.id,-(gap-need));
          changed=true;}}});
    if(!changed)break;}}

export function autoLayout(){
  rebuildIndexes(); // структура могла измениться — обновляем O(1)-индексы один раз
  const childrenMap=new Map();
  for(let i=0;i<S.connections.length;i++){
    const c=S.connections[i];
    if (c.isCustomLink)continue;
    let arr=childrenMap.get(c.from);
    if(!arr){arr=[];childrenMap.set(c.from,arr);}
    arr.push(c.to);}
  const BASE_GAP=68;
  const STACK_THRESHOLD=42;
  const stackExtraAfterChild=(parentId,childId)=>{
    const out=getOutConns(parentId);
    const conns=[];
    for(let i=0;i<out.length;i++)if(out[i].to===childId)conns.push(out[i]);
    if (!conns.length)return 0;
    const stackH=estimatePairLayoutStackHeight(conns);
    const isHeavy=conns.length >1 ||stackH >STACK_THRESHOLD;
    return isHeavy ?Math.max(BASE_GAP,Math.floor(stackH *0.42)):BASE_GAP;};
  const recalcAllNodeSizes=()=>S.nodes.forEach(n=>calcNodeDimensions(n));
  function dfsH(nodeId,level=0){
    const node=getNode(nodeId);
    if (!node)return 0;
    node.level=level;
    calcNodeDimensions(node);
    const ch=(childrenMap.get(nodeId)||[]).slice().sort((a,b)=>{
      const sa=getNode(a)?.sp?0:1,sb=getNode(b)?.sp?0:1;
      return sa-sb||a-b;});
    if(!ch.length){
      node.subtreeHeight=node.height+70;
      return node.subtreeHeight;}
    let total=0,gaps=0;
    ch.forEach((cid,i)=>{
      total+=dfsH(cid,level+1);
      if(i<ch.length-1){
        gaps+=BASE_GAP+stackExtraAfterChild(nodeId,cid);}});
    node.subtreeHeight=Math.max(total+gaps,node.height+110);
    return node.subtreeHeight;}
  const roots=[];
  for(let i=0;i<S.nodes.length;i++){
    const inn=getInConns(S.nodes[i].id);
    let hasTreeIn=false;
    for(let j=0;j<inn.length;j++)if(!inn[j].isCustomLink){hasTreeIn=true;break;}
    if(!hasTreeIn)roots.push(S.nodes[i]);}
  const rootList=roots.length?roots:S.nodes.length?[S.nodes[0]]:[];
  function assignY(nodeId,startY){
    const node=getNode(nodeId);
    if(!node)return;
    const ch=(childrenMap.get(nodeId)||[]).slice().sort((a,b)=>{
      const sa=getNode(a)?.sp?0:1,sb=getNode(b)?.sp?0:1;
      return sa-sb||a-b;});
    if(!ch.length){
      node.y=startY+(node.subtreeHeight-node.height)/2;
      return;}
    let cur=startY;
    ch.forEach((cid,i)=>{
      assignY(cid,cur);
      const child=getNode(cid);
      const extra=i<ch.length-1?stackExtraAfterChild(nodeId,cid):0;
      cur+=child.subtreeHeight+BASE_GAP+extra;});
    // Второстепенные события (sp) выносятся ВВЕРХ над основной линией (Проблемы8 п.3):
    // родитель центрируется по основным (не-sp) детям, а sp-ветки плавают выше —
    // так к ним можно тянуть связи от более ранних блоков, не пересекая основную линию.
    const mains=ch.map(id=>getNode(id)).filter(n=>n&&!n.sp);
    const anchor=mains.length?mains:ch.map(id=>getNode(id)).filter(Boolean);
    const first=anchor[0];
    const last=anchor[anchor.length-1];
    node.y=(first.y+last.y+last.height-node.height)/2;}
  let accumY=160;
  rootList.forEach(r=>{
    if(!r)return;
    dfsH(r.id,0);
    assignY(r.id,accumY);
    accumY+=r.subtreeHeight+60;});
  S.nodes.forEach(n=>{
    if(n.level===undefined)n.level=0;});
  let changed=true,si=0;
  while(changed&&si++<40){
    changed=false;
    for(let i=0;i<S.connections.length;i++){
      const c=S.connections[i];
      if(c.isCustomLink)continue;
      const fn=getNode(c.from);
      const tn=getNode(c.to);
      if(!fn||!tn)continue;
      if((fn.level||0)>=(tn.level||0)){
        tn.level=(fn.level||0)+1;
        changed=true;}}}
  for(let i=0;i<S.connections.length;i++){
    const c=S.connections[i];
    if(c.isCustomLink)continue;
    const fn=getNode(c.from);
    const tn=getNode(c.to);
    if(!fn||!tn)continue;
    if(fn.level===tn.level){
      tn.level=fn.level+1;}}
  let vfix=true,vsi=0;
  while(vfix&&vsi++<30){
    vfix=false;
    for(let i=0;i<S.connections.length;i++){
      const c=S.connections[i];
      if(c.isCustomLink)continue;
      const fn=getNode(c.from);
      const tn=getNode(c.to);
      if(!fn||!tn||fn.id===tn.id)continue;
      if((tn.level||0)<=(fn.level||0)){
        tn.level=(fn.level||0)+1;
        vfix=true;}}}
  /* П6 v2 (сценарий 9.1): пользовательская связь («Связать») тоже уводит цель
     в следующую колонку — стрелка становится обычной короткой, а не зигзагом.
     Продвигаем ТОЛЬКО если от цели нет пути обратно к источнику: обратная
     ссылка (Е→А) — намеренная отсылка назад, она уровни менять не должна. */
  {
    const allAdj=new Map();
    S.connections.forEach(c=>{
      if(c.from===c.to)return;
      if(!allAdj.has(c.from))allAdj.set(c.from,[]);
      allAdj.get(c.from).push(c.to);});
    const reaches=(a,b)=>{
      const stack=[a],seen=new Set();
      while(stack.length){
        const id=stack.pop();
        if(id===b)return true;
        if(seen.has(id))continue;
        seen.add(id);
        const nx=allAdj.get(id);
        if(nx)for(let k=0;k<nx.length;k++)stack.push(nx[k]);}
      return false;};
    // Проблемы9 з.6.3: достижимость не меняется в ходе релаксации — кэшируем
    // по паре, иначе каждый проход платит BFS за каждую custom-связь заново
    const backReach=new Map();
    const canReachBack=c=>{
      const k=c.from+'>'+c.to;
      let v=backReach.get(k);
      if(v===undefined){v=reaches(c.to,c.from);backReach.set(k,v);}
      return v;};
    /* Проблемы9 з.6.3 (last3.json: 97→98 не распрямлялась): жёсткий лимит 12
       проходов обрывал релаксацию до сходимости — на графах с десятками
       custom-связей каскад продвижений длиннее (уровень цели поднимает уровни
       её потомков, те — уровни целей следующих custom-связей и т.д.).
       Лимит масштабируется от числа узлов: релаксация монотонна (уровни
       только растут, ограничены сверху числом узлов) — сходимость гарантирована. */
    const passLimit=S.nodes.length+12;
    let cfix=true,csi=0;
    while(cfix&&csi++<passLimit){
      cfix=false;
      for(let i=0;i<S.connections.length;i++){
        const c=S.connections[i];
        if(!c.isCustomLink)continue;
        const fn=getNode(c.from),tn=getNode(c.to);
        if(!fn||!tn||fn.id===tn.id)continue;
        if((tn.level||0)<=(fn.level||0)&&!canReachBack(c)){
          tn.level=(fn.level||0)+1;
          cfix=true;}}
      if(cfix){
        // продвинутая цель тянет своих потомков по дереву дальше
        let rf=true,ri=0;
        while(rf&&ri++<30){
          rf=false;
          for(let i=0;i<S.connections.length;i++){
            const c=S.connections[i];
            if(c.isCustomLink)continue;
            const fn=getNode(c.from),tn=getNode(c.to);
            if(!fn||!tn||fn.id===tn.id)continue;
            if((tn.level||0)<=(fn.level||0)){
              tn.level=(fn.level||0)+1;
              rf=true;}}}}}}
  const maxLW={};
  const pairForWidth=new Map();
  for(let i=0;i<S.connections.length;i++){
    const c=S.connections[i];
    const fn=getNode(c.from);
    const tn=getNode(c.to);
    if(!fn||!tn)continue;
    const fl=fn.level||0,tl=tn.level||0;
    const lw=estimateConnLabelWidth(c);
    if(tl>fl){
      const span=tl-fl;
      const perGap=lw/span;
      for(let l=fl;l<tl;l++)maxLW[l]=Math.max(maxLW[l]||0,perGap);
      if(span===1)maxLW[fl]=Math.max(maxLW[fl]||0,lw);}
    const pk=c.from+'->'+c.to;
    let pw=pairForWidth.get(pk);
    if(!pw){pw={fn,tn,conns:[]};pairForWidth.set(pk,pw);}
    pw.conns.push(c);}
  pairForWidth.forEach(({fn,tn,conns})=>{
    if(conns.length<2)return;
    const fl=fn.level||0,tl=tn.level||0;
    if(tl<=fl)return;
    const corridor=estimatePairCorridorWidth(conns);
    maxLW[fl]=Math.max(maxLW[fl]||0,corridor);});
  const NODE_W=320,SIDE_PAD=120;
  const levelX={0:180};
  const maxLvl=Math.max(0,...S.nodes.map(n=>n.level||0));
  for(let l=0;l<=maxLvl;l++){
    const labelNeed=Math.max(maxLW[l]||85,85);
    levelX[l+1]=levelX[l]+NODE_W+labelNeed+SIDE_PAD*2;}
  S.nodes.forEach(n=>{
    n.x=levelX[n.level||0];
    n.width=NODE_W;});
  const chaptersArr=[...new Set(S.nodes.map(n=>n.chapter))];
  const getChYRange=ch=>{
    let mi=Infinity,mx=-Infinity,found=false;
    for(let i=0;i<S.nodes.length;i++){
      const n=S.nodes[i];
      if(n.chapter!==ch)continue;
      found=true;
      if(n.y<mi)mi=n.y;
      if(n.y+n.height>mx)mx=n.y+n.height;}
    if(!found)return{min:0,max:0};
    for(let i=0;i<S.connections.length;i++){
      const c=S.connections[i];
      const fr=getNode(c.from),to=getNode(c.to);
      if(!fr||!to)continue;
      if(fr.chapter!==ch||to.chapter!==ch)continue;
      const frMid=getNodeConnectionAnchorY(fr);
      const toMid=getNodeConnectionAnchorY(to);
      const labelY=(frMid+toMid)/2;
      if(labelY-80<mi)mi=labelY-80;
      if(labelY+80>mx)mx=labelY+80;}
    return{min:mi,max:mx};};
  const doChSep=()=>{
    // Проблемы9 з.6.4 (last3.json): раньше главы выстраивались строгим вертикальным
    // каскадом — каждая ниже max ВСЕХ предыдущих, даже когда главы вообще не
    // пересекаются по X (идут слева направо по уровням). На 5 главах это давало
    // суммарную высоту всех глав (глава 3 падала на 8000px ниже своего родителя
    // ID36). Разводим по Y только главы, чьи X-диапазоны пересекаются — только
    // тогда их рамки могут наехать друг на друга.
    const getChXRange=ch=>{
      let mi=Infinity,mx=-Infinity;
      for(let i=0;i<S.nodes.length;i++){
        const n=S.nodes[i];
        if(n.chapter!==ch)continue;
        if(n.x<mi)mi=n.x;
        if(n.x+n.width>mx)mx=n.x+n.width;}
      return{min:mi,max:mx};};
    const chObs2=chaptersArr.map(ch=>({name:ch,range:getChYRange(ch),xr:getChXRange(ch)})).filter(c=>c.range.max>c.range.min);
    chObs2.sort((a,b)=>a.range.min-b.range.min);
    const X_MARGIN=60; // рамки глав рисуются с небольшим отступом от блоков
    const xOverlap=(a,b)=>a.xr.min-X_MARGIN<b.xr.max+X_MARGIN&&b.xr.min-X_MARGIN<a.xr.max+X_MARGIN;
    for(let i=0;i<chObs2.length;i++){
      let cr=getChYRange(chObs2[i].name),mpb=-Infinity;
      for(let j=0;j<i;j++){
        if(!xOverlap(chObs2[i],chObs2[j]))continue;
        const pr=getChYRange(chObs2[j].name);
        if(pr.max>mpb)mpb=pr.max;}
      if(mpb!==-Infinity&&cr.min<mpb+290){
        const d=mpb+290-cr.min;
        S.nodes.forEach(n=>{
          if(n.chapter===chObs2[i].name)n.y+=d;});}}};
  doChSep();
  recalcAllNodeSizes();
  expandVerticalForConnStacks();
  alignSingleChildChains();
  fixSiblingGaps();
  alignSingleChildChains();
  fixSiblingGaps();
  resolveLevelOverlaps(); // кр.8: блоки одной колонки из разных поддеревьев не накладываются
  limitSpLift(); // з.6.5: sp-блоки не «улетают» — компактный стек над линией родителя.
  // ПОРЯДОК ВАЖЕН (П9.2 п.3): сначала прижать sp-стеки — иначе поддеревья
  // сиблингов растянуты «улетевшими» sp-потомками и compactSiblingGaps не видит пустот
  compactSiblingGaps(); // П9.2 п.3: сжать пустоты между «плоскими» поддеревьями сиблингов
  fixSiblingGaps(); // после сжатия — восстановить минимальные зазоры и центрирование родителей
  alignSingleChildChains(); // выровнять цепочки единственных детей (84→85), сбитые сжатием
  limitSpLift(); // повторно: сжатие могло сдвинуть якоря sp-стеков
  // Внутренний резерв 290 px сохраняет принятый контракт межглавной раскладки.
  // Последний расчёт размеров должен предшествовать разведению рамок: иначе
  // выросшая после раскладки глава снова заходила на следующую.
  recalcAllNodeSizes();
  doChSep();
  recalcAllStats();
  S.fx.render();}
