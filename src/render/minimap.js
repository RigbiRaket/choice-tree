// src/render/minimap.js — докированная/плавающая мини-карта, viewport-навигация.
// Вся математика координат живёт в core/canvas; здесь — DOM и состояние UI.
import {S} from '../state.js';
import {
  computeContentBounds,createMiniMapping,computeWorldViewport,
  computeMiniViewportRect,getWorldViewportCenter,transformForWorldCenter,
  clampWorldViewportCenter,normalizeFloatingRect,zoomTransformAtWorldPoint,
  clampCanvasScale,CANVAS_ZOOM_IN_FACTOR,CANVAS_ZOOM_OUT_FACTOR,
} from '../core/canvas.js';
import {rafThrottle} from '../core/ui.js';
import {getNode} from '../model/livegraph.js';
import {emitModelChange} from '../model/events.js';
import {$,svgEl,updateTransform} from '../ui/dom.js';
import {getChapterColorsByIndex,_resolveNodeColor,_getNodeStrokeForReset} from '../ui/palette.js';
import {cloneState,commitHistory,beginModelCommit,scheduleModelCommit,flushPendingSaves} from '../ui/history.js';
import {t} from '../i18n/ru.js';
import {setControlIcon,setIconTooltip} from '../ui/icons.js';
import {requestPanelLayout} from '../ui/panellayout.js';

const CLOSE_DELAY=260;
const MAP_DRAG_THRESHOLD=4;
const RESIZE_STEP=24;
const MINIMAP_DOCK_SIDE=16;
const MINIMAP_EDITOR_GAP=12;
const MINIMAP_DOCK_MIN_WIDTH=180;
let minimapLayoutSettleTimer=0;
const RESIZE_LABEL_KEYS={n:'minimapResizeN',e:'minimapResizeE',s:'minimapResizeS',w:'minimapResizeW',ne:'minimapResizeNE',se:'minimapResizeSE',sw:'minimapResizeSW',nw:'minimapResizeNW'};
let minimapDockInitialized=false;
let minimapCloseTimer=0;
let minimapPointerInside=false;
let minimapLastPointerType='';
let miniGeometry=null;
let mapGesture=null;
let floatGesture=null;
let hoveredMiniNodeId=null;
let pendingMiniHoverPoint=null;
let minimapLastPointerPoint=null;
let minimapKeyboardFocusInside=false;
let minimapPointerFocusUntil=0;
let minimapLayoutOverride=null;

export function normalizeMinimapSettings(raw,viewportW=window.innerWidth,viewportH=window.innerHeight){
  const src=raw&&typeof raw==='object'?raw:{};
  return{
    mode:src.mode==='floating'?'floating':'docked',
    pinned:!!src.pinned,
    hoverEnabled:src.hoverEnabled!==false,
    floating:normalizeFloatingRect(src.floating,viewportW,viewportH),
  };}

function ensureMinimapSettings(){
  if(!S.minimapSettings||typeof S.minimapSettings!=='object')
    S.minimapSettings=normalizeMinimapSettings(null);
  return S.minimapSettings;}

// Троттлинг: не чаще одного обновления за кадр.
export const scheduleMinimap=rafThrottle(()=>updateMinimap());

function mapElements(){
  return{
    dock:$('minimap-dock'),panel:$('minimap-container'),area:$('minimap-map-area'),bridge:document.querySelector('.minimap-dock-bridge'),controls:document.querySelector('.minimap-dock-controls'),
    svg:$('minimap-svg'),content:$('minimap-content'),viewport:$('minimap-viewport-rect'),
    tooltip:$('minimap-node-tooltip'),toggle:$('minimap-toggle'),pin:$('minimap-pin'),floatBtn:$('minimap-float'),
    dockBack:$('minimap-dock-back'),title:$('minimap-title'),
  };}

function truncate(text,max=180){
  const clean=String(text||'').replace(/\s+/g,' ').trim();
  return clean.length>max?clean.slice(0,max-1).trimEnd()+'…':clean;}

function clearMiniNodeHighlight(){
  if(!miniGeometry)return;
  miniGeometry.nodeElements?.get(String(hoveredMiniNodeId))?.classList.remove('is-hovered');
  for(const line of miniGeometry.highlightedLines||[])line.classList.remove('is-incoming');
  miniGeometry.highlightedLines=[];}

function hideMiniNodeTooltip(){
  const {tooltip}=mapElements();
  if(tooltip)tooltip.hidden=true;
  clearMiniNodeHighlight();hoveredMiniNodeId=null;pendingMiniHoverPoint=null;}

function positionMiniNodeTooltip(clientX,clientY){
  const {tooltip}=mapElements();if(!tooltip||tooltip.hidden)return;
  const gap=14,pad=8;
  const r=tooltip.getBoundingClientRect();
  let left=clientX+gap,top=clientY+gap;
  if(left+r.width>window.innerWidth-pad)left=clientX-r.width-gap;
  if(top+r.height>window.innerHeight-pad)top=clientY-r.height-gap;
  tooltip.style.left=`${Math.max(pad,Math.min(left,window.innerWidth-r.width-pad))}px`;
  tooltip.style.top=`${Math.max(pad,Math.min(top,window.innerHeight-r.height-pad))}px`;}

function appendTooltipLine(parent,className,text){
  const el=document.createElement('div');el.className=className;el.textContent=text;parent.appendChild(el);}

function showMiniNodeTooltip(nodeId,clientX,clientY){
  if(!miniGeometry||mapGesture||floatGesture)return;
  const key=String(nodeId),node=getNode(nodeId),{tooltip}=mapElements();
  if(!node||!tooltip)return hideMiniNodeTooltip();
  if(hoveredMiniNodeId!==key){
    hideMiniNodeTooltip();hoveredMiniNodeId=key;
    const incoming=miniGeometry.incomingByNode.get(key)||[];
    const outgoing=miniGeometry.outgoingByNode.get(key)||[];
    tooltip.innerHTML='';
    appendTooltipLine(tooltip,'minimap-node-tooltip-title',node.title||`#${node.id}`);
    appendTooltipLine(tooltip,'minimap-node-tooltip-chapter',String(node.chapter||''));
    appendTooltipLine(tooltip,'minimap-node-tooltip-description',truncate(node.description)||t('minimapNodeNoDescription'));
    appendTooltipLine(tooltip,'minimap-node-tooltip-counts',`${t('minimapNodeIncoming')}: ${incoming.length} · ${t('minimapNodeOutgoing')}: ${outgoing.length}`);
    if(incoming.length){
      const list=document.createElement('div');list.className='minimap-node-tooltip-links';
      for(const c of incoming.slice(0,5)){
        const source=getNode(c.from);const label=truncate(c.label1||c.label2||'',55);
        appendTooltipLine(list,'minimap-node-tooltip-link',`← ${source?.title||'#'+c.from}${label?' — '+label:''}`);}
      if(incoming.length>5)appendTooltipLine(list,'minimap-node-tooltip-more',`+${incoming.length-5}`);
      tooltip.appendChild(list);}
    tooltip.hidden=false;
    miniGeometry.nodeElements.get(key)?.classList.add('is-hovered');
    const lines=miniGeometry.incomingLines.get(key)||[];
    for(const line of lines)line.classList.add('is-incoming');
    miniGeometry.highlightedLines=[...lines];}
  positionMiniNodeTooltip(clientX,clientY);}

function hitMiniNode(clientX,clientY){
  const {area}=mapElements();if(!miniGeometry||!area)return null;
  const r=area.getBoundingClientRect();if(!r.width||!r.height)return null;
  const mx=(clientX-r.left)/r.width*miniGeometry.width;
  const my=(clientY-r.top)/r.height*miniGeometry.height;
  for(let i=miniGeometry.nodeHits.length-1;i>=0;i--){
    const h=miniGeometry.nodeHits[i];
    if(mx>=h.x&&mx<=h.x+h.width&&my>=h.y&&my<=h.y+h.height)return h.id;}
  return null;}

const scheduleMiniNodeHover=rafThrottle(()=>{
  const point=pendingMiniHoverPoint;pendingMiniHoverPoint=null;
  if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)||mapGesture||floatGesture)return hideMiniNodeTooltip();
  const id=point.nodeId??hitMiniNode(point.x,point.y);
  if(id===null||id===undefined)return hideMiniNodeTooltip();
  showMiniNodeTooltip(id,point.x,point.y);});

function queueMiniNodeHover(point){pendingMiniHoverPoint=point;scheduleMiniNodeHover();}

export function updateMinimap(){
  const {area,svg:mmEl,content:cEl,viewport:vpR}=mapElements();
  if(!area||!mmEl||!cEl||!vpR)return;
  hideMiniNodeTooltip();cEl.innerHTML='';
  if(!S.nodes.length){vpR.style.display='none';miniGeometry=null;return;}
  const bounds=computeContentBounds(S.nodes,60);
  if(!bounds){vpR.style.display='none';miniGeometry=null;return;}
  const mmW=Math.max(1,area.clientWidth||200),mmH=Math.max(1,area.clientHeight||140);
  mmEl.setAttribute('viewBox',`0 0 ${mmW} ${mmH}`);
  const mp=createMiniMapping(bounds,mmW,mmH),mms=mp.scale;
  const allCh=[...new Set(S.nodes.map(n=>n.chapter))],chapData=new Map();
  const incomingByNode=new Map(),outgoingByNode=new Map(),incomingLines=new Map(),nodeElements=new Map(),nodeHits=[];
  S.nodes.forEach(n=>{
    const ch=n.chapter;
    if(!chapData.has(ch))chapData.set(ch,{minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity});
    const m=chapData.get(ch);
    if(n.x<m.minX)m.minX=n.x;if(n.x+n.width>m.maxX)m.maxX=n.x+n.width;
    if(n.y<m.minY)m.minY=n.y;if(n.y+n.height>m.maxY)m.maxY=n.y+n.height;});
  const mmFrag=document.createDocumentFragment();
  chapData.forEach((m,chName)=>{
    const clr=getChapterColorsByIndex(chName,allCh),isCol=S.collapsedChapters.has(chName);
    if(isCol)mmFrag.appendChild(svgEl('rect',{x:mp.toMiniX(m.minX),y:mp.toMiniY(m.minY),width:Math.max((m.maxX-m.minX)*mms,6),height:Math.max((m.maxY-m.minY)*mms,6),rx:'3',fill:clr.border,opacity:'0.7'}));
    else mmFrag.appendChild(svgEl('rect',{x:mp.toMiniX(m.minX-30),y:mp.toMiniY(m.minY-30),width:Math.max((m.maxX-m.minX+60)*mms,4),height:Math.max((m.maxY-m.minY+60)*mms,4),rx:'2',fill:clr.bg,stroke:clr.border,'stroke-width':'0.8',opacity:'0.6'}));});
  // Сначала связи, затем блоки — блоки остаются читаемыми поверх линий.
  for(const c of S.connections){
    const fr=getNode(c.from),to=getNode(c.to);if(!fr||!to)continue;
    const toKey=String(c.to),fromKey=String(c.from);
    if(!incomingByNode.has(toKey))incomingByNode.set(toKey,[]);incomingByNode.get(toKey).push(c);
    if(!outgoingByNode.has(fromKey))outgoingByNode.set(fromKey,[]);outgoingByNode.get(fromKey).push(c);
    if(S.collapsedChapters.has(fr.chapter)||S.collapsedChapters.has(to.chapter))continue;
    const line=svgEl('line',{class:'minimap-connection','data-from':fromKey,'data-to':toKey,x1:mp.toMiniX(fr.x+fr.width),y1:mp.toMiniY(fr.y+fr.height/2),x2:mp.toMiniX(to.x),y2:mp.toMiniY(to.y+to.height/2),stroke:S.isDarkMode?'#6b74a0':'#737b9d','stroke-width':'0.8'});
    mmFrag.appendChild(line);if(!incomingLines.has(toKey))incomingLines.set(toKey,[]);incomingLines.get(toKey).push(line);}
  S.nodes.forEach(n=>{
    if(S.collapsedChapters.has(n.chapter))return;
    const x=mp.toMiniX(n.x),y=mp.toMiniY(n.y),width=Math.max(n.width*mms,3),height=Math.max(n.height*mms,3);
    const mmFill=n.isImportant?_resolveNodeColor(n,'nodeImportantBg',S.isDarkMode?'#5c4610':'#fffde7'):_resolveNodeColor(n,'nodeBg',S.isDarkMode?'#1e2440':'#ffffff');
    const rect=svgEl('rect',{class:'minimap-node','data-node-id':String(n.id),x,y,width,height,rx:'2',fill:mmFill,opacity:'0.9',stroke:_getNodeStrokeForReset(n),'stroke-width':'0.8'});
    mmFrag.appendChild(rect);nodeElements.set(String(n.id),rect);nodeHits.push({id:n.id,x,y,width,height});});
  cEl.appendChild(mmFrag);

  const cv=$('canvas');
  const worldViewport=computeWorldViewport({x:S.canvasOffsetX,y:S.canvasOffsetY,scale:S.scale},cv.clientWidth,cv.clientHeight);
  const miniViewport=computeMiniViewportRect(mp,worldViewport,mmW,mmH,6);
  vpR.setAttribute('x',String(miniViewport.x));vpR.setAttribute('y',String(miniViewport.y));
  vpR.setAttribute('width',String(miniViewport.width));vpR.setAttribute('height',String(miniViewport.height));
  vpR.style.display='';
  miniGeometry={bounds,mp,width:mmW,height:mmH,worldViewport,miniViewport,incomingByNode,outgoingByNode,incomingLines,nodeElements,nodeHits,highlightedLines:[]};
  // A Stage-9-sized Minimap can place the viewport rectangle over a tiny node.
  // Re-evaluate the real pointer synchronously after rerender: repeated layout /
  // ResizeObserver updates must not starve the throttled hover callback or make
  // the tooltip flicker off while the pointer is stationary over a node.
  if(minimapPointerInside&&minimapLastPointerPoint&&!mapGesture&&!floatGesture){
    const id=hitMiniNode(minimapLastPointerPoint.x,minimapLastPointerPoint.y);
    if(id!==null&&id!==undefined)showMiniNodeTooltip(id,minimapLastPointerPoint.x,minimapLastPointerPoint.y);}}

function cancelMinimapClose(){if(minimapCloseTimer){clearTimeout(minimapCloseTimer);minimapCloseTimer=0;}}

function pointerInMinimapZone(){
  const point=minimapLastPointerPoint;if(!point)return false;
  const target=document.elementFromPoint?.(point.x,point.y);if(!target)return false;
  const {panel,bridge,controls}=mapElements();
  return !!((panel&&panel.contains(target))||(bridge&&bridge.contains(target))||(controls&&controls.contains(target)));}

function rememberMinimapPointer(e){
  if(e.pointerType==='touch')return;
  minimapLastPointerPoint={x:e.clientX,y:e.clientY};
  const inside=pointerInMinimapZone(),{dock}=mapElements();
  if(inside){
    minimapPointerInside=true;cancelMinimapClose();
    // Важно для самого первого наведения после загрузки/импорта: корневой dock
    // pointer-events:none, поэтому надёжным источником истины служит elementFromPoint.
    // Не требуем предварительного клика по центральной стрелке.
    const settings=ensureMinimapSettings();
    if(settings.mode==='docked'&&settings.hoverEnabled&&!dock?.classList.contains('is-open'))setMinimapDockOpen(true);
  }else{
    minimapPointerInside=false;
    if(dock?.classList.contains('is-open')&&!minimapCloseTimer)scheduleMinimapClose();}}

function setControlTooltip(el,label){setIconTooltip(el,label);}

function syncDockedMinimapInset(){requestPanelLayout('minimap-dock');}
function scheduleDockedMinimapInset(){requestPanelLayout('minimap-dock');}

function updateControlLabels(open){
  const {panel,toggle,pin,floatBtn,dockBack,title}=mapElements();if(!panel||!toggle)return;
  const settings=ensureMinimapSettings();
  const toggleLabel=t(settings.hoverEnabled?'minimapHoverDisable':'minimapHoverEnable');
  setControlTooltip(toggle,toggleLabel);toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-pressed',String(settings.hoverEnabled));
  setControlIcon(toggle,'minimap');
  panel.setAttribute('aria-hidden',String(!open));panel.setAttribute('aria-label',t('minimapTitle'));
  const svg=$('minimap-svg'),viewport=$('minimap-viewport-rect');
  if(svg)svg.setAttribute('aria-label',t('minimapTitle'));if(viewport)viewport.setAttribute('aria-label',t('minimapViewport'));
  panel.querySelectorAll('.minimap-resize-handle').forEach(handle=>{const key=RESIZE_LABEL_KEYS[handle.dataset.resizeDir||''];if(key)handle.setAttribute('aria-label',t(key));});
  if(title)title.textContent=t('minimapTitle');
  if(pin){
    const label=t(settings.pinned?'minimapUnpin':'minimapPin');setControlTooltip(pin,label);
    pin.setAttribute('aria-pressed',String(settings.pinned));
    setControlIcon(pin,'pin');}
  if(floatBtn)setControlTooltip(floatBtn,t('minimapFloat'));
  if(dockBack)setControlTooltip(dockBack,t('minimapDockBack'));}

export function setMinimapDockOpen(open,{force=false}={}){
  const {dock}=mapElements();if(!dock)return;
  const settings=ensureMinimapSettings();
  if(!force){
    if(settings.mode==='floating'||settings.pinned)open=true;
    else if(!settings.hoverEnabled)open=false;}
  cancelMinimapClose();dock.classList.toggle('is-open',!!open);updateControlLabels(!!open);scheduleDockedMinimapInset();
  if(S.fx.syncZoomControlLayout){S.fx.syncZoomControlLayout();setTimeout(()=>S.fx.syncZoomControlLayout&&S.fx.syncZoomControlLayout(),230);}
  if(!open)hideMiniNodeTooltip();else requestAnimationFrame(()=>updateMinimap());}

function applyFloatingGeometry(){
  const {panel}=mapElements();if(!panel)return;const settings=ensureMinimapSettings();
  if(settings.mode!=='floating'){minimapLayoutOverride=null;panel.style.left='';panel.style.top='';panel.style.width='';panel.style.height='';panel.style.right='';panel.style.bottom='';if(S.fx.syncZoomControlLayout)S.fx.syncZoomControlLayout();return;}
  const r=minimapLayoutOverride||settings.floating;panel.style.left=`${r.x}px`;panel.style.top=`${r.y}px`;panel.style.width=`${r.width}px`;panel.style.height=`${r.height}px`;panel.style.right='auto';panel.style.bottom='auto';if(S.fx.syncZoomControlLayout)S.fx.syncZoomControlLayout();}

// Stage 9: LayoutManager may temporarily move a floating minimap around a
// higher-priority surface. The override is deliberately not serialized; once
// the conflict disappears, null restores the exact user-selected anchor rect.
export function setMinimapLayoutOverride(next=null){
  minimapLayoutOverride=next?normalizeFloatingRect(next,window.innerWidth,window.innerHeight):null;applyFloatingGeometry();
}
export function getMinimapLayoutOverride(){return minimapLayoutOverride?{...minimapLayoutOverride}:null;}

/** Синхронизация DOM после загрузки, undo/redo и изменения настроек. */
export function syncMinimapUI(resetTransient=false){
  const {dock}=mapElements();if(!dock)return;
  if(resetTransient)minimapLayoutOverride=null;
  S.minimapSettings=normalizeMinimapSettings(S.minimapSettings);const settings=S.minimapSettings;
  dock.classList.toggle('is-floating',settings.mode==='floating');dock.classList.toggle('is-pinned',settings.pinned);dock.classList.toggle('is-hover-disabled',!settings.hoverEnabled);
  applyFloatingGeometry();scheduleDockedMinimapInset();const current=dock.classList.contains('is-open');
  const shouldOpen=settings.mode==='floating'||settings.pinned||(settings.hoverEnabled&&!resetTransient&&current);
  setMinimapDockOpen(shouldOpen,{force:true});scheduleMinimap();}

function finishImmediateSetting(label,before){
  syncMinimapUI(false);const changed=commitHistory(label,{before,presentationOnly:true});if(!changed)return;
  S._connectionPresentationOnly=true;emitModelChange();}

export function setMinimapPinned(pinned,{releaseFocus=false}={}){
  flushPendingSaves();const before=cloneState(),settings=ensureMinimapSettings();settings.pinned=!!pinned;
  if(pinned)setMinimapDockOpen(true,{force:true});
  finishImmediateSetting(pinned?'Закрепить мини-карту':'Открепить мини-карту',before);
  if(releaseFocus)requestAnimationFrame(()=>{
    const {dock,pin}=mapElements();pin?.blur();
    minimapPointerInside=pointerInMinimapZone();
    scheduleMinimapClose();});
  else if(!pinned&&!minimapPointerInside)scheduleMinimapClose();}

export function setMinimapHoverEnabled(enabled){
  enabled=!!enabled;const settings=ensureMinimapSettings();if(settings.hoverEnabled===enabled&&(!enabled||!settings.pinned))return;
  flushPendingSaves();const before=cloneState();settings.hoverEnabled=enabled;if(!enabled)settings.pinned=false;
  finishImmediateSetting(enabled?'Включить мини-карту по наведению':'Отключить мини-карту по наведению',before);
  setMinimapDockOpen(enabled,{force:true});
  if(!enabled)hideMiniNodeTooltip();}

export function setMinimapMode(mode){
  mode=mode==='floating'?'floating':'docked';const settings=ensureMinimapSettings();if(settings.mode===mode)return;
  flushPendingSaves();const before=cloneState();settings.mode=mode;settings.floating=normalizeFloatingRect(settings.floating,window.innerWidth,window.innerHeight);
  finishImmediateSetting(mode==='floating'?'Плавающая мини-карта':'Докированная мини-карта',before);
  setMinimapDockOpen(mode==='floating'||settings.pinned||settings.hoverEnabled,{force:true});}

function scheduleMinimapClose(){
  cancelMinimapClose();minimapCloseTimer=setTimeout(()=>{
    minimapCloseTimer=0;const {dock}=mapElements();if(!dock)return;const settings=ensureMinimapSettings();
    if(settings.mode==='floating'||settings.pinned)return;
    if(!settings.hoverEnabled){setMinimapDockOpen(false,{force:true});return;}
    // Корневой #minimap-dock занимает весь viewport, поэтому :hover на нём
    // всегда ненадёжен. Проверяем фактический элемент под последней точкой
    // указателя: панель, мост или центральные кнопки.
    minimapPointerInside=pointerInMinimapZone();
    if(minimapPointerInside||minimapKeyboardFocusInside&&dock.contains(document.activeElement))return;
    setMinimapDockOpen(false);},CLOSE_DELAY);}

function applyWorldCenter(point){
  if(!miniGeometry)return;const cv=$('canvas');
  const worldViewport=computeWorldViewport({x:S.canvasOffsetX,y:S.canvasOffsetY,scale:S.scale},cv.clientWidth,cv.clientHeight);
  const clamped=clampWorldViewportCenter(point,worldViewport,miniGeometry.bounds);
  const tr=transformForWorldCenter(clamped,cv.clientWidth,cv.clientHeight,S.scale);
  S.canvasOffsetX=tr.x;S.canvasOffsetY=tr.y;updateTransform();scheduleMinimap();}

function zoomFromMinimap(e){
  if(!miniGeometry||!S.nodes.length)return;e.preventDefault();e.stopPropagation();hideMiniNodeTooltip();
  const {area}=mapElements(),r=area.getBoundingClientRect(),cv=$('canvas');if(!r.width||!r.height)return;
  const mx=(e.clientX-r.left)/r.width*miniGeometry.width,my=(e.clientY-r.top)/r.height*miniGeometry.height;
  const worldPoint={x:miniGeometry.mp.toWorldX(mx),y:miniGeometry.mp.toWorldY(my)};
  const nextScale=clampCanvasScale(S.scale*(e.deltaY<0?CANVAS_ZOOM_IN_FACTOR:CANVAS_ZOOM_OUT_FACTOR));
  const tr=zoomTransformAtWorldPoint({x:S.canvasOffsetX,y:S.canvasOffsetY,scale:S.scale},worldPoint,nextScale,cv.clientWidth,cv.clientHeight);
  S.canvasOffsetX=tr.x;S.canvasOffsetY=tr.y;S.scale=tr.scale;updateTransform();scheduleMinimap();}

function startMapGesture(e){
  if(e.isPrimary===false||(e.pointerType==='mouse'&&e.button!==0)||!S.nodes.length)return;
  updateMinimap();if(!miniGeometry)return;hideMiniNodeTooltip();
  const {area,viewport}=mapElements(),areaRect=area.getBoundingClientRect();
  mapGesture={pointerId:e.pointerId,kind:e.target===viewport?'viewport':'map',startX:e.clientX,startY:e.clientY,moved:false,areaRect,startCenter:getWorldViewportCenter(miniGeometry.worldViewport)};
  try{area.setPointerCapture(e.pointerId);}catch{}e.preventDefault();e.stopPropagation();}

function moveMapGesture(e){
  if(!mapGesture||e.pointerId!==mapGesture.pointerId)return;
  const dx=e.clientX-mapGesture.startX,dy=e.clientY-mapGesture.startY;
  if(!mapGesture.moved&&Math.hypot(dx,dy)<MAP_DRAG_THRESHOLD)return;mapGesture.moved=true;
  if(mapGesture.kind==='viewport')applyWorldCenter({x:mapGesture.startCenter.x+dx/miniGeometry.mp.scale,y:mapGesture.startCenter.y+dy/miniGeometry.mp.scale});
  e.preventDefault();}

function finishMapGesture(e,cancelled=false){
  if(!mapGesture||e.pointerId!==mapGesture.pointerId)return;
  const g=mapGesture;mapGesture=null;const {area}=mapElements();try{if(area.hasPointerCapture?.(e.pointerId))area.releasePointerCapture(e.pointerId);}catch{}
  if(!cancelled&&g.kind==='map'&&!g.moved){const mx=(e.clientX-g.areaRect.left)/g.areaRect.width*miniGeometry.width,my=(e.clientY-g.areaRect.top)/g.areaRect.height*miniGeometry.height;applyWorldCenter({x:miniGeometry.mp.toWorldX(mx),y:miniGeometry.mp.toWorldY(my)});}
  e.preventDefault();e.stopPropagation();}

function keyboardMoveViewport(e){
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||!miniGeometry)return;
  const center=getWorldViewportCenter(miniGeometry.worldViewport),stepX=Math.max(24,miniGeometry.worldViewport.width*.1),stepY=Math.max(24,miniGeometry.worldViewport.height*.1);
  if(e.key==='ArrowLeft')center.x-=stepX;if(e.key==='ArrowRight')center.x+=stepX;if(e.key==='ArrowUp')center.y-=stepY;if(e.key==='ArrowDown')center.y+=stepY;
  applyWorldCenter(center);e.preventDefault();e.stopPropagation();}

function mutateFloatingRect(next,label){minimapLayoutOverride=null;ensureMinimapSettings().floating=normalizeFloatingRect(next,window.innerWidth,window.innerHeight);applyFloatingGeometry();scheduleMinimap();requestPanelLayout('minimap-floating-anchor');if(S.fx.syncZoomControlLayout)S.fx.syncZoomControlLayout();scheduleModelCommit(label,{presentationOnly:true});}

function startFloatGesture(e,kind,dir=''){
  const settings=ensureMinimapSettings();if(settings.mode!=='floating'||e.isPrimary===false||(e.pointerType==='mouse'&&e.button!==0))return;
  hideMiniNodeTooltip();flushPendingSaves();beginModelCommit(kind==='move'?'Переместить мини-карту':'Размер мини-карты',{presentationOnly:true});
  const visual=minimapLayoutOverride?normalizeFloatingRect(minimapLayoutOverride,window.innerWidth,window.innerHeight):settings.floating;
  floatGesture={pointerId:e.pointerId,kind,dir,startX:e.clientX,startY:e.clientY,start:{...visual},hadOverride:!!minimapLayoutOverride};
  try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}e.preventDefault();e.stopPropagation();}

function moveFloatGesture(e){
  if(!floatGesture||e.pointerId!==floatGesture.pointerId)return;
  const g=floatGesture,dx=e.clientX-g.startX,dy=e.clientY-g.startY,r={...g.start};
  if(g.kind==='move'){r.x+=dx;r.y+=dy;mutateFloatingRect(r,'Переместить мини-карту');}
  else{if(g.dir.includes('e'))r.width+=dx;if(g.dir.includes('s'))r.height+=dy;if(g.dir.includes('w')){r.x+=dx;r.width-=dx;}if(g.dir.includes('n')){r.y+=dy;r.height-=dy;}mutateFloatingRect(r,'Размер мини-карты');}
  e.preventDefault();}

function finishFloatGesture(e){
  if(!floatGesture||e.pointerId!==floatGesture.pointerId)return;
  const g=floatGesture;floatGesture=null;try{e.currentTarget.releasePointerCapture?.(e.pointerId);}catch{}
  scheduleModelCommit(g.kind==='move'?'Переместить мини-карту':'Размер мини-карты',{presentationOnly:true});flushPendingSaves();e.preventDefault();}

function keyboardResize(e){
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
  const dir=e.currentTarget.dataset.resizeDir||'';flushPendingSaves();const before=cloneState(),r={...ensureMinimapSettings().floating};
  const dx=e.key==='ArrowRight'?RESIZE_STEP:e.key==='ArrowLeft'?-RESIZE_STEP:0,dy=e.key==='ArrowDown'?RESIZE_STEP:e.key==='ArrowUp'?-RESIZE_STEP:0;
  if(dir.includes('e'))r.width+=dx;if(dir.includes('s'))r.height+=dy;if(dir.includes('w')){r.x+=dx;r.width-=dx;}if(dir.includes('n')){r.y+=dy;r.height-=dy;}
  minimapLayoutOverride=null;ensureMinimapSettings().floating=normalizeFloatingRect(r,window.innerWidth,window.innerHeight);finishImmediateSetting('Размер мини-карты',before);requestPanelLayout('minimap-floating-anchor');e.preventDefault();}

export function initMinimapDock(){
  if(minimapDockInitialized)return;const {dock,panel,area,svg,toggle,pin,floatBtn,dockBack}=mapElements();if(!dock||!panel||!area||!toggle)return;
  minimapDockInitialized=true;S.fx.syncMinimapUI=syncMinimapUI;S.fx.scheduleMinimap=scheduleMinimap;S.fx.setMinimapLayoutOverride=setMinimapLayoutOverride;S.fx.getMinimapLayoutOverride=getMinimapLayoutOverride;syncMinimapUI(true);
  const nodeEditor=$('node-editor');
  if(nodeEditor){
    // Phase 5: PanelLayoutManager owns editor geometry. Only semantic Effects-mode
    // class changes are layout inputs; manager-owned style/size outputs must not
    // feed back into another layout generation.
    let lastEffects=nodeEditor.classList.contains('node-effects-open');
    new MutationObserver(()=>{const next=nodeEditor.classList.contains('node-effects-open');if(next!==lastEffects){lastEffects=next;scheduleDockedMinimapInset();}})
      .observe(nodeEditor,{attributes:true,attributeFilter:['class']});}

  dock.addEventListener('pointerover',e=>{
    minimapLastPointerType=e.pointerType||minimapLastPointerType;minimapLastPointerPoint={x:e.clientX,y:e.clientY};minimapPointerInside=true;
    const settings=ensureMinimapSettings();if(e.pointerType==='touch'||settings.mode==='floating'||!settings.hoverEnabled)return;
    cancelMinimapClose();setMinimapDockOpen(true);});
  dock.addEventListener('pointerout',e=>{if(e.relatedTarget&&dock.contains(e.relatedTarget))return;minimapLastPointerPoint={x:e.clientX,y:e.clientY};minimapPointerInside=false;scheduleMinimapClose();});
  dock.addEventListener('pointerdown',e=>{minimapLastPointerType=e.pointerType||'';minimapKeyboardFocusInside=false;minimapPointerFocusUntil=Date.now()+180;});
  dock.addEventListener('pointerup',()=>{if(minimapLastPointerType==='touch')setTimeout(()=>{minimapLastPointerType='';},0);});
  dock.addEventListener('pointercancel',()=>{minimapLastPointerType='';});
  dock.addEventListener('focusin',()=>{
    if(Date.now()>minimapPointerFocusUntil)minimapKeyboardFocusInside=true;
    const settings=ensureMinimapSettings();if(minimapLastPointerType==='touch'||settings.mode==='floating'||!settings.hoverEnabled)return;
    cancelMinimapClose();setMinimapDockOpen(true);});
  dock.addEventListener('focusout',e=>{if(e.relatedTarget&&dock.contains(e.relatedTarget))return;minimapKeyboardFocusInside=false;scheduleMinimapClose();});
  toggle.addEventListener('click',e=>{
    e.stopPropagation();const noHover=window.matchMedia?.('(hover: none)').matches;
    if(minimapLastPointerType==='touch'||noHover)setMinimapDockOpen(!dock.classList.contains('is-open'),{force:true});
    else setMinimapHoverEnabled(!ensureMinimapSettings().hoverEnabled);
    minimapLastPointerType='';});
  pin?.addEventListener('click',e=>{e.stopPropagation();const next=!ensureMinimapSettings().pinned;setMinimapPinned(next,{releaseFocus:!next&&e.detail>0});});
  floatBtn?.addEventListener('click',e=>{e.stopPropagation();setMinimapMode('floating');});
  dockBack?.addEventListener('click',e=>{e.stopPropagation();setMinimapMode('docked');});
  dock.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const settings=ensureMinimapSettings();if(settings.mode==='floating'||settings.pinned)return;e.preventDefault();setMinimapDockOpen(false,{force:true});toggle.focus();});

  mapElements().viewport?.addEventListener('pointerdown',startMapGesture);
  area.addEventListener('pointerdown',startMapGesture);area.addEventListener('pointermove',e=>{
    moveMapGesture(e);
    if(!mapGesture){
      const nodeId=e.target?.closest?.('.minimap-node')?.dataset.nodeId;
      queueMiniNodeHover({x:e.clientX,y:e.clientY,nodeId:nodeId??null});
    }});
  area.addEventListener('pointerleave',hideMiniNodeTooltip);area.addEventListener('wheel',zoomFromMinimap,{passive:false});
  area.addEventListener('pointerup',e=>finishMapGesture(e));area.addEventListener('pointercancel',e=>finishMapGesture(e,true));area.addEventListener('lostpointercapture',e=>finishMapGesture(e,true));
  mapElements().viewport?.addEventListener('keydown',keyboardMoveViewport);

  const header=$('minimap-floating-header');
  header?.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;startFloatGesture(e,'move');});
  header?.addEventListener('pointermove',moveFloatGesture);header?.addEventListener('pointerup',finishFloatGesture);header?.addEventListener('pointercancel',finishFloatGesture);header?.addEventListener('lostpointercapture',finishFloatGesture);
  panel.querySelectorAll('.minimap-resize-handle').forEach(handle=>{
    handle.addEventListener('pointerdown',e=>startFloatGesture(e,'resize',handle.dataset.resizeDir||''));handle.addEventListener('pointermove',moveFloatGesture);
    handle.addEventListener('pointerup',finishFloatGesture);handle.addEventListener('pointercancel',finishFloatGesture);handle.addEventListener('lostpointercapture',finishFloatGesture);handle.addEventListener('keydown',keyboardResize);});

  document.addEventListener('pointermove',rememberMinimapPointer,{capture:true,passive:true});
  document.addEventListener('keydown',()=>{minimapLastPointerType='';minimapPointerFocusUntil=0;},{capture:true});

  window.addEventListener('resize',()=>{
    const settings=ensureMinimapSettings();
    if(settings.mode==='floating'){
      const next=normalizeFloatingRect(settings.floating,window.innerWidth,window.innerHeight);
      if(JSON.stringify(next)!==JSON.stringify(settings.floating)){beginModelCommit('Положение мини-карты',{presentationOnly:true});settings.floating=next;scheduleModelCommit('Положение мини-карты',{presentationOnly:true});}}
    hideMiniNodeTooltip();applyFloatingGeometry();scheduleDockedMinimapInset();scheduleMinimap();});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>scheduleMinimap()).observe(area);}

// Совместимость со старой точкой инициализации; обработчики уже ставит initMinimapDock.
export function attachMinimapClickHandler(){return undefined;}
