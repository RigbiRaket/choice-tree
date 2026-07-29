// src/ui/interactions.js — мышь на канвасе, делегирование кликов, горячие клавиши (этап 1.3)
import {S} from '../state.js';
import {attachPanZoom} from '../core/canvas.js';
import {getNode,getInConnsOrdered} from '../model/livegraph.js';
import {scheduleMinimap} from '../render/minimap.js';
import {$,canvas,svg,nodeEditor,connEditor,updateTransform,isEditingField} from './dom.js';
import {undo,redo} from './history.js';
import {clearHighlight,showPathVariants} from './pathpanel.js';
import {editNode,editConnection,positionConnEditor,updateConnNav,moveFocusNext,_navSwitchConn} from './editors.js';
import {createChildNode,createSiblingBelow,deleteNodeConfirm,copyNode,cutNode,pasteNode,insertNodeAfter,insertNodeBefore} from './nodeops.js';

// Pan/zoom — ядро (этап 2.2); здесь только предметные детали: что не считается
// началом панорамирования и сброс подсветки/редакторов при захвате канваса.
attachPanZoom({
  element:canvas,
  get:()=>({x:S.canvasOffsetX,y:S.canvasOffsetY,scale:S.scale}),
  set:t=>{S.canvasOffsetX=t.x;S.canvasOffsetY=t.y;S.scale=t.scale;},
  minScale:0.05,maxScale:6,
  shouldStartPan:e=>!(e.target.closest('g.node-group')||e.target.closest('.connection-group')||e.target.closest('.conn-ui-group')||e.target.closest('.editor-panel')||e.target.closest('.toolbar')||e.target.closest('#minimap-container')||e.target.closest('#path-variants-panel')),
  onPanStart:()=>{
    S.isDraggingCanvas=true;
    clearHighlight();nodeEditor.style.display='none';connEditor.style.display='none';},
  onPanEnd:()=>{S.isDraggingCanvas=false;},
  onChange:()=>{updateTransform();scheduleMinimap();}});
// Делегирование кликов по связям: один слушатель вместо N на каждую связь
svg.addEventListener('click',e=>{
  const grp=e.target.closest('.connection-group,.conn-ui-group');
  if(!grp)return;
  e.stopPropagation();
  if(e.target.closest('.conn-stats-btn'))return;
  const conn=S.connById.get(String(grp.dataset.connId));
  if(!conn)return;
  const to=getNode(conn.to);
  if(!to)return;
  S.selectedNodeId=to.id;S.activePathHash=null;S._lastForceConnId=conn.id;
  editNode(to);
  // Счётчик «N/M» и стрелки ‹ › обязаны показывать позицию именно открытой связи
  // в стабильном порядке (Проблемы9 задача 3) — иначе выбранная связь всегда «первая».
  const inc=getInConnsOrdered(to.id);
  const idx=inc.indexOf(conn);
  if(idx!==-1)S._currentConnIdx=idx;
  S._suppressNavReset=true;
  editConnection(conn);
  S._suppressNavReset=false;
  updateConnNav();
  positionConnEditor();
  showPathVariants(to.id,conn.id);});
// Общая логика выбора блока — из клика по канвасу и из стрелок клавиатуры (задача 2.2)
export function selectNode(node){
  S.selectedNodeId=node.id;S.activePathHash=null;S._lastForceConnId=null;
  editNode(node);
  const inc=getInConnsOrdered(node.id);
  if(inc.length>0){
    S._currentConnIdx=0;
    S._suppressNavReset=true;
    editConnection(inc[S._currentConnIdx]);
    S._suppressNavReset=false;
    updateConnNav();}else {connEditor.style.display='none';updateConnNav();}
  positionConnEditor();
  S._suppressNavReset=true;
  showPathVariants(node.id);
  S._suppressNavReset=false;}
canvas.addEventListener('click',e=>{
  if(S.isDraggingCanvas)return;
  let ng=e.target.closest('g.node-group');
  if(!ng){
    const all=document.elementsFromPoint(e.clientX,e.clientY);
    for(const el of all){const candidate=el.closest('g.node-group');if(candidate){ng=candidate;break;}}}
  if(!ng||e.target.closest('.node-icon-btn'))return;
  const nodeId=parseInt(ng.dataset.nodeId);
  const node=getNode(nodeId);
  if(!node)return;
  if(S.selectedNodeId===node.id){clearHighlight();nodeEditor.style.display='none';connEditor.style.display='none';return;}
  selectNode(node);});
// Навигация стрелками (задача 2.2): ближайший блок в выбранном направлении;
// поперечная разница весит втрое, чтобы двигаться по «своей» линии.
function navigateArrow(key){
  const cur=S.selectedNodeId!==null?getNode(S.selectedNodeId):null;
  if(!cur)return;
  const cx=cur.x+cur.width/2,cy=cur.y+cur.height/2;
  let best=null,bestScore=Infinity;
  for(const n of S.nodes){
    if(n.id===cur.id)continue;
    const dx=n.x+n.width/2-cx,dy=n.y+n.height/2-cy;
    let score;
    if(key==='ArrowRight'){if(dx<=0)continue;score=Math.abs(dy)*3+dx;}
    else if(key==='ArrowLeft'){if(dx>=0)continue;score=Math.abs(dy)*3-dx;}
    else if(key==='ArrowDown'){if(dy<=0)continue;score=Math.abs(dx)*3+dy;}
    else {if(dy>=0)continue;score=Math.abs(dx)*3-dy;}
    if(score<bestScore){bestScore=score;best=n;}}
  if(best)selectNode(best);}
document.addEventListener('keydown',e=>{
  const editing=isEditingField();
  const ctrl=e.ctrlKey||e.metaKey;
  const code=e.code;
  if(ctrl &&code==='KeyS'){e.preventDefault();$('export-json').click();return;}
  if(ctrl &&code==='KeyF'){e.preventDefault();const inp=$('search-input');inp.classList.remove('hidden');inp.focus();return;}
  if(ctrl &&code==='KeyZ' &&!e.shiftKey){e.preventDefault();undo();return;}
  if(ctrl &&(code==='KeyY' ||(code==='KeyZ' &&e.shiftKey))){e.preventDefault();redo();return;}
  if(editing){
    if(e.key==='Tab'){e.preventDefault();moveFocusNext();return;}
    if(ctrl &&e.key==='Enter'){e.preventDefault();document.activeElement.blur();return;}
    return;}
  if(e.key==='Delete'||e.key==='Backspace'){
    if(S.currentEditingConn &&connEditor.style.display!=='none'){e.preventDefault();$('delete-conn').click();return;}
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);
      if(n){e.preventDefault();if(n.id!==S.nodes[0].id)deleteNodeConfirm(n);}}
    return;}
  // Вклинивание блока (задача 2.1): Ctrl+Tab — справа, Ctrl+Shift+Tab — слева.
  // preventDefault обязателен: браузер может перехватывать Ctrl+Tab для вкладок.
  if(ctrl &&code==='Tab' &&!e.shiftKey){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);if(n)insertNodeAfter(n);}
    return;}
  if(ctrl &&code==='Tab' &&e.shiftKey){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);if(n)insertNodeBefore(n);}
    return;}
  // Навигация по блокам стрелками (задача 2.2)
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'||e.key==='ArrowUp'||e.key==='ArrowDown'){
    e.preventDefault();navigateArrow(e.key);return;}
  // Переключение и создание связей (задача 2.3): Alt+1 — следующая, Alt+2 — предыдущая,
  // Alt+3 — новая связь от выбранного блока (createChildNode)
  if(e.altKey &&code==='Digit1'){e.preventDefault();_navSwitchConn(+1);return;}
  if(e.altKey &&code==='Digit2'){e.preventDefault();_navSwitchConn(-1);return;}
  if(e.altKey &&code==='Digit3'){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);if(n)createChildNode(n);}
    return;}
  if(e.key==='Tab'){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);if(n)createChildNode(n);}
    return;}
  if(e.key==='Enter'){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);if(n)createSiblingBelow(n);}
    return;}
  if(ctrl &&code==='KeyC'){e.preventDefault();copyNode();return;}
  if(ctrl &&code==='KeyX'){e.preventDefault();cutNode();return;}
  if(ctrl &&code==='KeyV'){e.preventDefault();pasteNode();return;}
  if(e.key==='F2'){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);
      if(n){editNode(n);positionConnEditor();const t=$('node-title');t.focus();t.select();}}
    return;}});
