// src/ui/pathpanel.js — подсветка путей на графе и панель вариантов путей
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {getNode,getPathsToNodeAsync,getPathsToConnAsync,getPathsToNodeByKeyEventsAsync,getPathsToNodeByKeyEventsPrioritizedAsync,getPathsToConnByKeyEventsAsync,getPathHash} from '../model/livegraph.js';
import {$} from './dom.js';
import {_getNodeStrokeForReset} from './palette.js';
import {_resetHighlightVisuals} from '../render/svg.js';
import {filterPathsByKeyEvents,canGraphMatchKeyEvents} from '../model/pathfilters.js';
import {achievementEarnedOnPath,getAchievementPathEvents,prepareAchievementPathEntries,countPreparedAchievementsEarnedOnPath} from '../model/achievements.js';
import {createIcon,setIconText,setIconTooltip} from './icons.js';
import {requestPanelLayout,whenPanelLayoutStable} from './panellayout.js';

let pathVariantsContextKey=null;
let maxAchievementsWorkEpoch=0;
const maxAchievementsCache=new Map();
const PATH_MAX_WORK_SLICE_MS=8;
function cancelMaxAchievementsWork(){maxAchievementsWorkEpoch++;}
function yieldPathWork(){
  const scheduler=/** @type {any} */(globalThis).scheduler;
  if(scheduler&&typeof scheduler.yield==='function')return scheduler.yield();
  return new Promise(resolve=>setTimeout(resolve,0));}
async function rankAchievementPathsCooperatively(paths,preparedEntries,targetNodeId,achCtx,epoch){
  let bestPath=null,bestCount=-1,sliceStart=performance.now();
  for(let i=0;i<paths.length;i++){
    if(epoch!==maxAchievementsWorkEpoch)return{cancelled:true,bestPath:null,bestCount:-1};
    const count=countPreparedAchievementsEarnedOnPath(paths[i],targetNodeId,preparedEntries,achCtx);
    if(count>bestCount){bestCount=count;bestPath=paths[i];}
    if(performance.now()-sliceStart>=PATH_MAX_WORK_SLICE_MS){await yieldPathWork();sliceStart=performance.now();}}
  return{cancelled:false,bestPath,bestCount};}
function rememberMaxAchievementPath(key,path){
  if(!path)return;maxAchievementsCache.delete(key);maxAchievementsCache.set(key,path);
  while(maxAchievementsCache.size>8)maxAchievementsCache.delete(maxAchievementsCache.keys().next().value);}

export function clearHighlight(){
  cancelMaxAchievementsWork();
  S.pathKeyFilters=[];S.excludedAchievements=[];S.includedAchievements=[];
  S.showKeyEventSearch=false;S.showExcludeAchSearch=false;S.showIncludeAchSearch=false;
  S.pathFilterAvailable=false;S.pathFilterUnavailable=false;
  _resetHighlightVisuals();
  pathVariantsContextKey=null;S.activePathHash=null;S.activePathTone='default';S.activePathSnapshot=null;S.pathDisplayMode='neutral';S.selectedNodeId=null;S._lastForceConnId=null;S.graphKeyboardFocusNodeId=null;S.graphKeyboardFocusConnId=null;
  const panel=$('path-variants-panel');panel.style.display='none';delete panel.dataset.layoutPending;
  S.fx.updateEditorSideLayout?.();_syncGraphVisuals();}
export function softClearHighlight(){
  cancelMaxAchievementsWork();
  S.pathKeyFilters=[];S.excludedAchievements=[];S.includedAchievements=[];
  S.showKeyEventSearch=false;S.showExcludeAchSearch=false;S.showIncludeAchSearch=false;
  S.pathFilterAvailable=false;S.pathFilterUnavailable=false;
  pathVariantsContextKey=null;S.activePathHash=null;S.activePathTone='default';S.activePathSnapshot=null;S.pathDisplayMode='neutral';S._lastForceConnId=null;
  _resetHighlightVisuals();
  const panel=$('path-variants-panel');panel.style.display='none';delete panel.dataset.layoutPending;
  S.fx.updateEditorSideLayout?.();_syncGraphVisuals();}
// Кнопка закрытия панели путей. Раньше в шаблоне был onclick="clearHighlight()" —
// после сборки в IIFE глобальной clearHighlight нет, клик падал с ReferenceError,
// и зелёная подсветка путей оставалась на графе (Проблемы4 п.6).
$('path-variants-close').onclick=()=>clearHighlight();

// Нативный wheel в компактной панели перескакивает сразу через несколько строк.
// Сохраняем обычную инерцию трекпада, но уменьшаем дискретный шаг колеса мыши.
const pathVariantsPanel=$('path-variants-panel');
const pathVariantsList=$('path-variants-list');
const PATH_VARIANTS_WHEEL_FACTOR=0.55;
function syncPathVariantsPlacement(){requestPanelLayout('path-placement');}
function schedulePathVariantsPlacement(){requestPanelLayout('path-placement');}
window.addEventListener('resize',schedulePathVariantsPlacement,{passive:true});
pathVariantsList.addEventListener('wheel',event=>{
  if(event.ctrlKey||!event.deltaY||pathVariantsList.scrollHeight<=pathVariantsList.clientHeight)return;
  if(event.deltaMode===0&&Math.abs(event.deltaY)<40)return;
  const unit=event.deltaMode===1?16:event.deltaMode===2?pathVariantsList.clientHeight:1;
  const delta=event.deltaY*unit*PATH_VARIANTS_WHEEL_FACTOR;
  const maxScroll=Math.max(0,pathVariantsList.scrollHeight-pathVariantsList.clientHeight);
  const next=Math.max(0,Math.min(maxScroll,pathVariantsList.scrollTop+delta));
  if(next===pathVariantsList.scrollTop)return;
  event.preventDefault();
  pathVariantsList.scrollTop=next;
},{passive:false});

function pathPanelReducedMotion(){return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;}
function revealPathControl(selector){
  const target=pathVariantsList.querySelector(selector);
  if(!target)return;
  const commit=async()=>{
    await whenPanelLayoutStable();
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    if(!target.isConnected||pathVariantsPanel.style.display==='none')return;
    const host=pathVariantsList,hr=host.getBoundingClientRect(),tr=target.getBoundingClientRect();
    const maxScroll=Math.max(0,host.scrollHeight-host.clientHeight);
    const desired=host.scrollTop+(tr.top-hr.top)-Math.max(12,Math.min(hr.height*.34,(hr.height-tr.height)/2));
    const top=Math.max(0,Math.min(maxScroll,desired));
    if(typeof host.scrollTo==='function')host.scrollTo({top,behavior:pathPanelReducedMotion()?'auto':'smooth'});else host.scrollTop=top;
    host.dataset.autoReveal='key-events';
  };
  void commit();
}

function _getConnHighlightPath(g){
  const route=g.querySelector('.connection-highlight-route');
  if(route){
    route.style.display='';
    const normal=g.querySelector('.connection-line');
    if(normal)normal.style.visibility='hidden';}
  return route||g.querySelector('.connection-line')||g.querySelector('path');}
function _getConnNormalPath(g){
  const route=g.querySelector('.connection-highlight-route');
  if(route)route.style.display='none';
  const normal=g.querySelector('.connection-line')||g.querySelector('path');
  if(normal)normal.style.visibility='';
  return normal;}
const CROSS_CHAPTER_DASH='10 6';
function _connDash(g,fallback='none'){return g?.dataset.cross==='1'?CROSS_CHAPTER_DASH:fallback;}

const GRAPH_ROUTE_CLASSES=['graph-route-valid','graph-route-invalid','graph-route-effects','graph-route-achievements'];
function _setGraphRouteClass(g,kind=null){
  GRAPH_ROUTE_CLASSES.forEach(c=>g.classList.remove(c));
  if(kind)g.classList.add(`graph-route-${kind}`);
  g.classList.toggle('graph-unavailable',kind==='unavailable');
}
function _routeMarker(kind){
  if(kind==='valid')return 'url(#arrow-valid)';
  if(kind==='invalid')return 'url(#arrow-invalid)';
  if(kind==='effects')return 'url(#arrow-effects)';
  if(kind==='achievements')return 'url(#arrow-achievements)';
  return 'url(#arrow)';
}
function _syncGraphVisuals(){S.fx.syncGraphVisualStates?.();}

export function highlightAllPaths(all,targetId){
  const vN=new Set(),vC=new Set(),iN=new Set(),iC=new Set();
  all.forEach(p=>{
    const pN=p.steps.map(s=>s.nodeId),pC=p.steps.map(s=>String(s.connId));
    if(p.isFullyValid){pN.forEach(id=>vN.add(id));pC.forEach(id=>vC.add(id));vN.add(targetId);}
    else{pN.forEach(id=>iN.add(id));pC.forEach(id=>iC.add(id));iN.add(targetId);}});
  vN.forEach(id=>iN.delete(id));vC.forEach(id=>iC.delete(id));
  document.querySelectorAll('g.node-group').forEach(g=>{
    const nid=parseInt(g.dataset.nodeId),r=g.querySelector('.node-rect');if(!r)return;
    if(vN.has(nid)){r.setAttribute('stroke',S.isDarkMode?'#59D27A':'#2F7F45');r.setAttribute('stroke-width','4');r.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'valid');}
    else if(iN.has(nid)){r.setAttribute('stroke',S.isDarkMode?'#E15A57':'#A53032');r.setAttribute('stroke-width','3');r.setAttribute('stroke-dasharray','8 4');g.style.opacity='0.6';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'invalid');}
    else{const n=getNode(nid);r.setAttribute('stroke',_getNodeStrokeForReset(n));r.setAttribute('stroke-width','2.5');r.setAttribute('stroke-dasharray',n?.isSpoiler&&!S.allSpoilersVisible?'5 3':'none');g.style.opacity='0.12';g.classList.add('focus-dimmed');_setGraphRouteClass(g,'unavailable');}});
  document.querySelectorAll('.connection-group').forEach(g=>{
    const cid=g.dataset.connId;
    if(vC.has(cid)){const p=_getConnHighlightPath(g);if(!p)return;p.setAttribute('stroke',S.isDarkMode?'#59D27A':'#2F7F45');p.setAttribute('stroke-width','4');p.setAttribute('stroke-dasharray',_connDash(g,'none'));p.setAttribute('marker-end',_routeMarker('valid'));g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'valid');}
    else if(iC.has(cid)){const p=_getConnHighlightPath(g);if(!p)return;p.setAttribute('stroke',S.isDarkMode?'#E15A57':'#A53032');p.setAttribute('stroke-width','3');p.setAttribute('stroke-dasharray',_connDash(g,'8 4'));p.setAttribute('marker-end',_routeMarker('invalid'));g.style.opacity='0.6';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'invalid');}
    else{const p=_getConnNormalPath(g);if(!p)return;p.setAttribute('stroke',S.isDarkMode?'#888':'#555');p.setAttribute('stroke-width','3');p.setAttribute('stroke-dasharray',_connDash(g,'none'));g.style.opacity='0.12';g.classList.add('focus-dimmed');_setGraphRouteClass(g,'unavailable');}});
  document.querySelectorAll('.conn-ui-group').forEach(g=>{
    const cid=g.dataset.connId;
    if(vC.has(cid)||iC.has(cid)){g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else{g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  _highlightAchievementConns(targetId);_syncGraphVisuals();}
function pathToneStyle(tone,isValid){
  if(tone==='effects')return {color:S.isDarkMode?'#60a5fa':'#1d4ed8',dash:isValid?'none':'7 4',width:'5'};
  if(tone==='achievements')return {color:S.isDarkMode?'#facc15':'#a16207',dash:isValid?'none':'7 4',width:'5'};
  return {color:isValid?(S.isDarkMode?'#59D27A':'#2F7F45'):(S.isDarkMode?'#E15A57':'#A53032'),dash:isValid?'none':'8 4',width:'4'};}
export function highlightSpecificPath(pObj,targetId,tone='default'){
  const pC=new Set((pObj.steps||[]).map(s=>String(s.connId)));
  const pN=new Set((pObj.steps||[]).map(s=>s.nodeId));
  if(targetId)pN.add(targetId);
  const style=pathToneStyle(tone,!!pObj.isFullyValid),col=style.color;
  const routeKind=tone==='effects'?'effects':tone==='achievements'?'achievements':pObj.isFullyValid?'valid':'invalid';
  document.querySelectorAll('g.node-group').forEach(g=>{
    const nid=parseInt(g.dataset.nodeId),r=g.querySelector('.node-rect');if(!r)return;
    if(pN.has(nid)){r.setAttribute('stroke',col);r.setAttribute('stroke-width',style.width);r.setAttribute('stroke-dasharray',style.dash);g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,routeKind);}
    else{const n=getNode(nid);r.setAttribute('stroke',_getNodeStrokeForReset(n));r.setAttribute('stroke-width','2.5');r.setAttribute('stroke-dasharray',n?.isSpoiler&&!S.allSpoilersVisible?'5 3':'none');g.style.opacity='0.12';g.classList.add('focus-dimmed');_setGraphRouteClass(g,'unavailable');}});
  document.querySelectorAll('.connection-group').forEach(g=>{
    const cid=g.dataset.connId;
    if(pC.has(cid)){const p=_getConnHighlightPath(g);if(!p)return;p.setAttribute('stroke',col);p.setAttribute('stroke-width',style.width);p.setAttribute('stroke-dasharray',_connDash(g,style.dash));p.setAttribute('marker-end',_routeMarker(routeKind));g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,routeKind);}
    else{const p=_getConnNormalPath(g);if(!p)return;p.setAttribute('stroke',S.isDarkMode?'#888':'#555');p.setAttribute('stroke-width','3');p.setAttribute('stroke-dasharray',_connDash(g,'none'));g.style.opacity='0.12';g.classList.add('focus-dimmed');_setGraphRouteClass(g,'unavailable');}});
  document.querySelectorAll('.conn-ui-group').forEach(g=>{
    if(pC.has(g.dataset.connId)){g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else{g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  if(tone==='default')_highlightAchievementConns(targetId);_syncGraphVisuals();}
function syncFavoriteSaveButton(){
  document.querySelectorAll('#path-variants-list .pv-save-favorite').forEach(btn=>{
    btn.disabled=!(S.activePathSnapshot&&S.activePathHash!=='ALL');
    const tooltip=btn.disabled?t('favoriteNeedSpecific'):t('favoriteSavePath');
    btn.dataset.tooltip=tooltip;btn.setAttribute('aria-label',tooltip);});}

function syncPathModeButtons(){
  document.querySelectorAll('#path-variants-list .pv-ctrl-mode').forEach(btn=>{
    const active=btn.classList.contains('pv-mode-all')
      ?S.pathDisplayMode==='all'
      :btn.classList.contains('pv-mode-max')&&S.pathDisplayMode==='maxAchievements';
    btn.classList.toggle('is-active',active);
    btn.setAttribute('aria-pressed',String(active));});
}
export function activateSpecificPath(pObj,targetId,tone='default',mode='neutral'){
  S.pathDisplayMode=mode;
  S.activePathHash=getPathHash(pObj);S.activePathTone=tone;S.activePathSnapshot=pObj;
  highlightSpecificPath(pObj,targetId,tone);
  document.querySelectorAll('#path-variants-list .pv-path-btn').forEach(btn=>{
    const active=btn.dataset.pathHash===S.activePathHash;
    btn.style.opacity=active?'1':'0.5';btn.style.fontWeight=active?'bold':'normal';});
  syncPathModeButtons();
  syncFavoriteSaveButton();
  if(S.fx.renderNodeEffectsPanel)S.fx.renderNodeEffectsPanel();}
export function _highlightAchievementConns(targetId){
  const node=getNode(targetId);
  if(!node||!node.achievements)return;
  // Один сбор селекторов вместо querySelectorAll на каждое достижение;
  // жёлтым выделяются и связи (pathType='conn'), и блоки (pathType='node' — Проблемы4 п.2)
  const cids=new Set(),nids=new Set();
  node.achievements.forEach(ach=>getAchievementPathEvents(ach).forEach(event=>{
    if(event.type==='conn')cids.add(String(event.id));
    if(event.type==='node')nids.add(String(event.id));}));
  if(cids.size){
    document.querySelectorAll('.connection-group').forEach(g=>{
      if(cids.has(g.dataset.connId)){
        const p=_getConnHighlightPath(g);
        if(p){p.setAttribute('stroke','#eab308');p.setAttribute('stroke-width','4');p.setAttribute('stroke-dasharray',_connDash(g,'none'));p.setAttribute('marker-end',_routeMarker('achievements'));g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'achievements');}}});
    document.querySelectorAll('.conn-ui-group').forEach(g=>{
      if(cids.has(g.dataset.connId)){g.style.opacity='1';g.classList.remove('focus-dimmed');}});}
  if(nids.size){
    document.querySelectorAll('g.node-group').forEach(g=>{
      if(nids.has(String(g.dataset.nodeId))){
        const r=g.querySelector('.node-rect');
        if(r){r.setAttribute('stroke','#eab308');r.setAttribute('stroke-width','4');r.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'achievements');}}});}}

function highlightAchievementPathSet(paths,targetId){
  const nodes=new Set(),conns=new Set();
  (paths||[]).forEach(path=>{(path.steps||[]).forEach(step=>{nodes.add(String(step.nodeId));conns.add(String(step.connId));});nodes.add(String(targetId));});
  document.querySelectorAll('g.node-group').forEach(g=>{
    const active=nodes.has(String(g.dataset.nodeId)),r=g.querySelector('.node-rect');if(!r)return;
    if(active){r.setAttribute('stroke','#eab308');r.setAttribute('stroke-width','4');r.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'achievements');}
    else{g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  document.querySelectorAll('.connection-group').forEach(g=>{
    const active=conns.has(String(g.dataset.connId)),p=active?_getConnHighlightPath(g):_getConnNormalPath(g);if(!p)return;
    if(active){p.setAttribute('stroke','#eab308');p.setAttribute('stroke-width','4');p.setAttribute('stroke-dasharray',_connDash(g,'none'));p.setAttribute('marker-end',_routeMarker('achievements'));g.style.opacity='1';g.classList.remove('focus-dimmed');_setGraphRouteClass(g,'achievements');}
    else{g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  document.querySelectorAll('.conn-ui-group').forEach(g=>{const active=conns.has(String(g.dataset.connId));g.style.opacity=active?'1':'0.12';g.classList.toggle('focus-dimmed',!active);});
}

/** Показать все пути, содержащие упорядоченную цепочку достижения, жёлтым. */
export async function showAchievementSpecificPaths(targetNodeId,ach){
  const events=getAchievementPathEvents(ach);
  S.selectedNodeId=targetNodeId;S._lastForceConnId=null;
  S.pathKeyFilters=events.map(event=>({...event,label:event.label||''}));
  S.activePathHash='ACHIEVEMENT_PATHS';S.activePathTone='achievements';S.activePathSnapshot=null;S.pathDisplayMode='neutral';
  // Это визуализация выбранной цепочки, а не проверка получения достижения:
  // жёлтым показываются все структурно подходящие маршруты. Собственные
  // требования учитываются отдельно фильтрами достижений и walkthrough.
  const paths=await getPathsToNodeByKeyEventsAsync(targetNodeId,events);
  await showPathVariants(targetNodeId,null,{preserveHighlight:true});
  highlightAchievementPathSet(paths,targetNodeId);
  return paths;
}

function ensurePathFilterArrays(){
  if(!Array.isArray(S.pathKeyFilters))S.pathKeyFilters=[];
  if(!Array.isArray(S.excludedAchievements))S.excludedAchievements=[];
  if(!Array.isArray(S.includedAchievements))S.includedAchievements=[];
}
export async function showPathVariants(targetNodeId,forceSelectConnId=null,options={}){
  cancelMaxAchievementsWork();
  ensurePathFilterArrays();
  const preserveHighlight=!!options.preserveHighlight,revealKeyEvents=!!options.revealKeyEvents;
  const contextKey=String(targetNodeId)+'::'+String(forceSelectConnId??'');
  if(pathVariantsContextKey!==null&&pathVariantsContextKey!==contextKey&&!preserveHighlight){S.pathDisplayMode='neutral';S.activePathHash=null;S.activePathTone='default';S.activePathSnapshot=null;}
  pathVariantsContextKey=contextKey;
  const panel=$('path-variants-panel'),list=$('path-variants-list'),spinner=$('path-variants-spinner');
  list.innerHTML='';
  list.style.display='none';
  spinner.style.display='block';
  // Не показываем панель в её базовой центральной позиции на один кадр. Сначала
  // даём editormode разложить открытые настройки/редактор, затем измеряем уже
  // окончательную свободную колонку и только после этого раскрываем панель.
  panel.dataset.layoutPending='true';
  panel.style.visibility='hidden';
  panel.style.display='block';
  requestPanelLayout('path-open');
  whenPanelLayoutStable().then(()=>{if(panel.style.display!=='none'){delete panel.dataset.layoutPending;panel.style.visibility='';}});
  setTimeout(()=>{if(panel.style.display!=='none'){delete panel.dataset.layoutPending;panel.style.visibility='';}},500);
  $('path-variants-title').textContent=forceSelectConnId
    ?t('pathsToConn')
    :t('pathsToNode');
  const keyEvents=S.pathKeyFilters.map(event=>({type:event.type,id:event.id}));
  const fetchedPaths=keyEvents.length
    ?(forceSelectConnId
      ?await getPathsToConnByKeyEventsAsync(forceSelectConnId,keyEvents)
      :await getPathsToNodeByKeyEventsAsync(targetNodeId,keyEvents))
    :(forceSelectConnId
      ?await getPathsToConnAsync(forceSelectConnId)
      :await getPathsToNodeAsync(targetNodeId));
  const allPaths=[...fetchedPaths];allPaths.truncated=!!fetchedPaths.truncated;
  const preferredPath=options.preferredPath;
  if(preferredPath&&Array.isArray(preferredPath.steps)){
    const preferredHash=getPathHash(preferredPath);
    if(!allPaths.some(path=>getPathHash(path)===preferredHash))allPaths.unshift(preferredPath);}
  spinner.style.display='none';
  list.style.display='block';
  if(!allPaths.length){panel.style.display='none';delete panel.dataset.layoutPending;panel.style.visibility='';S.fx.updateEditorSideLayout?.();highlightSpecificPath({steps:[],isFullyValid:false},targetNodeId);return;}
  const filterBar=document.createElement('div');
  filterBar.className='pv-filterbar';
  const mkToggleBtn=(label,active,onClick,iconName,activeClass='on-green')=>{
    const b=document.createElement('button');
    if(iconName)setIconText(b,iconName,label);else b.textContent=label;
    b.className='pv-chip'+(active?' '+activeClass:'');
    b.onclick=()=>{onClick(b);};
    return b;};
  filterBar.appendChild(mkToggleBtn(t('filterAvailable'),S.pathFilterAvailable,()=>{
    const next=!S.pathFilterAvailable;S.pathFilterAvailable=next;if(next)S.pathFilterUnavailable=false;showPathVariants(targetNodeId,forceSelectConnId);},'success','on-green'));
  filterBar.appendChild(mkToggleBtn(t('filterUnavailable'),S.pathFilterUnavailable,()=>{
    const next=!S.pathFilterUnavailable;S.pathFilterUnavailable=next;if(next)S.pathFilterAvailable=false;showPathVariants(targetNodeId,forceSelectConnId);},'warning','on-red'));
  const keyEvtToggle=document.createElement('button');
  keyEvtToggle.className='pv-chip'+(S.showKeyEventSearch||S.pathKeyFilters.length?' on-blue':'');
  setIconText(keyEvtToggle,'path',t('keyEvents')+(S.pathKeyFilters.length?` (${S.pathKeyFilters.length})`:''));
  keyEvtToggle.onclick=async()=>{const opening=!S.showKeyEventSearch;S.showKeyEventSearch=opening;await showPathVariants(targetNodeId,forceSelectConnId,{revealKeyEvents:opening});};
  filterBar.appendChild(keyEvtToggle);
  const exclAchToggle=document.createElement('button');
  exclAchToggle.className='pv-chip pv-chip-achievement-filter'+(S.showExcludeAchSearch||S.excludedAchievements.length?' on-amber':'');
  setIconText(exclAchToggle,'filter',t('excludeAchs')+(S.excludedAchievements.length?` (${S.excludedAchievements.length})`:''));
  exclAchToggle.onclick=()=>{S.showExcludeAchSearch=!S.showExcludeAchSearch;showPathVariants(targetNodeId,forceSelectConnId);};
  filterBar.appendChild(exclAchToggle);
  // Проблемы4 п.5: «Выбрать достижения» — оставить только пути, где они получаются
  const inclAchToggle=document.createElement('button');
  inclAchToggle.className='pv-chip pv-chip-achievement-filter'+(S.showIncludeAchSearch||S.includedAchievements.length?' on-green':'');
  setIconText(inclAchToggle,'achievement',t('includeAchs')+(S.includedAchievements.length?` (${S.includedAchievements.length})`:''));
  inclAchToggle.onclick=()=>{S.showIncludeAchSearch=!S.showIncludeAchSearch;showPathVariants(targetNodeId,forceSelectConnId);};
  filterBar.appendChild(inclAchToggle);
  list.appendChild(filterBar);
  if(S.showKeyEventSearch||S.pathKeyFilters.length){    const keySection=document.createElement('div');
    keySection.className='pv-section-blue';
    if(S.pathKeyFilters.length){
      const chain=document.createElement('div');chain.className='pv-chain';
      const chainLbl=document.createElement('span');chainLbl.className='pv-chain-lbl';chainLbl.textContent=t('chainLbl');
      chain.appendChild(chainLbl);
      S.pathKeyFilters.forEach((kf,ki)=>{
        if(ki>0){const arr=document.createElement('span');arr.className='pv-chain-arrow';arr.textContent='→';chain.appendChild(arr);}
        const tag=document.createElement('div');tag.className='pv-tag';
        tag.innerHTML=`<span>${kf.label}</span>`;
        const rm=document.createElement('button');rm.className='icon-only';rm.appendChild(createIcon('close'));setIconTooltip(rm,t('clearAll'));
        rm.onclick=()=>{S.pathKeyFilters.splice(ki,1);showPathVariants(targetNodeId,forceSelectConnId);};
        tag.appendChild(rm);chain.appendChild(tag);});
      const clearAll=document.createElement('button');clearAll.textContent=t('clearAll');
      clearAll.className='pv-clear';
      clearAll.onclick=()=>{S.pathKeyFilters=[];showPathVariants(targetNodeId,forceSelectConnId);};
      chain.appendChild(clearAll);
      keySection.appendChild(chain);}
    if(S.showKeyEventSearch){
      const srchWrap=document.createElement('div');srchWrap.className='pv-search-wrap';
      const srchInp=document.createElement('input');
      srchInp.type='text';
      srchInp.placeholder=S.pathKeyFilters.length
        ?t('keySearchNext')
        :t('keySearch');
      srchInp.className='pv-search-input pv-key-events-input';
      const srchDrop=document.createElement('div');
      srchDrop.className='pv-search-drop';
      const getEventMatches=(q)=>{
        if(!q)return [];
        const ql=q.toLowerCase(),res=[];
        S.nodes.forEach(n=>{
          if(n.title.toLowerCase().includes(ql)||n.chapter?.toLowerCase().includes(ql)||(n.achievements||[]).some(a=>a.text&&a.text.toLowerCase().includes(ql)))
            res.push({type:'node',id:n.id,label:n.title,sub:`Блок · ${n.chapter||''}`});});
        S.connections.forEach(c=>{
          if(c.label1.toLowerCase().includes(ql)){
            const to=getNode(c.to);
            res.push({type:'conn',id:c.id,label:c.label1,sub:`Связь → ${to?.title||''}`});}});
        const score=m=>{
          const label=String(m.label||'').toLowerCase();
          if(label===ql)return 0;
          if(label.startsWith(ql))return 1;
          return 2;};
        return res
          .filter(m=>canGraphMatchKeyEvents(S.nodes,S.outConnsMap,S.inConnsMap,targetNodeId,forceSelectConnId,[...S.pathKeyFilters,m]))
          .sort((a,b)=>score(a)-score(b)||String(a.label).localeCompare(String(b.label),'ru-RU')||(a.type==='conn'?-1:1))
          .slice(0,12);};
      srchInp.oninput=()=>{
        const q=srchInp.value.trim(),matches=getEventMatches(q);
        srchDrop.innerHTML='';
        if(!matches.length){srchDrop.style.display='none';return;}
        matches.forEach(m=>{
          const it=document.createElement('div');
          it.className='pv-search-item';
          it.dataset.eventType=m.type;it.dataset.eventId=String(m.id);
          const title=document.createElement('div');title.className='pv-search-item-title';title.appendChild(createIcon(m.type==='conn'?'add-connection':'add-node'));const titleText=document.createElement('span');titleText.textContent=m.label;title.appendChild(titleText);
          const sub=document.createElement('div');sub.className='pv-search-item-sub';sub.textContent=m.sub;it.appendChild(title);it.appendChild(sub);
          it.onmousedown=e=>{
            e.preventDefault();
            S.pathKeyFilters.push(m);
            srchInp.value='';srchDrop.style.display='none';
            showPathVariants(targetNodeId,forceSelectConnId);};
          srchDrop.appendChild(it);});
        srchDrop.style.display='block';};
      srchInp.onblur=()=>setTimeout(()=>srchDrop.style.display='none',150);
      srchWrap.appendChild(srchInp);srchWrap.appendChild(srchDrop);
      keySection.appendChild(srchWrap);}
    list.appendChild(keySection);}
  /* ===== Фильтры по достижениям (Проблемы4 п.3–5).
     Ключ выбора — "nodeId::index": адресует КОНКРЕТНОЕ достижение, а не блок
     (раньше блок с двумя достижениями показывал только первое — п.4).
     Поиск — по всем полям достижения: название, описание Steam, «как получить»,
     плюс заголовок блока (п.3). Общий конструктор секции — для «Исключить»
     (пути с достижением отбрасываются) и «Выбрать» (остаются только пути с ним, п.5). ===== */
  const allAchEntries=[];
  S.nodes.forEach(n=>(n.achievements||[]).forEach((a,i)=>{
    if(a&&a.text)allAchEntries.push({key:`${n.id}::${i}`,node:n,ach:a});}));
  const achEntryByKey=new Map(allAchEntries.map(e=>[e.key,e]));
  const achCtx={initialStats:S.initialStats,connections:S.connections,chapterSettings:S.chapterSettings,connById:S.connById};
  const achEarned=(p,e)=>achievementEarnedOnPath(p,targetNodeId,e,achCtx);
  const appendUniquePaths=(target,lists)=>{
    const known=new Set(target.map(getPathHash));
    (lists||[]).forEach(list=>(list||[]).forEach(path=>{const hash=getPathHash(path);if(!known.has(hash)){known.add(hash);target.push(path);}}));};
  const achievementPathTasks=entry=>{
    if(forceSelectConnId)return [];
    const events=getAchievementPathEvents(entry.ach),eventKey=events.map(event=>event.type[0]+':'+String(event.id)).join('|'),tasks=[];
    if(events.length)tasks.push({key:'events:'+eventKey,run:()=>getPathsToNodeByKeyEventsAsync(targetNodeId,events)});
    (entry.ach.requirements||[]).forEach(req=>{
      const hasNumber=req&&req.type!=='text'&&req.value!==undefined&&req.value!==null&&String(req.value).trim()!=='';
      if(!hasNumber||!req.stat)return;
      const op=String(req.operator||'>=');
      const dirs=(op==='='||op==='=='||op==='!='||op==='≠')?['max','min']:[(op==='<='||op==='<'||op==='≤')?'min':'max'];
      dirs.forEach(direction=>{const stat=String(req.stat);tasks.push({key:'priority:'+direction+':'+stat+':'+eventKey,run:()=>getPathsToNodeByKeyEventsPrioritizedAsync(targetNodeId,events,{stat,direction})});});});
    return tasks;};
  const collectAchievementPathLists=async(entries,epoch=null)=>{
    const unique=new Map();for(const entry of entries)for(const task of achievementPathTasks(entry))if(!unique.has(task.key))unique.set(task.key,task);
    const lists=[];
    for(const task of unique.values()){
      if(epoch!==null&&epoch!==maxAchievementsWorkEpoch)return{cancelled:true,lists};
      await yieldPathWork();
      if(epoch!==null&&epoch!==maxAchievementsWorkEpoch)return{cancelled:true,lists};
      lists.push(await task.run());}
    return{cancelled:false,lists};};
  // Для включённых достижений расширяем ограниченный базовый список целевыми
  // DFS-запросами. Иначе реальный путь с Грегором=4 мог находиться после 800-го.
  if(S.includedAchievements.length&&!forceSelectConnId){
    const entries=S.includedAchievements.map(k=>achEntryByKey.get(k)).filter(Boolean);
    const gathered=await collectAchievementPathLists(entries);appendUniquePaths(allPaths,gathered.lists);}
  const applyAchievementFilters=source=>{
    let filtered=source.filter(p=>{
      if(S.pathFilterAvailable&&p.isFullyValid)return true;
      if(S.pathFilterUnavailable&&!p.isFullyValid)return true;
      if(!S.pathFilterAvailable&&!S.pathFilterUnavailable)return true;
      return false;});
    if(S.excludedAchievements.length){const excl=S.excludedAchievements.map(k=>achEntryByKey.get(k)).filter(Boolean);filtered=filtered.filter(p=>!excl.some(e=>achEarned(p,e)));}
    if(S.includedAchievements.length){const incl=S.includedAchievements.map(k=>achEntryByKey.get(k)).filter(Boolean);filtered=filtered.filter(p=>incl.every(e=>achEarned(p,e)));}
    if(S.pathKeyFilters.length)filtered=filterPathsByKeyEvents(filtered,targetNodeId,S.pathKeyFilters);
    filtered.sort((a,b)=>a.isFullyValid!==b.isFullyValid?(a.isFullyValid?-1:1):a.steps.length-b.steps.length);
    return filtered;};
  const mkAchSection=(cls,lblText,selected,tagCls)=>{
    const section=document.createElement('div');
    section.className=cls;
    if(!allAchEntries.length){
      const no=document.createElement('div');no.className='pv-note-muted';no.textContent=t('noAchBlocks');
      section.appendChild(no);
      return section;}
    const lbl=document.createElement('div');lbl.className='pv-ach-lbl';
    lbl.textContent=lblText;
    section.appendChild(lbl);
    const achList=document.createElement('div');achList.className='pv-ach-list';
    // Выбранные — тегами с SVG close affordance
    selected.forEach(key=>{
      const e=achEntryByKey.get(key);
      if(!e)return;
      const tag=document.createElement('button');
      tag.className='pv-ach-tag '+tagCls;
      tag.appendChild(createIcon('achievement'));const tagText=document.createElement('span');tagText.className='ui-label';tagText.textContent=e.ach.text.slice(0,30)+(e.ach.text.length>30?'…':'');tag.appendChild(tagText);tag.appendChild(createIcon('close','ui-icon tag-close-icon'));
      setIconTooltip(tag,e.ach.text+' (Блок: '+e.node.title+')');
      tag.onclick=()=>{
        const idx=selected.indexOf(key);
        if(idx>=0)selected.splice(idx,1);
        showPathVariants(targetNodeId,forceSelectConnId);};
      achList.appendChild(tag);});
    if(selected.length){
      const clrBtn=document.createElement('button');clrBtn.textContent=t('clearExcluded');
      clrBtn.className='pv-ach-clear';
      clrBtn.onclick=()=>{selected.length=0;showPathVariants(targetNodeId,forceSelectConnId);};
      achList.appendChild(clrBtn);}
    section.appendChild(achList);
    // Поиск по всем полям достижений
    const srchWrap=document.createElement('div');srchWrap.className='pv-search-wrap';
    srchWrap.style.marginTop=selected.length?'8px':'0';
    const srchInp=document.createElement('input');
    srchInp.type='text';srchInp.placeholder=t('achSearchPlaceholder');
    srchInp.className='pv-search-input';
    const srchDrop=document.createElement('div');srchDrop.className='pv-search-drop';
    const renderMatches=()=>{
      const q=srchInp.value.trim().toLowerCase();
      srchDrop.innerHTML='';
      const matches=allAchEntries.filter(e=>{
        if(selected.includes(e.key))return false;
        if(!q)return true; // пустой запрос — показать все доступные
        return [e.ach.text,e.ach.steamDesc,e.ach.howToGet,e.node.title]
          .some(v=>v&&String(v).toLowerCase().includes(q));}).slice(0,8);
      if(!matches.length){srchDrop.style.display='none';return;}
      matches.forEach(e=>{
        const it=document.createElement('div');
        it.className='pv-search-item';
        const sub=[e.node.title,e.ach.steamDesc,e.ach.howToGet].filter(Boolean).join(' · ');
        const title=document.createElement('div');title.className='pv-search-item-title';title.appendChild(createIcon('achievement'));const titleText=document.createElement('span');titleText.textContent=e.ach.text;title.appendChild(titleText);
        const subEl=document.createElement('div');subEl.className='pv-search-item-sub';subEl.textContent=sub;it.appendChild(title);it.appendChild(subEl);
        it.onmousedown=ev=>{
          ev.preventDefault();
          selected.push(e.key);
          showPathVariants(targetNodeId,forceSelectConnId);};
        srchDrop.appendChild(it);});
      srchDrop.style.display='block';};
    srchInp.oninput=renderMatches;
    srchInp.onfocus=renderMatches;
    srchInp.onblur=()=>setTimeout(()=>srchDrop.style.display='none',150);
    srchWrap.appendChild(srchInp);srchWrap.appendChild(srchDrop);
    section.appendChild(srchWrap);
    return section;};
  if(S.showExcludeAchSearch||S.excludedAchievements.length)
    list.appendChild(mkAchSection('pv-section-amber',t('excludeSelect'),S.excludedAchievements,'excluded'));
  if(S.showIncludeAchSearch||S.includedAchievements.length)
    list.appendChild(mkAchSection('pv-section-green',t('includeSelect'),S.includedAchievements,'included'));
  let filtered=applyAchievementFilters(allPaths);
  const saveFavoriteRow=document.createElement('div');
  saveFavoriteRow.className='pv-save-favorite-row';
  const saveFavoriteBtn=document.createElement('button');
  saveFavoriteBtn.className='pv-save-favorite';setIconText(saveFavoriteBtn,'favorite',t('favoriteSavePath'));
  saveFavoriteBtn.onclick=()=>S.fx.saveActiveFavoritePath?.(S.activePathSnapshot,targetNodeId);
  saveFavoriteRow.appendChild(saveFavoriteBtn);
  list.appendChild(saveFavoriteRow);
  if(allPaths.truncated){
    const note=document.createElement('div');
    note.className='pv-note';
    note.textContent=t('truncatedNote');
    list.appendChild(note);}
  const ctrlRow=document.createElement('div');
  ctrlRow.className='pv-ctrl-row';
  const showAllBtn=document.createElement('button');
  showAllBtn.className='pv-ctrl-green pv-ctrl-mode pv-mode-all';
  showAllBtn.setAttribute('aria-pressed','false');
  setIconText(showAllBtn,'eye',t('showAllPaths'));
  const maxAchBtn=document.createElement('button');
  maxAchBtn.className='pv-ctrl-amber pv-ctrl-mode pv-mode-max';
  maxAchBtn.setAttribute('aria-pressed','false');
  setIconText(maxAchBtn,'achievement',t('maxAchievements'));
  const activateNeutralMode=()=>{
    const fallback=filtered.find(p=>p.isFullyValid)||filtered[0];
    if(fallback)activateSpecificPath(fallback,targetNodeId,'default','neutral');
    else{S.pathDisplayMode='neutral';S.activePathHash=null;S.activePathTone='default';S.activePathSnapshot=null;_resetHighlightVisuals();_syncGraphVisuals();syncPathModeButtons();syncFavoriteSaveButton();}
  };
  const activateAllMode=()=>{
    S.pathDisplayMode='all';S.activePathHash='ALL';S.activePathTone='default';S.activePathSnapshot=null;
    highlightAllPaths(filtered,targetNodeId);syncPathModeButtons();syncFavoriteSaveButton();};
  const activateMaxMode=async(toggle=true)=>{
    if(toggle&&S.pathDisplayMode==='maxAchievements'){cancelMaxAchievementsWork();activateNeutralMode();return;}
    const epoch=++maxAchievementsWorkEpoch;
    S.pathDisplayMode='maxAchievements';syncPathModeButtons();syncFavoriteSaveButton();
    maxAchBtn.classList.add('is-busy');maxAchBtn.setAttribute('aria-busy','true');
    await yieldPathWork();
    try{
      const scoreEntries=allAchEntries.filter(e=>!S.excludedAchievements.includes(e.key));
      const achSig=scoreEntries.map(e=>[e.key,getAchievementPathEvents(e.ach),e.ach.requirements||[]]);
      const cacheKey=JSON.stringify([S._pathStructSig,targetNodeId,forceSelectConnId||'',S.pathFilterAvailable,S.pathFilterUnavailable,S.pathKeyFilters,S.includedAchievements,S.excludedAchievements,achSig]);
      const cached=maxAchievementsCache.get(cacheKey);
      if(cached&&epoch===maxAchievementsWorkEpoch){activateSpecificPath(cached,targetNodeId,'achievements','maxAchievements');return;}
      const candidates=[...allPaths];
      if(!forceSelectConnId&&scoreEntries.length){
        const gathered=await collectAchievementPathLists(scoreEntries,epoch);if(gathered.cancelled)return;appendUniquePaths(candidates,gathered.lists);}
      if(epoch!==maxAchievementsWorkEpoch)return;
      const ranked=applyAchievementFilters(candidates),prepared=prepareAchievementPathEntries(scoreEntries);
      const result=await rankAchievementPathsCooperatively(ranked,prepared,targetNodeId,achCtx,epoch);
      if(result.cancelled||epoch!==maxAchievementsWorkEpoch)return;
      if(result.bestPath){rememberMaxAchievementPath(cacheKey,result.bestPath);activateSpecificPath(result.bestPath,targetNodeId,'achievements','maxAchievements');}
      else activateNeutralMode();}
    finally{if(maxAchBtn.isConnected){maxAchBtn.classList.remove('is-busy');maxAchBtn.removeAttribute('aria-busy');}}};
  showAllBtn.onclick=()=>{cancelMaxAchievementsWork();if(S.pathDisplayMode==='all')activateNeutralMode();else activateAllMode();};
  maxAchBtn.onclick=()=>void activateMaxMode(true);
  ctrlRow.append(showAllBtn,maxAchBtn);
  list.appendChild(ctrlRow);
  syncFavoriteSaveButton();
  if(!filtered.length){
    const empty=document.createElement('div');
    empty.className='pv-empty';
    empty.textContent=t('noPathsFiltered');
    list.appendChild(empty);panel.style.display='block';S.fx.updateEditorSideLayout?.();schedulePathVariantsPlacement();if(revealKeyEvents)revealPathControl('.pv-key-events-input');return;}
  let activeIdx=-1;
  if(S.activePathHash==='ALL')activeIdx=-1;
  else if(forceSelectConnId){
    const i=filtered.findIndex(p=>p.steps.some(s=>String(s.connId)===String(forceSelectConnId)));
    if(i!==-1)activeIdx=i;}else if(S.activePathHash){
    const i=filtered.findIndex(p=>getPathHash(p)===S.activePathHash);
    if(i!==-1)activeIdx=i;}
  if(activeIdx===-1&&S.activePathHash!=='ALL')activeIdx=0;
  const PAGE=10;
  let shownCount=0;
  const buttons=[];
  let foundFirst=false;
  const pathsRow=document.createElement('div');
  pathsRow.className='pv-paths-row';
  list.appendChild(pathsRow);
  let moreBtn=null;
  const renderPaths=(from2,to2)=>{
    for(let idx=from2;idx<Math.min(to2,filtered.length);idx++){
      const pObj=filtered[idx];
      const isValid=pObj.isFullyValid;
      const btn=document.createElement('button');
      btn.className='pv-path-btn '+(isValid?'valid':'invalid');
      btn.dataset.pathHash=getPathHash(pObj);
      let prefix='';
      if(isValid&&!foundFirst){prefix=t('shortestPrefix');foundFirst=true;}
      const tt=pObj.steps.map(s=>S.connById.get(String(s.connId))?.label1).filter(Boolean).join(' → ')||t('pathN',{n:idx+1});
      btn.dataset.tooltip=tt;setIconText(btn,isValid?'success':'warning',prefix+tt);
      btn.onclick=()=>{
        buttons.forEach(b=>{b.style.opacity='0.5';b.style.fontWeight='normal';});
        btn.style.opacity='1';btn.style.fontWeight='bold';
        activateSpecificPath(pObj,targetNodeId,'default','neutral');};
      pathsRow.appendChild(btn);buttons.push(btn);}};
  renderPaths(0,PAGE);shownCount=Math.min(PAGE,filtered.length);
  if(filtered.length>PAGE){
    moreBtn=document.createElement('button');
    moreBtn.className='pv-more-btn';
    moreBtn.textContent=t('showMorePaths',{n:Math.min(PAGE,filtered.length-shownCount)});
    moreBtn.onclick=()=>{
      const prev=shownCount;renderPaths(prev,prev+PAGE);
      shownCount=Math.min(prev+PAGE,filtered.length);
      if(shownCount>=filtered.length)moreBtn.remove();
      else moreBtn.textContent=t('showMorePaths',{n:Math.min(PAGE,filtered.length-shownCount)});};
    list.appendChild(moreBtn);}
  panel.style.display='block';
  S.fx.updateEditorSideLayout?.();
  schedulePathVariantsPlacement();
  if(revealKeyEvents)revealPathControl('.pv-key-events-input');
  if(preserveHighlight){
    const activeHash=S.activePathHash;
    buttons.forEach(btn=>{
      const active=activeHash&&activeHash!=='ALL'&&btn.dataset.pathHash===activeHash;
      btn.style.opacity=active?'1':'0.5';btn.style.fontWeight=active?'bold':'normal';});
    syncPathModeButtons();syncFavoriteSaveButton();
    return;}
  if(S.pathDisplayMode==='all'||S.activePathHash==='ALL'){activateAllMode();return;}
  if(S.pathDisplayMode==='maxAchievements'){await activateMaxMode(false);return;}
  if(activeIdx===-1)activateNeutralMode();
  else if(filtered[activeIdx]){
    const tone=S.activePathHash?S.activePathTone||'default':'default';
    activateSpecificPath(filtered[activeIdx],targetNodeId,tone,'neutral');}}
