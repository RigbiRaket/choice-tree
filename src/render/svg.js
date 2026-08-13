// src/render/svg.js — SVG-рендеринг графа: render, renderChapterFrames, renderConnections, renderNodes
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {getNode,getInConns,getInConnsOrdered,getOutConns} from '../model/livegraph.js';
import {svgEl,measureText,getWrappedLines} from '../ui/dom.js';
import {viewport} from '../ui/dom.js';
import {getChapterColorsByIndex,getPaletteForTheme,getChapterNodePalette,_resolveNodeColor,DEFAULT_PALETTE_DARK,DEFAULT_PALETTE_LIGHT} from '../ui/palette.js';
import {renderFieldsOnCanvas} from '../ui/nodefields.js';
import {estimateConnUiMetrics,getNodeConnectionAnchorY} from './layout.js';
import {emitModelChange} from '../model/events.js';
import {formatRequirements} from '../model/stats.js';
import {hideNodeActionTooltip,setupNodeActionButton} from '../ui/nodetooltip.js';
import {centerNodeInView} from '../ui/camera.js';
import {createIcon} from '../ui/icons.js';

const CROSS_CHAPTER_DASH='10 6';
const CROSS_CHAPTER_FRAME_CLEARANCE=28;
function svgIcon(name,{x=0,y=0,width=16,height=16,className='ui-icon'}={}){
  const icon=createIcon(name,className);icon.setAttribute('x',String(x));icon.setAttribute('y',String(y));icon.setAttribute('width',String(width));icon.setAttribute('height',String(height));return icon;}

function graphVisualColor(role){
  const dark=S.isDarkMode;
  if(role==='normal')return dark?'#929AB8':'#66708D';
  if(role==='selected')return dark?'#5B6EFF':'#3F57D8';
  if(role==='focus')return dark?'#72D94B':'#357F2A';
  if(role==='valid')return dark?'#59D27A':'#2F7F45';
  if(role==='invalid')return dark?'#E15A57':'#A53032';
  if(role==='effects')return dark?'#65A9F5':'#2F6DB5';
  if(role==='achievements')return dark?'#F0B84A':'#8A6118';
  return dark?'#929AB8':'#66708D';}
function appendArrowMarker(defs,id,color){
  const marker=svgEl('marker',{id,viewBox:'0 0 10 10',refX:'8',refY:'5',markerWidth:'6',markerHeight:'6',orient:'auto-start-reverse'});
  const path=svgEl('path',{d:'M 0 1 L 10 5 L 0 9 z',fill:color});
  marker.appendChild(path);defs.appendChild(marker);return marker;}
function syncProblemMarker(g,severity,selected){
  g.classList.toggle('graph-problem-critical',severity==='critical');
  g.classList.toggle('graph-problem-warning',severity==='warning');
  g.classList.toggle('graph-problem-selected',!!selected);
  const marker=g.querySelector('.node-problem-marker');
  if(marker){marker.style.display=severity?'':'none';marker.dataset.severity=severity||'';}}
export function syncGraphVisualStates(){
  viewport.querySelectorAll('g.node-group').forEach(g=>{
    const id=Number(g.dataset.nodeId);
    const selected=String(S.selectedNodeId)===String(id);
    const focused=String(S.graphKeyboardFocusNodeId)===String(id);
    const severity=S.graphProblemSeverityByNodeId?.get(id)||S.graphProblemSeverityByNodeId?.get(String(id))||null;
    g.classList.toggle('graph-selected',selected);
    g.classList.toggle('graph-keyboard-focused',focused);
    syncProblemMarker(g,severity,String(S.graphSelectedProblemNodeId)===String(id));});
  viewport.querySelectorAll('.connection-group,.conn-ui-group').forEach(g=>{
    const id=g.dataset.connId;
    g.classList.toggle('graph-connection-selected',S._lastForceConnId!==null&&S._lastForceConnId!==undefined&&String(S._lastForceConnId)===String(id));
    g.classList.toggle('graph-connection-keyboard-focused',S.graphKeyboardFocusConnId!==null&&S.graphKeyboardFocusConnId!==undefined&&String(S.graphKeyboardFocusConnId)===String(id));});}
export function setGraphProblemVisualState(entries=[],selectedNodeId=null){
  const map=new Map();
  for(const entry of entries||[]){
    if(!entry)continue;const id=entry.nodeId??entry.id;if(id===undefined||id===null)continue;
    const severity=entry.severity==='critical'?'critical':'warning';
    if(map.get(id)!=='critical')map.set(id,severity);}
  S.graphProblemSeverityByNodeId=map;
  S.graphSelectedProblemNodeId=selectedNodeId;
  syncGraphVisualStates();}

function appendConnectionVisualLayers(group,d,{sx=null,sy=null,ex=null,ey=null,cross=false}={}){
  const selection=svgEl('path',{d,fill:'none','stroke-width':'8','stroke-linejoin':'round'});
  selection.classList.add('connection-selection-route');
  if(cross)selection.setAttribute('stroke-dasharray',CROSS_CHAPTER_DASH);
  selection.style.display='none';selection.style.pointerEvents='none';group.appendChild(selection);
  if([sx,sy,ex,ey].every(Number.isFinite)){
    [[sx,sy],[ex,ey]].forEach(([cx,cy])=>{
      const ring=svgEl('circle',{cx,cy,r:'7',fill:'none','stroke-width':'2.5'});
      ring.classList.add('connection-focus-endpoint');ring.style.display='none';ring.style.pointerEvents='none';group.appendChild(ring);});}
}
function appendNodeVisualLayers(group,node,chapterColor){
  const chapter=svgEl('rect',{x:'10',y:'3',width:Math.max(0,node.width-20),height:'3',rx:'1.5',fill:chapterColor});
  chapter.classList.add('node-chapter-strip');chapter.style.display='none';chapter.style.pointerEvents='none';group.appendChild(chapter);
  const route=svgEl('rect',{x:'4',y:'4',width:Math.max(0,node.width-8),height:Math.max(0,node.height-8),rx:'8',fill:'none','stroke-width':'2'});
  route.classList.add('node-route-indicator');route.style.display='none';route.style.pointerEvents='none';group.appendChild(route);
  const selection=svgEl('rect',{x:'-2',y:'-2',width:node.width+4,height:node.height+4,rx:'12',fill:'none','stroke-width':'2'});
  selection.classList.add('node-selection-ring');selection.style.display='none';selection.style.pointerEvents='none';group.appendChild(selection);
  const focus=svgEl('rect',{x:'-6',y:'-6',width:node.width+12,height:node.height+12,rx:'15',fill:'none','stroke-width':'2'});
  focus.classList.add('node-focus-ring');focus.style.display='none';focus.style.pointerEvents='none';group.appendChild(focus);
  const markerY=S.uiHideTop?8:42;
  const problem=svgIcon('warning',{x:10,y:markerY,width:14,height:14,className:'ui-icon node-problem-marker'});
  problem.style.display='none';problem.style.pointerEvents='none';problem.setAttribute('aria-hidden','true');group.appendChild(problem);
  const routeWarning=svgIcon('warning',{x:30,y:markerY,width:14,height:14,className:'ui-icon node-route-warning'});
  routeWarning.style.display='none';routeWarning.style.pointerEvents='none';routeWarning.setAttribute('aria-hidden','true');group.appendChild(routeWarning);
}

// Вызывается извне через S.fx.render
export function render(toggleChapterCollapse,showPathVariants,_resetHighlightVisuals,scheduleMinimap,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm){
  S._connUIBounds=[];
  hideNodeActionTooltip();
  viewport.innerHTML='';
  // DocumentFragment: одна вставка в DOM вместо сотен appendChild в живое дерево
  const frag=document.createDocumentFragment();
  const allCh=[...new Set(S.nodes.map(n=>n.chapter))];
  const defs=svgEl('defs');
  appendArrowMarker(defs,'arrow',S.isDarkMode?'#aaa':'#444');
  appendArrowMarker(defs,'arrow-valid',graphVisualColor('valid'));
  appendArrowMarker(defs,'arrow-invalid',graphVisualColor('invalid'));
  appendArrowMarker(defs,'arrow-effects',graphVisualColor('effects'));
  appendArrowMarker(defs,'arrow-achievements',graphVisualColor('achievements'));
  frag.appendChild(defs);
  const connUiGroups=[];
  renderConnections(frag,connUiGroups,autoLayout);
  renderChapterFrames(allCh,frag,toggleChapterCollapse);
  renderNodes(allCh,frag,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm);
  for(let i=0;i<connUiGroups.length;i++)frag.appendChild(connUiGroups[i]);
  viewport.appendChild(frag);
  if(S.selectedNodeId!==null){
    S._suppressNavReset=true;
    showPathVariants(S.selectedNodeId,S._lastForceConnId||null);
    S._suppressNavReset=false;}else {
    _resetHighlightVisuals();}
  syncGraphVisualStates();
  scheduleMinimap();}

function renderChapterFrames(allCh,frag,toggleChapterCollapse){
  const host=frag||viewport;
  const chapData=new Map();
  S.nodes.forEach(node=>{
    const ch=node.chapter;
    if(!chapData.has(ch))chapData.set(ch,{minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,count:0});
    const m=chapData.get(ch);
    if(node.x<m.minX)m.minX=node.x;if(node.x+node.width>m.maxX)m.maxX=node.x+node.width;
    if(node.y<m.minY)m.minY=node.y;if(node.y+node.height>m.maxY)m.maxY=node.y+node.height;
    m.count++;});
  S._connUIBounds.forEach(b=>{
    const m=chapData.get(b.chapter);if(!m)return;
    if(b.minX<m.minX)m.minX=b.minX;if(b.maxX>m.maxX)m.maxX=b.maxX;
    if(b.minY<m.minY)m.minY=b.minY;if(b.maxY>m.maxY)m.maxY=b.maxY;});
  for(let i=0;i<S.connections.length;i++){
    const conn=S.connections[i];
    const fr=getNode(conn.from),to=getNode(conn.to);if(!fr||!to)continue;
    const fch=fr.chapter,tch=to.chapter;if(fch!==tch)continue;
    const m=chapData.get(fch);if(!m)continue;
    const sx0=fr.x+fr.width,ex0=to.x;
    if(sx0>m.maxX)m.maxX=sx0;if(ex0<m.minX)m.minX=ex0;}
  chapData.forEach((m,chName)=>{
    if(!m.count)return;
    const clr=getChapterColorsByIndex(chName,allCh),pad=40;
    const x=m.minX-pad,y=m.minY-pad-20,w=(m.maxX-m.minX)+pad*2,h=(m.maxY-m.minY)+pad*2+20;
    const g=svgEl('g');g.classList.add('chapter-frame-group');g.dataset.chapter=chName;
    const fr=svgEl('rect',{x,y,width:w,height:h,rx:'14',fill:clr.bg,stroke:clr.border,'stroke-width':'2.5','stroke-dasharray':'6 4'});
    fr.classList.add('chapter-frame');g.appendChild(fr);
    const maxBadgeW=Math.min(w-40,Math.max(chName.length*9+24,110));
    const tBadge=svgEl('rect',{x:x+20,y:y-14,width:maxBadgeW,height:'28',rx:'6',fill:clr.border});
    g.appendChild(tBadge);
    const maxChars=Math.floor((maxBadgeW-16)/7.5);
    const displayName=chName.length>maxChars?(chName.slice(0,Math.max(1,maxChars-1))+'…'):chName;
    const tText=svgEl('text',{x:x+20+maxBadgeW/2,y:y+4,fill:clr.text,'font-size':'13','font-weight':'bold','text-anchor':'middle'});
    tText.textContent=displayName;
    g.appendChild(tText);
    const isCollapsed=S.collapsedChapters.has(chName);
    const cbX=x+20+maxBadgeW+8;
    const colBtn=svgEl('g');colBtn.classList.add('chapter-collapse-btn');
    const cbColor=isCollapsed?'#6ee73a':clr.border;
    const cbFill=isCollapsed?'rgba(52,211,153,0.25)':`${clr.border.replace(/,[^,)]+\)$/,',0.2)')}`;
    const cbBg=svgEl('rect',{x:cbX,y:y-14,width:'28',height:'28',rx:'6',fill:cbFill,stroke:cbColor,'stroke-width':'1.5'});
    const cbIcon=svgIcon(isCollapsed?'collapse':'expand',{x:cbX+6,y:y-8,width:16,height:16,className:'ui-icon chapter-collapse-icon'});cbIcon.style.color=cbColor;
    colBtn.appendChild(cbBg);colBtn.appendChild(cbIcon);
    setupNodeActionButton(colBtn,{label:t(isCollapsed?'chapterExpand':'chapterCollapse'),expanded:!isCollapsed,onActivate:()=>toggleChapterCollapse(chName)});
    g.appendChild(colBtn);
    if(isCollapsed){
      const collBtn=svgEl('g');collBtn.classList.add('collapsed-chapter-btn');
      collBtn.addEventListener('click',e=>{e.stopPropagation();toggleChapterCollapse(chName);});
      const bW=Math.max(chName.length*10+100,240),bH=56,bX=x+w/2-bW/2,bY=y+h/2-bH/2;
      const cR=svgEl('rect',{x:bX,y:bY,width:bW,height:bH,rx:'12',fill:clr.border.replace('0.75','0.9'),stroke:clr.border,'stroke-width':'2'});
      const cT=svgEl('text',{x:bX+bW/2,y:bY+24,'text-anchor':'middle','font-size':'14','font-weight':'bold',fill:'#ffffff'});
      cT.textContent=chName;
      const cT2=svgEl('text',{x:bX+bW/2,y:bY+42,'text-anchor':'middle','font-size':'12',fill:'rgba(255,255,255,0.8)'});
      cT2.textContent=t('collapsedBlocks',{n:S.nodes.filter(n=>(n.chapter)===chName).length});
      collBtn.appendChild(cR);collBtn.appendChild(cT);collBtn.appendChild(cT2);
      g.appendChild(collBtn);}
    host.appendChild(g);});}

function renderConnections(frag,connUiGroups,autoLayout){
  const host=frag||viewport;
  const uiHost=connUiGroups||[];
  const pairMap=new Map();
  const incomingRank=new Map();
  S.nodes.forEach(node=>getInConnsOrdered(node.id).forEach((conn,index)=>incomingRank.set(conn.id,index)));
  // Геометрия рамок по блокам нужна до отрисовки самих рамок: длинная глава
  // может продолжиться через несколько колонок и накрыть чужую ветку. Межглавная
  // стрелка в таком случае обязана сначала выйти из рамки источника по вертикали.
  const chapterNodeBounds=new Map();
  S.nodes.forEach(n=>{
    let b=chapterNodeBounds.get(n.chapter);
    if(!b){b={x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity};chapterNodeBounds.set(n.chapter,b);}
    b.x0=Math.min(b.x0,n.x-40);b.x1=Math.max(b.x1,n.x+n.width+40);
    b.y0=Math.min(b.y0,n.y-60);b.y1=Math.max(b.y1,n.y+n.height+40);});
  // Межглавные связи со свёрнутой главой (Проблемы4 п.8): не пропадают,
  // а рисуются пунктиром до плашки свёрнутой главы — иначе блоки соседней
  // главы «левитируют» без входящих стрелок
  const collapsedLinks=[];
  for(let i=0;i<S.connections.length;i++){
    const conn=S.connections[i];
    const fr=getNode(conn.from),to=getNode(conn.to);
    if(!fr||!to)continue;
    const frCol=S.collapsedChapters.has(fr.chapter),toCol=S.collapsedChapters.has(to.chapter);
    if(frCol&&toCol)continue; // обе главы свёрнуты — рисовать некуда
    if(frCol||toCol){collapsedLinks.push({conn,fr,to,frCol});continue;}
    const pair=`${conn.from}-${conn.to}`;
    let arr=pairMap.get(pair);
    if(!arr){arr=[];pairMap.set(pair,arr);}
    arr.push(conn);}
  if(collapsedLinks.length){
    // Центр свёрнутой главы = центр её плашки (bbox узлов главы, как в renderChapterFrames)
    const chCenter=new Map();
    const centerOf=ch=>{
      if(chCenter.has(ch))return chCenter.get(ch);
      let mi=Infinity,mx=-Infinity,miY=Infinity,mxY=-Infinity;
      S.nodes.forEach(n=>{
        if(n.chapter!==ch)return;
        if(n.x<mi)mi=n.x;if(n.x+n.width>mx)mx=n.x+n.width;
        if(n.y<miY)miY=n.y;if(n.y+n.height>mxY)mxY=n.y+n.height;});
      const c={x:(mi+mx)/2,y:(miY+mxY)/2};
      chCenter.set(ch,c);
      return c;};
    // Одна пунктирная стрелка на пару «свёрнутая глава ↔ блок» (без дублей)
    const seen=new Set();
    collapsedLinks.forEach(({conn,fr,to,frCol})=>{
      const visible=frCol?to:fr;
      const collapsedCh=frCol?fr.chapter:to.chapter;
      const key=collapsedCh+'→'+visible.id+'→'+frCol;
      if(seen.has(key))return;
      seen.add(key);
      const c=centerOf(collapsedCh);
      const vx=frCol?visible.x:visible.x+visible.width;
      const vy=visible.y+Math.max(visible.height,46)/2;
      const g=svgEl('g');g.classList.add('connection-group');g.dataset.connId=String(conn.id);g.dataset.cross='1';
      const d=frCol
        ?`M ${c.x},${c.y}L ${(c.x+vx)/2},${c.y}L ${(c.x+vx)/2},${vy}L ${vx},${vy}`
        :`M ${vx},${vy}L ${(vx+c.x)/2},${vy}L ${(vx+c.x)/2},${c.y}L ${c.x},${c.y}`;
      const p=svgEl('path',{d,stroke:S.isDarkMode?'#6b74a0':'#9aa3c7','stroke-width':'2.5','stroke-dasharray':CROSS_CHAPTER_DASH,'stroke-linejoin':'round',fill:'none','marker-end':'url(#arrow)'});
      p.classList.add('connection-line');p.dataset.baseStroke=S.isDarkMode?'#6b74a0':'#9aa3c7';p.dataset.baseWidth='2.5';p.dataset.baseDash=CROSS_CHAPTER_DASH;p.dataset.baseMarker='url(#arrow)';
      appendConnectionVisualLayers(g,d,{sx:frCol?c.x:vx,sy:frCol?c.y:vy,ex:frCol?vx:c.x,ey:frCol?vy:c.y,cross:true});
      g.appendChild(p);
      host.appendChild(g);});}
  const uniqueXs=[...new Set(S.nodes.map(n=>n.x))].sort((a,b)=>a-b);
  const colIndex=x=>{
    let best=0,bestD=Infinity;
    for(let i=0;i<uniqueXs.length;i++){const d=Math.abs(uniqueXs[i]-x);if(d<bestD){bestD=d;best=i;}}
    return best;};
  const allBundles=[];
  pairMap.forEach((conns)=>{
    conns.sort((a,b)=>(incomingRank.get(a.id)??0)-(incomingRank.get(b.id)??0));
    const from=getNode(conns[0].from),to=getNode(conns[0].to);
    const sx0=from.x+from.width,sy0=getNodeConnectionAnchorY(from),ex0=to.x,ey0=getNodeConnectionAnchorY(to);
    const fromCol=colIndex(from.x),toCol=colIndex(to.x);
    const isBackwards=toCol<=fromCol;
    const isAdjacent=!isBackwards &&(toCol===fromCol+1);
    const fromFrame=chapterNodeBounds.get(from.chapter);
    const needsChapterBypass=from.chapter!==to.chapter&&fromFrame&&fromFrame.x1>ex0-10;
    const isCustomOrSkipping=!isAdjacent||needsChapterBypass;
    const connData=conns.map(conn=>{
      const m=estimateConnUiMetrics(conn);
      return{conn,topOffset:m.topOffset,bottomOffset:m.bottomOffset,uiHeight:m.uiHeight,validEffs:m.validEffs,groupedStats:m.groupedStats,descriptionLines:m.descriptionLines,descriptionTop:m.descriptionTop,descriptionHeight:m.descriptionHeight,statsTop:m.statsTop,uiWidth:m.uiWidth,rowY:0};});
    const targetRank=Math.min(...conns.map(c=>incomingRank.get(c.id)??0));
    const hasExplicitOrder=conns.some(c=>typeof c.order==='number');
    allBundles.push({conns,from,to,sx0,sy0,ex0,ey0,connData,isCustomOrSkipping,isBackwards,needsChapterBypass,fromCol,toCol,lane:0,targetRank,hasExplicitOrder});});
  const STACK_GAP=20;
  // Высота элемента стека — с учётом topOffset (чип требований поднимает верх, П6 v3 п.1)
  const layoutH=d=>d.bottomOffset-d.topOffset;
  allBundles.forEach(bundle=>{
    const{sy0,ey0,connData}=bundle;
    connData.forEach(d=>{d.sy=sy0;d.ey=ey0;});
    const base=(sy0+ey0)/2;
    bundle._idealMid=base;
    const tot=connData.reduce((s,d)=>s+layoutH(d),0)+STACK_GAP*Math.max(0,connData.length-1);
    if(connData.length===1){connData[0].rowY=base;connData[0]._relY=0;return;}
    let cur=base-tot/2;
    connData.forEach(d=>{
      d.rowY=cur-d.topOffset;
      d._relY=d.rowY-base;
      cur+=layoutH(d)+STACK_GAP;});
    const base0=connData[0].rowY;
    connData.forEach(d=>{d._relY=d.rowY-base0;});});
  const fromGroups=new Map();
  allBundles.forEach(b=>{
    const k=b.from.id;if(!fromGroups.has(k))fromGroups.set(k,[]);fromGroups.get(k).push(b);});
  fromGroups.forEach(bundles=>{
    bundles.sort((a,b)=>{
      const dy=(a.ey0)-(b.ey0);if(Math.abs(dy)>1)return dy;
      return (a.to.id||0)-(b.to.id||0);});
    const n=bundles.length;
    // Веер выходов (Проблемы6 кр.1,4): точки выхода распределяются по правой
    // грани блока-источника, шаг сжимается так, чтобы даже 10+ стрелок остались
    // в пределах высоты блока и не сливались в одну точку
    const fh=Math.max(bundles[0].from.height||100,60);
    const exitStep=n>1?Math.min(22,Math.max(8,(fh-34)/(n-1))):0;
    bundles.forEach((b,i)=>{
      b.lane=i;b._nFrom=n;
      b.leaveYOff=n>1?(i-(n-1)/2)*exitStep:0;
      b.sourceLaneDepth=34+i*18;
      b.connData.forEach(d=>{d.leaveYOff=b.leaveYOff;d.sourceLaneDepth=b.sourceLaneDepth;});});
    for(let i=1;i<bundles.length;i++){
      const prev=bundles[i-1],cur=bundles[i];
      if(!prev.isCustomOrSkipping||!cur.isCustomOrSkipping)continue;
      if(prev.to.id===cur.to.id)continue;
      const pl=prev.connData[prev.connData.length-1];
      const pb=(pl.rowY+pl.bottomOffset)+STACK_GAP;
      const cf=cur.connData[0];
      const cfTop=cf.rowY+cf.topOffset;
      if(cfTop<pb){
        const sh=Math.min(pb-cfTop,48);
        cur.connData.forEach(d=>d.rowY+=sh);}}});
  const toGroups=new Map();
  allBundles.forEach(b=>{
    const k=b.to.id;if(!toGroups.has(k))toGroups.set(k,[]);toGroups.get(k).push(b);});
  toGroups.forEach(bundles=>{
    const explicit=bundles.some(b=>b.hasExplicitOrder);
    bundles.sort((a,b)=>{
      if(explicit&&a.targetRank!==b.targetRank)return a.targetRank-b.targetRank;
      const dy=(a.sy0)-(b.sy0);if(Math.abs(dy)>1)return dy;
      return (a.from.id||0)-(b.from.id||0);});
    const n=bundles.length;
    // Веер входов (кр.2): все стрелки входят в ЛЕВУЮ грань, распределяясь по её
    // высоте — при множестве входящих с разных сторон точки входа различимы
    const th=Math.max(bundles[0].to.height||100,60);
    const enterStep=n>1?Math.min(22,Math.max(8,(th-34)/(n-1))):0;
    bundles.forEach((b,i)=>{
      b._toLane=i;b._nTo=n;b.bundleColorIndex=i;
      b.enterYOff=n>1?(i-(n-1)/2)*enterStep:0;
      b.targetLaneDepth=52+i*24;
      b.connData.forEach(d=>{d.enterYOff=b.enterYOff;d.targetLaneDepth=b.targetLaneDepth;});});});
  const UI_PAD=16;
  allBundles.forEach(b=>{
    b.connData.forEach(d=>{d._sx=b.sx0;d._ex=b.ex0;d._fromId=b.from.id;d._toId=b.to.id;});});
  const getUiBox=d=>({
    x0:(d._sx+d._ex)/2-d.uiWidth/2-UI_PAD,
    x1:(d._sx+d._ex)/2+d.uiWidth/2+UI_PAD,
    y0:d.rowY+d.topOffset-UI_PAD,
    y1:d.rowY+d.bottomOffset+UI_PAD  });
  const getBundleBox=b=>{
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    b.connData.forEach(d=>{
      const box=getUiBox(d);
      x0=Math.min(x0,box.x0);x1=Math.max(x1,box.x1);
      y0=Math.min(y0,box.y0);y1=Math.max(y1,box.y1);});
    return{x0,x1,y0,y1};};
  const boxesOverlap=(a,b)=>a.x0<b.x1&&a.x1>b.x0&&a.y0<b.y1&&a.y1>b.y0;
  const shiftBundle=(b,dy)=>{b.connData.forEach(d=>{d.rowY+=dy;});};
  const reLockRel=b=>{
    if(b.connData.length<=1)return;
    const base=b.connData[0].rowY-b.connData[0]._relY;
    b.connData.forEach(d=>{d.rowY=base+d._relY;});};
  allBundles.forEach(b=>{
    if(b.isCustomOrSkipping)return;
    const curMid=(Math.min(...b.connData.map(d=>d.rowY+d.topOffset))+Math.max(...b.connData.map(d=>d.rowY+d.bottomOffset)))/2;
    const dy=b._idealMid-curMid;
    if(Math.abs(dy)>0.5){shiftBundle(b,dy);reLockRel(b);}});
  // Явный order управляет не только навигацией, но и вертикальным порядком
  // плашек у общей цели. До первого ручного перемещения сохраняется прежняя
  // естественная геометрия; undo поэтому возвращает исходные координаты.
  toGroups.forEach(bundles=>{
    if(!bundles.some(b=>b.hasExplicitOrder))return;
    const sorted=[...bundles].sort((a,b)=>a.targetRank-b.targetRank);
    const gap=20;
    const heights=sorted.map(b=>{const box=getBundleBox(b);return box.y1-box.y0;});
    const total=heights.reduce((sum,h)=>sum+h,0)+gap*Math.max(0,sorted.length-1);
    let cursor=sorted[0].ey0-total/2;
    sorted.forEach((b,i)=>{const box=getBundleBox(b);shiftBundle(b,cursor-box.y0);reLockRel(b);cursor+=heights[i]+gap;});});
  // Проблемы9.2 п.1: стопки РАЗНЫХ пар от одного источника (31→33 и 31→34 на last3)
  // перемежались — разводка выше работает только для custom/skipping, а обычные
  // (adjacent) пары после центрирования могли лечь друг на друга. Разводим их
  // здесь, ПОСЛЕ центрирования (иначе оно вернёт наложение): сортировка по верху,
  // нижняя стопка сдвигается вниз до чистоты. Порядок сверху-вниз сохраняется.
  {
    const adj=allBundles.filter(b=>!b.isCustomOrSkipping);
    for(let pass=0;pass<4;pass++){
      let moved=false;
      adj.sort((a,b)=>getBundleBox(a).y0-getBundleBox(b).y0);
      for(let i=0;i<adj.length;i++){
        const b=adj[i];
        let box=getBundleBox(b);
        for(let j=0;j<i;j++){
          const ob=getBundleBox(adj[j]);
          if(!boxesOverlap(box,ob))continue;
          const need=ob.y1-box.y0+4;
          if(need>0){shiftBundle(b,need);reLockRel(b);box=getBundleBox(b);moved=true;}}}
      if(!moved)break;}}
  const skipBundles=allBundles.filter(b=>b.isCustomOrSkipping);
  skipBundles.sort((a,b)=>getBundleBox(a).y0-getBundleBox(b).y0);
  for(let pass=0;pass<4;pass++){
    let moved=false;
    skipBundles.sort((a,b)=>getBundleBox(a).y0-getBundleBox(b).y0);
    for(let i=0;i<skipBundles.length;i++){
      const b=skipBundles[i];
      let box=getBundleBox(b);
      const ideal=b._idealMid;
      for(let j=0;j<i;j++){
        const ob=getBundleBox(skipBundles[j]);
        if(!boxesOverlap(box,ob))continue;
        const need=ob.y1-box.y0+4;
        const curMid=(box.y0+box.y1)/2;
        if(need>0&&(curMid+need-ideal)<100){
          shiftBundle(b,need);reLockRel(b);box=getBundleBox(b);moved=true;}}}
    if(!moved)break;}
  const claimedBands=[];
  const claimBand=(x0,x1,y,half)=>{claimedBands.push({x0,x1,y,half});};
  const bandConflicts=(x0,x1,y,half)=>claimedBands.some(b=>{
    if(Math.max(b.x0,x0)>Math.min(b.x1,x1))return false;
    return Math.abs(b.y-y)<b.half+half;});
  const isBandBlocked=(from,to,xMin,xMax,yMid,halfH,checkSource)=>S.nodes.some(n=>{
    if(n.id===to.id)return false;
    if(!checkSource&&n.id===from.id)return false;
    if(n.x+n.width<xMin-10||n.x>xMax+10)return false;
    if(n.y+n.height<yMid-halfH||n.y>yMid+halfH)return false;
    return true;});
  allBundles.forEach(be=>{
    if(be.isCustomOrSkipping)return;
    be._routeMode='adjacent';
    const midX=(be.sx0+be.ex0)/2;
    const forkX=Math.min(be.sx0+30,midX-5),mergeX=Math.max(be.ex0-30,midX+5);
    be.connData.forEach(d=>{
      claimBand(Math.min(forkX,mergeX),Math.max(forkX,mergeX),d.rowY,Math.max(22,layoutH(d)/2+6));});});
  allBundles.forEach(be=>{
    if(!be.isCustomOrSkipping)return;
    const{from,to,sx0,sy0,ex0,ey0,connData,isBackwards,needsChapterBypass}=be;
    const sourceFrameForBypass=needsChapterBypass?chapterNodeBounds.get(from.chapter):null;
    // Для межглавного обхода вертикальная стойка должна находиться не просто
    // вне блоков, а за правой границей рамки главы-источника. chapterNodeBounds
    // уже содержит тот же 40px горизонтальный padding, что и chapter-frame.
    const chapterExitX=sourceFrameForBypass
      ?Math.max(sx0+Math.max(28,be.sourceLaneDepth||28),sourceFrameForBypass.x1+CROSS_CHAPTER_FRAME_CLEARANCE)
      :null;
    const corridorMinX=chapterExitX==null?Math.min(sx0,ex0):Math.min(sx0,ex0,chapterExitX);
    const corridorMaxX=chapterExitX==null?Math.max(sx0,ex0):Math.max(sx0,ex0,chapterExitX);
    const stackTop=Math.min(...connData.map(d=>d.rowY+d.topOffset));
    const stackBot=Math.max(...connData.map(d=>d.rowY+d.bottomOffset));
    const stackMid=(stackTop+stackBot)/2;
    const stackHalf=Math.max(28,(stackBot-stackTop)/2+8);
    const midPY=(sy0+ey0)/2;
    const tryPlace=y=>{
      const checkSource=isBackwards||from.x>=to.x;
      if(isBandBlocked(from,to,corridorMinX,corridorMaxX,y,stackHalf,checkSource))return false;
      if(bandConflicts(corridorMinX,corridorMaxX,y,stackHalf))return false;
      return true;};
    let chosen=null,mode='forward';
    if(needsChapterBypass){
      const fromFrame=sourceFrameForBypass;
      const foreign=[...chapterNodeBounds.entries()].filter(([ch,b])=>ch!==from.chapter&&b.x0<corridorMaxX&&b.x1>corridorMinX).map(([,b])=>b);
      const exitX=chapterExitX;
      const clearCandidate=y=>{
        if(!tryPlace(y))return false;
        if(foreign.some(b=>y>b.y0-12&&y<b.y1+12))return false;
        const lo=Math.min(sy0,y),hi=Math.max(sy0,y);
        return !foreign.some(b=>exitX>b.x0-8&&exitX<b.x1+8&&hi>b.y0&&lo<b.y1);};
      let aboveY=fromFrame.y0-48-(be.lane||0)*28;
      let belowY=fromFrame.y1+48+(be.lane||0)*28;
      const aOk=clearCandidate(aboveY),bOk=clearCandidate(belowY);
      if(aOk&&bOk)chosen=Math.abs(aboveY-midPY)<=Math.abs(belowY-midPY)?aboveY:belowY;
      else if(aOk)chosen=aboveY;
      else if(bOk)chosen=belowY;
      else {
        let guard=0;
        while(!clearCandidate(aboveY)&&guard++<12)aboveY-=36;
        guard=0;while(!clearCandidate(belowY)&&guard++<12)belowY+=36;
        chosen=clearCandidate(aboveY)?aboveY:belowY;}
      be._chapterSide=chosen<sy0?-1:1;
      be._chapterExitX=chapterExitX;
      mode='chapter-bypass';
    }else if(isBackwards||from.x>=to.x){
      let aboveY=Math.min(from.y,to.y)-50-(be.lane||0)*28;
      let belowY=Math.max(from.y+from.height,to.y+to.height)+50+(be.lane||0)*28;
      let guard=0;
      while(!tryPlace(aboveY)&&guard++<12)aboveY-=36;
      guard=0;
      while(!tryPlace(belowY)&&guard++<12)belowY+=36;
      const aOk=tryPlace(aboveY),bOk=tryPlace(belowY);
      if(aOk&&bOk)chosen=Math.abs(aboveY-midPY)<=Math.abs(belowY-midPY)?aboveY:belowY;
      else if(aOk)chosen=aboveY;
      else if(bOk)chosen=belowY;
      else chosen=belowY;
      mode='bypass';}else {
      if(tryPlace(stackMid)){chosen=stackMid;mode='forward';}
      else {
        for(let step=1;step<=8&&chosen==null;step++){
          const up=stackMid-step*36,dn=stackMid+step*36;
          if(tryPlace(up)){chosen=up;mode='forward';break;}
          if(tryPlace(dn)){chosen=dn;mode='forward';break;}}
        if(chosen==null){
          let aboveY=Math.min(from.y,to.y)-50-(be.lane||0)*28;
          let guard=0;
          while(!tryPlace(aboveY)&&guard++<10)aboveY-=36;
          if(tryPlace(aboveY)){chosen=aboveY;mode='bypass';}
          else {
            let belowY=Math.max(from.y+from.height,to.y+to.height)+50+(be.lane||0)*28;
            guard=0;
            while(!tryPlace(belowY)&&guard++<10)belowY+=36;
            chosen=belowY;mode='bypass';}}}}
    let _best=chosen,_bestD=Math.abs(chosen-midPY);
    for(let _t=0;_t<=260;_t+=12){
      const _up=midPY-_t,_dn=midPY+_t;
      if(tryPlace(_up)&&_t<_bestD){_best=_up;_bestD=_t;}
      if(tryPlace(_dn)&&_t<_bestD){_best=_dn;_bestD=_t;}}
    chosen=_best;
    claimBand(corridorMinX,corridorMaxX,chosen,stackHalf);
    const dy=chosen-stackMid;
    if(Math.abs(dy)>0.5)connData.forEach(d=>{d.rowY+=dy;});
    reLockRel(be);
    be._routeMode=mode;
    be._bypassY=chosen;});
  const skipToTarget=new Map();
  allBundles.forEach(be=>{
    if(!be.isCustomOrSkipping)return;
    const tid=be.to.id;
    if(!skipToTarget.has(tid))skipToTarget.set(tid,[]);
    skipToTarget.get(tid).push(be);});
  skipToTarget.forEach(bundles=>{
    if(bundles.length<2)return;
    const sorted=[...bundles].sort((a,b)=>a.connData[0].rowY-b.connData[0].rowY);
    const MIN_SEP=44;
    let prevBot=-Infinity;
    sorted.forEach((be,i)=>{
      const top=be.connData[0].rowY+be.connData[0].topOffset;
      if(i>0&&top<prevBot+MIN_SEP){
        const dy=(prevBot+MIN_SEP)-top;
        be.connData.forEach(d=>{d.rowY+=dy;});
        reLockRel(be);}
      const bot=be.connData[0].rowY+be.connData[0].bottomOffset;
      if(bot>prevBot)prevBot=bot;});});
  // Финальный глобальный проход: все типы маршрутов живут в одном реестре
  // занятых прямоугольников. Раньше adjacent и skipping/custom разводились
  // независимо, поэтому их плашки могли занимать одно место. Координаты берём
  // уже после всех сдвигов блоков и предварительной прокладки обходных связей.
  // Двигаются только маршруты — раскрытие эффекта не меняет вертикаль блоков.
  {
    const placed=[];
    const nodeBoxes=S.nodes
      .filter(n=>!S.collapsedChapters.has(n.chapter))
      .map(n=>({x0:n.x-12,x1:n.x+n.width+12,y0:n.y-12,y1:n.y+n.height+12}));
    const collides=box=>{
      for(let i=0;i<placed.length;i++)if(boxesOverlap(box,placed[i]))return true;
      for(let i=0;i<nodeBoxes.length;i++)if(boxesOverlap(box,nodeBoxes[i]))return true;
      return false;};
    const ordered=[...allBundles].sort((a,b)=>{
      if(a.to.id===b.to.id&&(a.hasExplicitOrder||b.hasExplicitOrder)&&a.targetRank!==b.targetRank)return a.targetRank-b.targetRank;
      return a._idealMid-b._idealMid||a.from.y-b.from.y||a.to.y-b.to.y||a.from.id-b.from.id||a.to.id-b.to.id;});
    ordered.forEach(b=>{
      const origin=b.connData.map(d=>d.rowY);
      let chosen=null,chosenBox=null;
      // Сохраняем естественную линию, если она свободна; затем ищем ближайший
      // коридор с небольшим предпочтением вниз, чтобы порядок веток не менялся.
      for(let step=0;step<=120&&chosen===null;step++){
        const offsets=step===0?[0]:[step*12,-step*12];
        for(let oi=0;oi<offsets.length;oi++){
          for(let di=0;di<b.connData.length;di++)b.connData[di].rowY=origin[di]+offsets[oi];
          const box=getBundleBox(b);
          const sourceFrame=b.needsChapterBypass?chapterNodeBounds.get(b.from.chapter):null;
          const chapterClear=!sourceFrame||(b._chapterSide<0?box.y1<sourceFrame.y0-28:box.y0>sourceFrame.y1+28);
          const foreignClear=!b.needsChapterBypass||![...chapterNodeBounds.entries()].some(([ch,frame])=>ch!==b.from.chapter&&ch!==b.to.chapter&&boxesOverlap(box,frame));
          if(chapterClear&&foreignClear&&!collides(box)){chosen=offsets[oi];chosenBox=box;break;}}}
      if(chosen===null){
        // Очень плотный граф: детерминированно кладём ниже последней занятой
        // полосы вместо наложения. Ограничений по размеру SVG здесь нет.
        const base=getBundleBox(b);
        const sourceFrame=b.needsChapterBypass?chapterNodeBounds.get(b.from.chapter):null;
        const bottom=Math.max(placed.reduce((m,x)=>Math.max(m,x.y1),base.y0),sourceFrame&&b._chapterSide>0?sourceFrame.y1+28:base.y0);
        chosen=bottom-base.y0+24;
        for(let di=0;di<b.connData.length;di++)b.connData[di].rowY=origin[di]+chosen;
        chosenBox=getBundleBox(b);}
      reLockRel(b);
      placed.push(chosenBox||getBundleBox(b));});}
  const PARALLEL_SEP=16;
  const BUNDLE_COLORS_DARK=['#7f91bd','#8f82b8','#6f9f96','#a38c72'];
  const BUNDLE_COLORS_LIGHT=['#526a9d','#705b9b','#477a70','#80694f'];
  allBundles.forEach(be=>{
    const{from,to,sx0,sy0,ex0,ey0,connData,isCustomOrSkipping,isBackwards}=be;
    const midX=(sx0+ex0)/2;
    const nEdges=connData.length;
    const isBundled=nEdges>1&&!isBackwards;
    const bundlePalette=S.isDarkMode?BUNDLE_COLORS_DARK:BUNDLE_COLORS_LIGHT;
    const bundleStroke=isBundled?bundlePalette[(be.bundleColorIndex||0)%bundlePalette.length]:(S.isDarkMode?'#888':'#555');
    const bundleRows=connData.map(d=>d.rowY);
    const forkTop=Math.min(sy0+(be.leaveYOff||0),...bundleRows);
    const forkBottom=Math.max(sy0+(be.leaveYOff||0),...bundleRows);
    const approachTop=Math.min(ey0+(be.enterYOff||0),...bundleRows);
    const approachBottom=Math.max(ey0+(be.enterYOff||0),...bundleRows);
    const extraSpan=nEdges>2?Math.min((nEdges-2)*14,50):0;
    const approachX=Math.min(ex0-36-extraSpan,midX+(ex0-midX)*0.55);
    const forkX=Math.min(sx0+30+extraSpan,midX-5-extraSpan);
    const mergeX=Math.max(approachX-8,midX+5);
    connData.forEach((data,ci)=>{
      const{conn,validEffs,groupedStats,descriptionLines,descriptionTop,descriptionHeight,statsTop,topOffset,bottomOffset,uiWidth,rowY}=data;
      // Параллельные связи одной пары (П6 v2): общий ствол — выходят из ОДНОЙ точки
      // источника и входят в ОДНУ точку цели; расходятся только в середине,
      // на вертикалях fork/merge (multiOff), где у каждой своя плашка
      const sy=sy0+(data.leaveYOff||0);
      const tipYi=ey0+(data.enterYOff||0);
      const multiOff=nEdges>1?(ci-(nEdges-1)/2)*PARALLEL_SEP:0;
      const laneOff=(be.lane||0)*Math.max(10,PARALLEL_SEP*0.75);
      let pathD,alX=midX,alY=rowY,edgeFork=forkX,edgeApproach=mergeX,extraPathX=[];
      if(isCustomOrSkipping){
        const baseCf=sx0+50,baseCm=ex0-50;
        let uox=(isBundled?0:multiOff)+laneOff;
        const gapSpan=Math.abs(ex0-sx0);
        const maxRight=Math.max(20,gapSpan*0.3);
        if(uox>maxRight)uox=maxRight;
        if(uox<-maxRight)uox=-maxRight;
        let cfX=Math.max(sx0+5,baseCf+uox);
        let cmX=Math.min(ex0-5,baseCm+uox);
        if(!isBackwards){
          cfX=Math.max(cfX,sx0+(data.sourceLaneDepth||28));
          cmX=Math.min(cmX,ex0-(data.targetLaneDepth||34));}
        if(be.needsChapterBypass&&be._chapterExitX!=null)cfX=Math.max(cfX,be._chapterExitX);
        alY=rowY;
        // П6 v2 (сценарий 9.2): вертикальные сегменты обходной стрелки не должны
        // протыкать блоки — сдвигаем стойки в свободный коридор (источник — вправо,
        // цель — влево), с жёстким лимитом попыток
        const vClear=(x,y1,y2)=>{
          const lo=Math.min(y1,y2)-4,hi=Math.max(y1,y2)+4;
          for(let ni=0;ni<S.nodes.length;ni++){
            const n=S.nodes[ni];
            if(n.id===from.id||n.id===to.id)continue;
            if(x<n.x-6||x>n.x+n.width+6)continue;
            if(n.y+n.height<lo||n.y>hi)continue;
            return false;}
          return true;};
        let g1=0;
        while(!vClear(cfX,isBundled?forkTop:sy,isBundled?forkBottom:alY)&&g1++<10)cfX+=26;
        let g2=0;
        while(!vClear(cmX,isBundled?approachTop:alY,isBundled?approachBottom:tipYi)&&g2++<10)cmX-=26;
        cfX=Math.max(sx0+5,cfX);
        edgeFork=cfX;edgeApproach=cmX;extraPathX=[cfX,cmX];
        alX=(cfX+cmX)/2;
        pathD=`M ${sx0},${sy}L ${cfX},${sy}L ${cfX},${alY}L ${cmX},${alY}L ${cmX},${tipYi}L ${ex0},${tipYi}`;}else {
        const fx=Math.min(ex0-12,Math.max(sx0+5,sx0+(data.sourceLaneDepth||28)));
        const ax=Math.max(fx+8,Math.min(ex0-5,ex0-(data.targetLaneDepth||34)));
        edgeFork=fx;edgeApproach=ax;extraPathX=[fx,ax];
        alX=midX+multiOff;alY=rowY;
        pathD=`M ${sx0},${sy}L ${fx},${sy}L ${fx},${rowY}L ${ax},${rowY}L ${ax},${tipYi}L ${ex0},${tipYi}`;}
      // Keep an individual end-to-end route for focus mode. Normal rendering
      // may collapse it into a shared bus, but selecting this exact choice
      // must still be able to illuminate the whole source-to-target path.
      const highlightPathD=pathD;
      if(isBundled){
        if(ci===0){
          // Draw the shared bus once, below all later branch groups. The
          // continuous walk deliberately retraces vertical rails so that the
          // only marker-end remains the single arrow at the target.
          pathD=`M ${sx0},${sy}L ${edgeFork},${sy}L ${edgeFork},${forkTop}L ${edgeFork},${forkBottom}L ${edgeFork},${rowY}L ${edgeApproach},${rowY}L ${edgeApproach},${approachTop}L ${edgeApproach},${approachBottom}L ${edgeApproach},${tipYi}L ${ex0},${tipYi}`;
        }else {
          // A non-leading choice is only its horizontal branch. The visible
          // stroke still reaches both rails, forming clean T-junctions.
          pathD=`M ${edgeFork},${rowY}L ${edgeApproach},${rowY}`;}}
      const connGroup=svgEl('g');connGroup.classList.add('connection-group');connGroup.dataset.connId=String(conn.id);
      connGroup.dataset.bundleSize=String(nEdges);
      connGroup.dataset.bundleLeader=(isBundled&&ci===0)?'1':'0';
      // Межглавная связь (Проблемы4 п.7): пунктир — стрелка «делится» на границе глав,
      // а рамки глав она не растягивает (см. фильтр в _connUIBounds ниже)
      const isCross=from.chapter!==to.chapter;
      connGroup.dataset.cross=isCross?'1':'0';
      // Подложка цвета холста отделяет пересекающиеся линии: в точке
      // пересечения видно, какая связь проходит сверху, вместо серого комка.
      let haloD=pathD;
      if(isBundled&&ci>0){
        // Do not let the crossing halo erase the shared rails at intentional
        // branch junctions. Keep it only inside the horizontal span, where it
        // still separates this route from genuinely unrelated crossings.
        const span=Math.max(0,edgeApproach-edgeFork);
        const inset=Math.min(7,span/3);
        haloD=`M ${edgeFork+inset},${rowY}L ${edgeApproach-inset},${rowY}`;}
      const halo=svgEl('path',{d:haloD,fill:'none'});
      halo.classList.add('connection-halo');
      connGroup.appendChild(halo);
      appendConnectionVisualLayers(connGroup,highlightPathD,{sx:sx0,sy,ex:ex0,ey:tipYi,cross:isCross});
      const pathAttrs={d:pathD,stroke:bundleStroke,'stroke-width':isBundled?'3.2':'3','stroke-linejoin':'round',fill:'none'};
      if(!isBundled||ci===0)pathAttrs['marker-end']='url(#arrow)';
      const path=svgEl('path',pathAttrs);
      path.classList.add('connection-line');
      path.dataset.baseStroke=bundleStroke;
      path.dataset.baseWidth=isBundled?'3.2':'3';
      path.dataset.baseDash=isCross?CROSS_CHAPTER_DASH:'';
      path.dataset.baseMarker=(!isBundled||ci===0)?'url(#arrow)':'';
      if(isCross)path.setAttribute('stroke-dasharray',CROSS_CHAPTER_DASH);
      connGroup.appendChild(path);
      if(isBundled){
        const highlightPath=svgEl('path',{d:highlightPathD,stroke:'transparent','stroke-width':'4','stroke-linejoin':'round',fill:'none','marker-end':'url(#arrow)'});
        highlightPath.classList.add('connection-highlight-route');
        highlightPath.dataset.baseDash=isCross?CROSS_CHAPTER_DASH:'';
        if(isCross)highlightPath.setAttribute('stroke-dasharray',CROSS_CHAPTER_DASH);
        highlightPath.style.display='none';
        highlightPath.style.pointerEvents='none';
        connGroup.appendChild(highlightPath);}
      if(isBundled&&ci===0){
        [[edgeFork,sy],[edgeApproach,tipYi]].forEach(([cx,cy])=>{
          const dot=svgEl('circle',{cx,cy,r:'4.5',fill:bundleStroke,stroke:S.isDarkMode?'#0B1024':'#F3F0E9','stroke-width':'2'});
          dot.classList.add('connection-junction');connGroup.appendChild(dot);});}
      if(!(to.isSpoiler&&!S.allSpoilersVisible)){
        const uiGroup=svgEl('g');uiGroup.classList.add('conn-ui-group');uiGroup.dataset.connId=String(conn.id);
        uiGroup.style.cursor='pointer';uiGroup.style.pointerEvents='auto';
        const hasDescription=!!String(conn.description||'').trim();
        // Без описания сохраняем прежнюю ширину плашки пиксель-в-пиксель.
        // uiWidth нужен только раскрываемому описанию; его безусловное применение
        // расширяло все обычные связи и ломало базовый visual-golden.
        let rW=Math.max(measureText(conn.label1,'700 13px Onest,"Segoe UI Variable","Segoe UI",Arial,sans-serif'),80)+(hasDescription?72:40);
        if(hasDescription)rW=Math.max(rW,uiWidth||0);
        let reqText='';
        if(S.allReqsVisible&&conn.requirements&&conn.requirements.length>0){
          // Пробелы вокруг знака и после «Требования:» (П6 v3 п.2, полное слово — Проблемы9.2 п.2);
          // формат — formatRequirements (П3)
          reqText='[Требования: '+formatRequirements(conn.requirements)+']';
          rW=Math.max(rW,measureText(reqText,'700 11px Onest,"Segoe UI Variable","Segoe UI",Arial,sans-serif')+20);}
        const gapLeft=isCustomOrSkipping?Math.min(edgeFork,ex0-30):edgeFork;
        const gapRight=isCustomOrSkipping?Math.max(edgeApproach,sx0+30):edgeApproach;
        const minPad=Math.max(14,rW*0.08);
        let lx=alX-rW/2;
        if(gapRight-gapLeft>rW+minPad*2){
          lx=Math.max(gapLeft+minPad,Math.min(lx,gapRight-rW-minPad));}else {
          lx=Math.max(gapLeft+minPad,gapLeft+(gapRight-gapLeft-rW)/2);}
        if(reqText){
          // П6 v2/v3: требования — чип с фоном, поднят над плашкой варианта
          // с зазором 12px (alY-52..-32 при верхе плашки alY-18) — ничего не касается
          const reqW=measureText(reqText,'600 11px Onest,"Segoe UI Variable","Segoe UI",Arial,sans-serif')+20;
          const reqX=lx+rW/2;
          const reqBg=svgEl('rect',{x:reqX-reqW/2,y:alY-52,width:reqW,height:'20',rx:'10',
            fill:S.isDarkMode?'rgba(217,43,58,.16)':'rgba(217,43,58,.09)',
            stroke:S.isDarkMode?'rgba(233,90,103,.55)':'rgba(217,43,58,.45)','stroke-width':'1'});
          uiGroup.appendChild(reqBg);
          const reqEl=svgEl('text',{x:reqX,y:alY-38,'text-anchor':'middle','font-size':'11',
            fill:S.isDarkMode?'#f2909a':'#b81f2d','font-weight':'600'});
          reqEl.textContent=reqText;uiGroup.appendChild(reqEl);}
        const bg=svgEl('rect',{x:lx,y:alY-18,width:rW,height:'36',rx:'6',fill:S.isDarkMode?'#1e2440':'#ffffff',stroke:isBundled?bundleStroke:(S.isDarkMode?'#3d4570':'#999'),'stroke-width':isBundled?'2':'1.5'});
        uiGroup.appendChild(bg);
        const t1=svgEl('text',{x:lx+rW/2-(hasDescription?26:14),y:alY+4,'text-anchor':'middle','font-weight':'bold',fill:S.isDarkMode?'#f2f0e9':'#141931','font-size':'13'});
        t1.textContent=conn.label1;uiGroup.appendChild(t1);
        if(isBundled&&ci===0){
          const bx=Math.min(ex0-34,edgeApproach+9),by=tipYi-22;
          const badge=svgEl('g');badge.classList.add('connection-bundle-badge');
          badge.dataset.bundleFrom=String(from.id);badge.dataset.bundleTo=String(to.id);
          badge.appendChild(svgEl('rect',{x:bx,y:by,width:'28',height:'16',rx:'8',fill:S.isDarkMode?'#0B1024':'#F3F0E9',stroke:bundleStroke,'stroke-width':'1.5'}));
          const badgeText=svgEl('text',{x:bx+14,y:by+11,'text-anchor':'middle','font-size':'10','font-weight':'700',fill:bundleStroke});
          badgeText.textContent='×'+nEdges;badge.appendChild(badgeText);uiHost.push(badge);}
        const makePresentationButton=(cls,x,iconName,label,expanded,onActivate)=>{
          const g=svgEl('g');g.classList.add(cls);g.setAttribute('transform',`translate(${x},${alY-12})`);g.style.cursor='pointer';
          const r=svgEl('rect',{width:'24',height:'24',rx:'4'});g.appendChild(r);g.appendChild(svgIcon(iconName,{x:4,y:4,width:16,height:16,className:'ui-icon conn-action-icon'}));
          setupNodeActionButton(g,{label,expanded,onActivate:()=>{onActivate();S._connectionPresentationOnly=true;emitModelChange();}});
          uiGroup.appendChild(g);return g;};
        let descBtn=null;
        if(hasDescription){
          const descLabel=t(conn.showDescription?'connDescriptionCollapse':'connDescriptionExpand');
          descBtn=makePresentationButton('conn-description-btn',lx+rW-56,'edit',descLabel,!!conn.showDescription,()=>{conn.showDescription=!conn.showDescription;if(S.fx.syncDescriptionToggles)S.fx.syncDescriptionToggles();});}
        const btnG=makePresentationButton('conn-stats-btn',lx+rW-28,'effect',t(conn.showStats?'toggleStatsHide':'toggleStatsShow'),!!conn.showStats,()=>{conn.showStats=!conn.showStats;});
        let maxW=rW;
        if(descriptionLines&&descriptionLines.length){
          const descGrp=svgEl('g');descGrp.classList.add('conn-description-group');
          const descY=alY+descriptionTop,descBox=svgEl('rect',{x:lx,y:descY,rx:'6',width:rW,height:descriptionHeight,fill:S.isDarkMode?'#202846':'#fffaf0',stroke:S.isDarkMode?'#6470a8':'#b9a66b','stroke-width':'1.2'});descGrp.appendChild(descBox);
          descriptionLines.forEach((line,i)=>{const txt=svgEl('text',{x:lx+12,y:descY+18+i*15,'font-size':'12',fill:S.isDarkMode?'#e7e9f4':'#2e3556'});txt.textContent=line;descGrp.appendChild(txt);});
          uiGroup.appendChild(descGrp);}
        if((conn.showStats||S.showAllStats)&&validEffs.length>0){
          const statGrp=svgEl('g');
          let sY=alY+statsTop;maxW=Math.max(rW,180);
          const sBox=svgEl('rect',{x:lx,y:sY,rx:'6',fill:S.isDarkMode?'#1e2440':'#ffffff',stroke:S.isDarkMode?'#3d4570':'#999','stroke-width':'1.5'});
          statGrp.appendChild(sBox);sY+=16;
          Object.keys(groupedStats).forEach(cat=>{
            const catL=svgEl('text',{x:lx+10,y:sY,'font-size':'11','font-weight':'bold',fill:S.isDarkMode?'#6b74a0':'#9aa3c7'});
            catL.textContent=cat.toUpperCase();statGrp.appendChild(catL);sY+=16;
            groupedStats[cat].forEach(eff=>{
              const ht=eff.text&&eff.text.trim()!=='';
              const hn=eff.value!==undefined&&eff.value!==null&&eff.value!==''&&eff.value!==0;
              if(ht){
                const ls=`${eff.stat}: ${eff.text}`;
                const t=svgEl('text',{x:lx+15,y:sY,'font-size':'12',fill:S.isDarkMode?'#fcd34d':'#d97706'});
                t.textContent=ls;statGrp.appendChild(t);maxW=Math.max(maxW,ls.length*7+30);sY+=16;}
              if(hn){
                const ns=`${eff.stat}: ${(eff.value>0?'+':'')+eff.value}`;
                const col=eff.value>0?'#6ee73a':(eff.value<0?'#f2707e':(S.isDarkMode?'#e3e6f0':'#2e3556'));
                const t2=svgEl('text',{x:lx+15,y:sY,'font-size':'12',fill:col});
                t2.textContent=ns;statGrp.appendChild(t2);maxW=Math.max(maxW,ns.length*7+30);sY+=16;}
              if(!ht&&!hn){
                const ls=`${eff.stat}: —`;
                const t=svgEl('text',{x:lx+15,y:sY,'font-size':'12',fill:S.isDarkMode?'#6b74a0':'#9aa3c7'});
                t.textContent=ls;statGrp.appendChild(t);maxW=Math.max(maxW,ls.length*7+30);sY+=16;}});
            sY+=4;});
          sBox.setAttribute('width',maxW);sBox.setAttribute('height',sY-(alY+statsTop));
          if(maxW>rW){
            let nlx=alX-maxW/2;
            const stMinPad=Math.max(12,maxW*0.06);
            if(gapRight-gapLeft>maxW+stMinPad*2)nlx=Math.max(gapLeft+stMinPad,Math.min(nlx,gapRight-maxW-stMinPad));
            else nlx=Math.max(gapLeft+stMinPad,gapLeft+(gapRight-gapLeft-maxW)/2);
            sBox.setAttribute('x',nlx);bg.setAttribute('x',nlx);bg.setAttribute('width',maxW);
            btnG.setAttribute('transform',`translate(${nlx+maxW-28},${alY-12})`);
            if(descBtn)descBtn.setAttribute('transform',`translate(${nlx+maxW-56},${alY-12})`);
            t1.setAttribute('x',nlx+maxW/2-(hasDescription?26:14));
            const descBox=uiGroup.querySelector('.conn-description-group rect');if(descBox){descBox.setAttribute('x',nlx);descBox.setAttribute('width',maxW);}
            uiGroup.querySelectorAll('.conn-description-group text').forEach(text=>text.setAttribute('x',nlx+12));
            lx=nlx;}
          uiGroup.appendChild(statGrp);}
        uiHost.push(uiGroup);
        // Границы рамки главы: межглавная связь не должна растягивать рамку
        // источника до чужого блока (Проблемы4 п.7) — её подпись и путь
        // в рамку не включаются, главы чётко разграничены
        if(!isCross){
        const chapter=(from.chapter);
        const uiMinX=lx-5,uiMaxX=lx+(maxW>rW?maxW:rW)+5;
        const uiMinY=Math.min(alY-40,alY+topOffset-8),uiMaxY=Math.max(alY+40,alY+bottomOffset+10);
        S._connUIBounds.push({chapter,minX:uiMinX,maxX:uiMaxX,minY:uiMinY,maxY:uiMaxY});}}
      if(!isCross){
        const chapter=(from.chapter);
        const pathYs=[sy,ey0,alY];
        const pathXs=[sx0,ex0,alX,...extraPathX];
        S._connUIBounds.push({
          chapter,
          minX:Math.min(...pathXs)-5,
          maxX:Math.max(...pathXs)+5,
          minY:Math.min(...pathYs)-50,
          maxY:Math.max(...pathYs)+50        });}
      host.appendChild(connGroup);});});}

function renderNodes(allCh,frag,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm){
  const host=frag||viewport;
  S.nodes.forEach(node=>{
    if(S.collapsedChapters.has(node.chapter))return;
    const clr=getChapterColorsByIndex(node.chapter,allCh);
    const g=svgEl('g');g.classList.add('node-group');g.dataset.nodeId=node.id;
    g.setAttribute('transform',`translate(${node.x},${node.y})`);
    const rect=svgEl('rect',{width:node.width,height:node.height,rx:'10'});
    rect.classList.add('node-rect');
    const curPal=getPaletteForTheme(S.isDarkMode?'dark':'light');
    const defPal=S.isDarkMode?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT;
    const chPal=getChapterNodePalette(node.chapter);
    const rc=(key,fallback)=>_resolveNodeColor(node,key,fallback);
    const palNodeBg  =rc('nodeBg',    S.isDarkMode?'#1e2440':'#ffffff');
    const chPalStroke=chPal.nodeStroke&&chPal.nodeStroke!==''?chPal.nodeStroke:null;
    const themePalStroke=(()=>{const v=curPal.nodeStroke;return v&&v!==''?v:null;})();
    const finalNodeBg  =palNodeBg;
    const finalNodeStroke=chPalStroke||themePalStroke||clr.nodeBorder;
    const palImpBg   =rc('nodeImportantBg',   S.isDarkMode?'#5c4610':'#fffde7');
    const palImpStr  =rc('nodeImportantStroke','#f59e0b');
    const palAchBg   =rc('nodeAchBg',   S.isDarkMode?'#2d2a1a':'#fef3c7');
    const palAchStr  =rc('nodeAchStroke',S.isDarkMode?'#92400e':'#f59e0b');
    const palTxtId   =rc('txtNodeId',   S.isDarkMode?'#9aa3c7':'#6b74a0');
    const palTxtTitle=rc('txtNodeTitle',S.isDarkMode?'#f2f0e9':'#151a31');
    const palTxtDesc =rc('txtNodeDesc',S.isDarkMode?'#9aa3c7':'#3d4570');
    const palTxtAch  =rc('txtNodeAch',  S.isDarkMode?'#fcd34d':'#92400e');
    if(node.isSpoiler&&!S.allSpoilersVisible)rect.setAttribute('fill',S.isDarkMode?'#1a1f2e':'#f0f4ff'),rect.setAttribute('stroke',S.isDarkMode?'#4a5568':'#93c5fd'),rect.setAttribute('stroke-width','2'),rect.setAttribute('stroke-dasharray','5 3');
    else if(node.isImportant)rect.setAttribute('fill',palImpBg),rect.setAttribute('stroke',palImpStr),rect.setAttribute('stroke-width','2.5');
    else rect.setAttribute('fill',finalNodeBg),rect.setAttribute('stroke',finalNodeStroke),rect.setAttribute('stroke-width','2.5');
    g.appendChild(rect);
    appendNodeVisualLayers(g,node,clr.nodeBorder);
    if(S.allReqsVisible&&node.requirements&&node.requirements.length>0){
      // Чип требований блока (П6 v3) — как у связей: плашка с фоном под блоком
      const reqStr='[Требования: '+formatRequirements(node.requirements)+']';
      const reqW=measureText(reqStr,'600 11px Onest,"Segoe UI Variable","Segoe UI",Arial,sans-serif')+20;
      const reqBg=svgEl('rect',{x:node.width/2-reqW/2,y:String(node.height+6),width:reqW,height:'20',rx:'10',
        fill:S.isDarkMode?'rgba(217,43,58,.16)':'rgba(217,43,58,.09)',
        stroke:S.isDarkMode?'rgba(233,90,103,.55)':'rgba(217,43,58,.45)','stroke-width':'1'});
      g.appendChild(reqBg);
      const reqL=svgEl('text',{x:node.width/2,y:String(node.height+20),'text-anchor':'middle','font-size':'11',
        fill:S.isDarkMode?'#f2909a':'#b81f2d','font-weight':'600'});
      reqL.textContent=reqStr;
      g.appendChild(reqL);}
    if(!S.uiHideTop){
      const idLabel=svgEl('text',{x:'14',y:'24','font-size':'12','font-weight':'bold',fill:palTxtId});
      idLabel.classList.add('node-id-label');
      if(!S.uiHideId)idLabel.textContent=`ID:${node.id}`;
      g.appendChild(idLabel);
      const line=svgEl('line',{x1:'12',y1:'36',x2:node.width-12,y2:'36',stroke:S.isDarkMode?'#2e3556':'#e3e6f0','stroke-width':'1.5','stroke-linecap':'round'});
      line.classList.add('node-header-divider');line.style.pointerEvents='none';g.appendChild(line);
      if(!S.uiHideBtns){
        const btnData=[
          {icon:node.showDescription?'expand':'collapse',cls:'btn-desc',palKey:'btnDescBg',x:230,label:t(node.showDescription?'nodeActionCollapseDescription':'nodeActionExpandDescription'),expanded:!!node.showDescription,click:()=>{const expand=!node.showDescription;node.showDescription=expand;autoLayout();commitHistory(expand?'Показать описание':'Скрыть описание');if(expand&&S.centerNodeOnDescriptionExpand!==false)centerNodeInView(node,{animate:true});}},
          {icon:'add-child',cls:'btn-add',palKey:'btnAddBg',x:202,label:t('nodeActionAddChild'),click:()=>createChildNode(node)},
          {icon:'add-connection',cls:'btn-link',palKey:'btnLinkBg',x:174,label:t('nodeActionForceConnect'),click:()=>connectById(node)},
          {icon:node.isImportant?'favorite-filled':'favorite',cls:'btn-star'+(node.isImportant?' active':''),palKey:'btnImportantBg',x:146,label:t('nodeActionImportant'),pressed:!!node.isImportant,click:()=>{node.isImportant=!node.isImportant;S.fx.render();commitHistory(node.isImportant?'Важный блок':'Снять важность');}},
          {icon:node.isSpoiler?'eye-off':'eye',cls:'btn-spoiler'+(node.isSpoiler?' active':''),palKey:'btnSpoilerBg',x:118,label:t('nodeActionSpoiler'),pressed:!!node.isSpoiler,click:()=>{node.isSpoiler=!node.isSpoiler;autoLayout();commitHistory(node.isSpoiler?'Спойлер':'Снять спойлер');}}];
        if(node.id!==S.nodes[0].id)btnData.unshift({icon:'delete',cls:'btn-del',palKey:'btnDeleteBg',x:258,label:t('deleteNode'),click:()=>deleteNodeConfirm(node)});
        const btnPalKeyMap={
          'btn-desc':'btnDescBg','btn-add':'btnAddBg','btn-link':'btnLinkBg',
          'btn-star':'btnImportantBg','btn-spoiler':'btnSpoilerBg','btn-del':'btnDeleteBg',        };
        btnData.forEach(b=>{
          const bg=svgEl('g');bg.classList.add('node-icon-btn',...b.cls.split(' '));
          setupNodeActionButton(bg,{label:b.label,onActivate:b.click,pressed:b.pressed,expanded:b.expanded});
          const br=svgEl('rect',{x:b.x,y:'8',width:'24',height:'22',rx:'4'});
          const baseKey=b.cls.split(' ')[0];
          const palKey=btnPalKeyMap[baseKey];
          if(palKey){
            const fillColor=_resolveNodeColor(node,palKey,null);
            br.style.fill=fillColor||'';}
          const icon=svgIcon(b.icon,{x:b.x+4,y:11,width:16,height:16,className:'ui-icon node-action-icon'});
          if(baseKey==='btn-star'&&node.isImportant){
            const activeFill=_resolveNodeColor(node,'btnImportantActiveBg','#f59e0b');
            br.style.fill=activeFill;
            br.style.stroke='#d97706';
            icon.style.color='#fff';}
          bg.appendChild(br);bg.appendChild(icon);g.appendChild(bg);});}}
    let textY=S.uiHideTop?22:60;
    if(node.isSpoiler&&!S.allSpoilersVisible){
      const sl=svgEl('text',{x:'16',y:String(textY),'font-size':'13','font-weight':'bold',fill:S.isDarkMode?'#6b74a0':'#9aa3c7'});
      sl.textContent=t('spoilerHidden');g.appendChild(sl);}else {
      // Защита: рендер до первого autoLayout (не успел посчитать строки) не должен падать
      (node.titleLines||getWrappedLines(node.title,34)).forEach(lt=>{
        const t=svgEl('text',{x:'16',y:String(textY),'font-size':'15.5','font-weight':'bold',fill:palTxtTitle});
        t.textContent=lt;g.appendChild(t);textY+=20;});
      (node.chapterLines||getWrappedLines(node.chapter,36)).forEach(lt=>{
        const ch=svgEl('text',{x:'16',y:String(textY),'font-weight':'bold','font-size':'11.5',fill:clr.nodeBorder});
        ch.textContent=lt;g.appendChild(ch);textY+=16;});
      textY+=4;
      if(node.showDescription&&(node.descLines||[]).length>0){
        textY+=5;
        node.descLines.forEach(lt=>{
          const d=svgEl('text',{x:'16',y:String(textY),'font-size':'13',fill:palTxtDesc});
          d.textContent=lt;g.appendChild(d);textY+=16;});}
      // Подключаемые поля узла (этап 5.4): достижения и будущие типы данных
      textY=renderFieldsOnCanvas(g,node,textY,{svgEl,achBg:palAchBg,achStroke:palAchStr,txtAch:palTxtAch});}
    host.appendChild(g);});}

export function _resetHighlightVisuals(){
  // Снять затемнение фокусировки: focus-dimmed даёт pointer-events:none,
  // без этого блоки остаются некликабельными после сброса подсветки (Проблемы2 п.1)
  viewport.querySelectorAll('.focus-dimmed').forEach(g=>{g.classList.remove('focus-dimmed');g.style.opacity='';});
  viewport.querySelectorAll('g.node-group,.connection-group,.conn-ui-group').forEach(g=>{if(g.style.opacity!=='')g.style.opacity='';});
  viewport.querySelectorAll('.connection-highlight-route').forEach(p=>{p.style.display='none';});
  viewport.querySelectorAll('.connection-line').forEach(p=>{p.style.visibility='';});
  viewport.querySelectorAll('.graph-route-valid,.graph-route-invalid,.graph-route-effects,.graph-route-achievements,.graph-unavailable').forEach(g=>g.classList.remove('graph-route-valid','graph-route-invalid','graph-route-effects','graph-route-achievements','graph-unavailable'));
  S.nodes.forEach(n=>{
    const g=viewport.querySelector(`g.node-group[data-node-id="${n.id}"]`);
    if(!g)return;
    const r=g.querySelector('.node-rect');
    if(!r)return;
    const chClr=getChapterColorsByIndex(n.chapter,[...new Set(S.nodes.map(nd=>nd.chapter))]);
    const curPal=getPaletteForTheme(S.isDarkMode?'dark':'light');
    const chPal=getChapterNodePalette(n.chapter);
    const rc=(key,fallback)=>_resolveNodeColor(n,key,fallback);
    const palNodeBg=rc('nodeBg',S.isDarkMode?'#1e2440':'#ffffff');
    const chPalStroke=chPal.nodeStroke&&chPal.nodeStroke!==''?chPal.nodeStroke:null;
    const themePalStroke=(()=>{const v=curPal.nodeStroke;return v&&v!==''?v:null;})();
    const finalNodeStroke=chPalStroke||themePalStroke||chClr.nodeBorder;
    const palImpBg=rc('nodeImportantBg',S.isDarkMode?'#5c4610':'#fffde7');
    const palImpStr=rc('nodeImportantStroke','#f59e0b');
    if(n.isSpoiler&&!S.allSpoilersVisible){
      r.setAttribute('fill',S.isDarkMode?'#1a1f2e':'#f0f4ff');
      r.setAttribute('stroke',S.isDarkMode?'#4a5568':'#93c5fd');
      r.setAttribute('stroke-width','2');
      r.setAttribute('stroke-dasharray','5 3');}
    else if(n.isImportant){
      r.setAttribute('fill',palImpBg);
      r.setAttribute('stroke',palImpStr);
      r.setAttribute('stroke-width','2.5');
      r.removeAttribute('stroke-dasharray');}
    else {
      r.setAttribute('fill',palNodeBg);
      r.setAttribute('stroke',finalNodeStroke);
      r.setAttribute('stroke-width','2.5');
      r.removeAttribute('stroke-dasharray');}});
  S.connections.forEach(c=>{
    const cg=viewport.querySelector(`.connection-group[data-conn-id="${CSS.escape(String(c.id))}"]`);
    if(cg){
      const path=cg.querySelector('.connection-line')||cg.querySelector('path');
      if(path){
        path.setAttribute('stroke',path.dataset.baseStroke||(S.isDarkMode?'#888':'#555'));
        path.setAttribute('stroke-width',path.dataset.baseWidth||'3');
        const baseDash=path.dataset.baseDash||'';
        if(baseDash)path.setAttribute('stroke-dasharray',baseDash);else path.removeAttribute('stroke-dasharray');
        const baseMarker=path.dataset.baseMarker||'';if(baseMarker)path.setAttribute('marker-end',baseMarker);else path.removeAttribute('marker-end');}}});
  syncGraphVisualStates();}
