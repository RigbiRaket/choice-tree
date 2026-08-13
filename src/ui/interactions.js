// src/ui/interactions.js — мышь на канвасе, делегирование кликов, горячие клавиши (этап 1.3)
import {S} from '../state.js';
import {attachPanZoom} from '../core/canvas.js';
import {getNode,getInConnsOrdered} from '../model/livegraph.js';
import {scheduleMinimap} from '../render/minimap.js';
import {$,canvas,svg,nodeEditor,connEditor,updateTransform,isEditingField} from './dom.js';
import {undo,redo,flushPendingSaves} from './history.js';
import {clearHighlight,showPathVariants} from './pathpanel.js';
import {editNode,editConnection,positionConnEditor,updateConnNav,moveFocusNext,_navSwitchConn} from './editors.js';
import {setInspectorIntent,setInspectorActive,requestPanelLayout} from './panellayout.js';
import {createChildNode,createParallelConnectionFromContext,createSiblingBelow,deleteNodeConfirm,copyNode,cutNode,pasteNode,insertNodeAfter,insertNodeBefore} from './nodeops.js';
import {cancelCameraMotion} from './camera.js';

// Pan/zoom — ядро различает короткий tap и drag по экранному порогу.
// Настоящий pan сохраняет выбранный блок и focus-маршрут; обычный клик по
// пустому холсту очищает их. Открытые редакторы блоков и связей во время
// pan остаются открытыми: перемещение холста не является командой закрытия UI.
function clearCanvasSelection(){
  S.graphKeyboardFocusNodeId=null;S.graphKeyboardFocusConnId=null;
  clearHighlight();setInspectorIntent('node-editor',false,{request:false});setInspectorIntent('conn-editor',false,{request:false});nodeEditor.style.display='none';connEditor.style.display='none';requestPanelLayout('canvas-clear-inspectors');if(S.fx.syncToolbarState)S.fx.syncToolbarState();}
let suppressCanvasClickUntil=0;
attachPanZoom({
  element:canvas,
  get:()=>({x:S.canvasOffsetX,y:S.canvasOffsetY,scale:S.scale}),
  set:t=>{S.canvasOffsetX=t.x;S.canvasOffsetY=t.y;S.scale=t.scale;},
  dragThreshold:6,
  shouldStartPan:e=>!(e.target.closest('g.node-group')||e.target.closest('.connection-group')||e.target.closest('.conn-ui-group')||e.target.closest('.editor-panel')||e.target.closest('.toolbar')||e.target.closest('#minimap-dock')||e.target.closest('#path-variants-panel')),
  onPanStart:()=>{
    cancelCameraMotion();
    S.isDraggingCanvas=true;
    suppressCanvasClickUntil=performance.now()+150;},
  onPanEnd:()=>{S.isDraggingCanvas=false;},
  onTap:()=>clearCanvasSelection(),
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
  S.selectedNodeId=to.id;S.activePathHash=null;S._lastForceConnId=conn.id;S.graphKeyboardFocusNodeId=null;S.graphKeyboardFocusConnId=null;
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
  showPathVariants(to.id,conn.id);S.fx.syncGraphVisualStates?.();if(S.fx.syncToolbarState)S.fx.syncToolbarState();});
// Общая логика выбора блока — из клика по канвасу и из стрелок клавиатуры (задача 2.2)
export function selectNode(node,{keyboard=false}={}){
  S.selectedNodeId=node.id;S.activePathHash=null;S._lastForceConnId=null;
  S.graphKeyboardFocusNodeId=keyboard?node.id:null;S.graphKeyboardFocusConnId=null;
  editNode(node);
  const inc=getInConnsOrdered(node.id);
  if(inc.length>0){
    S._currentConnIdx=0;
    S._suppressNavReset=true;
    editConnection(inc[S._currentConnIdx]);
    S._suppressNavReset=false;
    updateConnNav();}else {setInspectorIntent('conn-editor',false,{request:false});connEditor.style.display='none';updateConnNav();}
  setInspectorActive('node-editor',{request:false});positionConnEditor();
  S._suppressNavReset=true;
  showPathVariants(node.id);
  S._suppressNavReset=false;S.fx.syncGraphVisualStates?.();if(S.fx.syncToolbarState)S.fx.syncToolbarState();}
canvas.addEventListener('click',e=>{
  if(S.isDraggingCanvas||performance.now()<suppressCanvasClickUntil)return;
  let ng=e.target.closest('g.node-group');
  if(!ng){
    const all=document.elementsFromPoint(e.clientX,e.clientY);
    for(const el of all){const candidate=el.closest('g.node-group');if(candidate){ng=candidate;break;}}}
  if(!ng||e.target.closest('.node-icon-btn'))return;
  const nodeId=parseInt(ng.dataset.nodeId);
  const node=getNode(nodeId);
  if(!node)return;
  if(S.selectedNodeId===node.id){clearCanvasSelection();return;}
  selectNode(node);});
// Навигация стрелками (задача 2.2): ближайший блок в выбранном направлении;
// поперечная разница весит втрое, чтобы двигаться по «своей» линии.
let parallelChordUntil=0;
document.addEventListener('keyup',e=>{if(e.key==='Alt')parallelChordUntil=0;});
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
  if(best)selectNode(best,{keyboard:true});}
document.addEventListener('keydown',e=>{
  const editing=isEditingField();
  const ctrl=e.ctrlKey||e.metaKey;
  const code=e.code;
  if(e.key==='Escape'){
    if(S.selectedNodeId!==null||S.activePathHash!==null||$('path-variants-panel').style.display!=='none'){e.preventDefault();clearCanvasSelection();}
    return;}
  if(ctrl &&code==='KeyS'){e.preventDefault();$('export-json').click();return;}
  if(ctrl &&code==='KeyF'){e.preventDefault();S.fx.setSettingsHubOpen?.(false);S.fx.setSearchOpen?.(true,{focus:true});return;}
  if(ctrl &&code==='KeyZ' &&!e.shiftKey){e.preventDefault();undo();return;}
  if(ctrl &&(code==='KeyY' ||(code==='KeyZ' &&e.shiftKey))){e.preventDefault();redo();return;}
  // Переключение входящих связей работает прямо из редактора. Перед сменой
  // связи фиксируем debounce-снимок, чтобы введённые значения не терялись.
  if(e.altKey &&code==='Digit1'){e.preventDefault();flushPendingSaves();_navSwitchConn(+1,{keyboard:true});return;}
  if(e.altKey &&code==='Digit2'){e.preventDefault();flushPendingSaves();_navSwitchConn(-1,{keyboard:true});return;}
  if(editing){
    if(e.key==='Tab'){e.preventDefault();moveFocusNext(e.shiftKey?-1:1);return;}
    if(ctrl &&e.key==='Enter'){e.preventDefault();document.activeElement.blur();return;}
    return;}
  if(e.key==='Delete'||e.key==='Backspace'){
    if(S.currentEditingConn &&connEditor.style.display!=='none'){e.preventDefault();$('delete-conn').click();return;}
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);
      if(n){e.preventDefault();if(n.id!==S.nodes[0].id)deleteNodeConfirm(n);}}
    return;}
  // Ctrl+Tab перехватывается браузером, поэтому используются доступные сочетания.
  if(ctrl &&e.shiftKey &&code==='KeyE'){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);if(n)insertNodeAfter(n);}
    return;}
  if(ctrl &&!e.shiftKey &&code==='KeyQ'){e.preventDefault();
    if(S.selectedNodeId!==null){const n=getNode(S.selectedNodeId);if(n)insertNodeBefore(n);}
    return;}
  // Задача 11.3: явно выбранная связь дублируется сразу Alt+3. Для блока
  // Alt+3 только «взводит» короткую комбинацию; ←/→ выбирает сторону связи.
  if(e.altKey &&code==='Digit3'){
    e.preventDefault();
    if(S._lastForceConnId!==null&&S._lastForceConnId!==undefined){parallelChordUntil=0;createParallelConnectionFromContext();}
    else if(S.selectedNodeId!==null)parallelChordUntil=performance.now()+1200;
    return;}
  if(e.altKey&&performance.now()<parallelChordUntil&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){
    e.preventDefault();const direction=e.key==='ArrowLeft'?'left':'right';parallelChordUntil=0;createParallelConnectionFromContext(direction);return;}
  // Навигация по блокам стрелками (задача 2.2)
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'||e.key==='ArrowUp'||e.key==='ArrowDown'){
    e.preventDefault();navigateArrow(e.key);return;}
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
