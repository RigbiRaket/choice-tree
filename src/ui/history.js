// src/ui/history.js — undo/redo дерева решений поверх core/history (этап 2.1):
// снимки structuredClone упакованы в команды {apply, revert}, стек и указатель
// живут в core. Панель истории и debounce тяжёлых коммитов (этап 1.4) — здесь.
import {S} from '../state.js';
import {createHistory} from '../core/history.js';
import {createPopup} from '../core/ui.js';
import {applyStaticTexts,t} from '../i18n/ru.js';
import {Node,Connection} from '../model/entities.js';
import {rebuildInitialStats} from '../model/schema.js';
import {emitModelChange} from '../model/events.js';
import {$,nodeEditor,connEditor,debounce} from './dom.js';
import {clearHighlight,softClearHighlight} from './pathpanel.js';
import {normalizeAchievements} from '../model/achievements.js';
import {setControlIcon,setControlLabel} from './icons.js';
import {normalizePanelLayoutSettings,requestPanelLayout,setInspectorIntent} from './panellayout.js';

// structuredClone быстрее пары JSON.stringify/JSON.parse на больших графах
export const cloneState=()=>structuredClone({
  nodes:S.nodes.map(n=>({id:n.id,x:n.x,y:n.y,title:n.title,description:n.description,chapter:n.chapter,isImportant:n.isImportant,showDescription:n.showDescription,isSpoiler:n.isSpoiler,achievements:n.achievements||[],requirements:n.requirements||[],sp:n.sp||false,width:n.width,height:n.height})),
  connections:S.connections.map(c=>({id:c.id,from:c.from,to:c.to,label1:c.label1,label2:c.label2,description:c.description||'',showDescription:!!c.showDescription,isCustomLink:c.isCustomLink,consequences:c.consequences||[],requirements:c.requirements||[],showStats:c.showStats,order:c.order})),
  chapterSettings:S.chapterSettings,collapsedChapters:[...S.collapsedChapters],
  chapterHueOverrides:S.chapterHueOverrides,chapterNodePalettes:S.chapterNodePalettes,
  projectTerms:S.projectTerms,
  favoritePaths:S.favoritePaths,
  // Задача 1.1 (to-do 2): всё, что сериализуется в json как настройка проекта,
  // восстанавливается снимком. Камера/выборы редактора остаются сеансовыми.
  paletteData:S.paletteData,
  isDarkMode:S.isDarkMode,paletteEditTheme:S.paletteEditTheme,
  uiHideId:S.uiHideId,uiHideBtns:S.uiHideBtns,uiHideTop:S.uiHideTop,centerNodeOnDescriptionExpand:S.centerNodeOnDescriptionExpand!==false,uiEditorPanelsModal:S.uiEditorPanelsModal,achsHidden:S.achsHidden,
  minimapSettings:S.minimapSettings,zoomControlSettings:S.zoomControlSettings,panelLayoutSettings:normalizePanelLayoutSettings(S.panelLayoutSettings),walkthroughStatsVisible:S.walkthroughStatsVisible,toolbarToolNameVisible:S.toolbarToolNameVisible!==false,toolbarLabelsVisible:!!S.toolbarLabelsVisible,toolbarGroupCaptionsVisible:S.toolbarGroupCaptionsVisible!==false,
  allDescExpanded:S.allDescExpanded,allConnDescExpanded:S.allConnDescExpanded,allSpoilersVisible:S.allSpoilersVisible,showAllStats:S.showAllStats,allReqsVisible:S.allReqsVisible});
export function restoreState(state){
  // клон, чтобы живые объекты не делили ссылки с записью истории
  const d=structuredClone(state);
  S.nodes=d.nodes.map(n=>{
    const nd=new Node(n.id,n.x,n.y,n.title,n.chapter,n.description,n.isImportant);
    nd.showDescription=n.showDescription;nd.isSpoiler=n.isSpoiler;
    nd.achievements=normalizeAchievements(n.achievements||(n.achievement?[{text:n.achievement,imgUrl:n.achievementImg||'',steamDesc:'',howToGet:'',pathType:null,pathId:null}]:[]));
    nd.requirements=n.requirements||[];
    nd.sp=n.sp||false;nd.width=n.width;nd.height=n.height;
    return nd;});
  S.connections=d.connections.map(c=>{
    const cn=new Connection(c.from,c.to,c.label1,c.label2);
    cn.id=c.id;cn.description=String(c.description||'');cn.showDescription=!!c.showDescription;cn.isCustomLink=!!c.isCustomLink;
    cn.consequences=c.consequences||[];cn.requirements=c.requirements||[];
    cn.showStats=c.showStats;
    cn.order=(typeof c.order==='number')?c.order:undefined;
    return cn;});
  S.chapterSettings=d.chapterSettings||{};
  S.collapsedChapters=new Set(d.collapsedChapters||[]);
  S.chapterHueOverrides=d.chapterHueOverrides||{dark:{},light:{}};
  S.chapterNodePalettes=d.chapterNodePalettes||{dark:{},light:{}};
  S.projectTerms=d.projectTerms||{};
  S.favoritePaths=Array.isArray(d.favoritePaths)?d.favoritePaths:[];
  applyStaticTexts();
  // Старые снимки этих полей не имеют — тогда текущие значения не трогаем.
  if(d.paletteData)S.paletteData=d.paletteData;
  if(d.isDarkMode!==undefined)S.isDarkMode=!!d.isDarkMode;
  if(d.paletteEditTheme)S.paletteEditTheme=d.paletteEditTheme;
  if(d.uiHideId!==undefined)S.uiHideId=!!d.uiHideId;
  if(d.uiHideBtns!==undefined)S.uiHideBtns=!!d.uiHideBtns;
  if(d.uiHideTop!==undefined)S.uiHideTop=!!d.uiHideTop;
  if(d.centerNodeOnDescriptionExpand!==undefined)S.centerNodeOnDescriptionExpand=d.centerNodeOnDescriptionExpand!==false;
  if(d.uiEditorPanelsModal!==undefined)S.uiEditorPanelsModal=!!d.uiEditorPanelsModal;
  if(d.achsHidden!==undefined)S.achsHidden=!!d.achsHidden;
  if(d.minimapSettings)S.minimapSettings=d.minimapSettings;
  if(d.zoomControlSettings)S.zoomControlSettings=d.zoomControlSettings;
  if(d.panelLayoutSettings)S.panelLayoutSettings=normalizePanelLayoutSettings(d.panelLayoutSettings);
  if(d.walkthroughStatsVisible!==undefined)S.walkthroughStatsVisible=!!d.walkthroughStatsVisible;
  if(d.toolbarToolNameVisible!==undefined)S.toolbarToolNameVisible=d.toolbarToolNameVisible!==false;
  if(d.toolbarLabelsVisible!==undefined)S.toolbarLabelsVisible=!!d.toolbarLabelsVisible;
  if(d.toolbarGroupCaptionsVisible!==undefined)S.toolbarGroupCaptionsVisible=d.toolbarGroupCaptionsVisible!==false;
  S._minimapRestorePending=true;
  if(d.allDescExpanded!==undefined)S.allDescExpanded=!!d.allDescExpanded;
  if(d.allConnDescExpanded!==undefined)S.allConnDescExpanded=!!d.allConnDescExpanded;
  if(d.allSpoilersVisible!==undefined)S.allSpoilersVisible=!!d.allSpoilersVisible;
  if(d.showAllStats!==undefined)S.showAllStats=!!d.showAllStats;
  if(d.allReqsVisible!==undefined)S.allReqsVisible=!!d.allReqsVisible;
  const td=$('toggle-desc');if(td){setControlLabel(td,S.allDescExpanded?t('toggleDescHide'):t('toggleDescShow'));setControlIcon(td,'edit');}
  const tcd=$('toggle-conn-desc');if(tcd){setControlLabel(tcd,S.allConnDescExpanded?t('toggleConnDescHide'):t('toggleConnDescShow'));setControlIcon(tcd,'add-connection');}
  const ts=$('toggle-spoilers');if(ts){setControlLabel(ts,S.allSpoilersVisible?t('toggleSpoilersHide'):t('toggleSpoilersShow'));setControlIcon(ts,S.allSpoilersVisible?'eye-off':'eye');}
  const tt=$('toggle-stats');if(tt){setControlLabel(tt,S.showAllStats?t('toggleStatsHide'):t('toggleStatsShow'));setControlIcon(tt,'effect');}
  const tr=$('toggle-reqs');if(tr){setControlLabel(tr,S.allReqsVisible?t('toggleReqsHide'):t('toggleReqsShow'));setControlIcon(tr,'requirement');}
  const ta=$('toggle-achs');if(ta){setControlLabel(ta,S.achsHidden?t('toggleAchsShow'):t('toggleAchsHide'));setControlIcon(ta,S.achsHidden?'achievement':'eye-off');}
  // CSS-переменные, тема, контролы и открытые панели синхронизирует toolbar.js.
  if(S.fx.syncSettingsUI)S.fx.syncSettingsUI();
  requestPanelLayout('history-restore');
  rebuildInitialStats();}

// Снимковая команда: «до» разделяет объект с «после» предыдущей записи,
// поэтому памяти уходит столько же, сколько при старой схеме одного снимка на запись.
function snapshotCommand(before,after,presentationOnly=false){
  return{
    before,after,
    presentationOnly,
    apply(){restoreState(after);if(presentationOnly){S._connectionPresentationOnly=true;S._preserveWalkthroughOnce=true;}},
    revert(){restoreState(before);if(presentationOnly){S._connectionPresentationOnly=true;S._preserveWalkthroughOnce=true;}},
    goto(){restoreState(after);if(presentationOnly){S._connectionPresentationOnly=true;S._preserveWalkthroughOnce=true;}},
    merge(next){return snapshotCommand(before,next.after,presentationOnly&&next.presentationOnly);}};}

const hist=createHistory({limit:100,coalesceMs:600,onChange:()=>{renderHistoryPanel();if(S.fx.syncToolbarState)S.fx.syncToolbarState();}});
export const canUndo=()=>hist.canUndo();
export const canRedo=()=>hist.canRedo();
const statesEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

/**
 * Зафиксировать уже выполненную мутацию. opts.before позволяет вызывающему
 * захватить точное «до» перед изменением; без него сохраняется старый API.
 * @param {string} label
 * @param {{coalesce?:boolean,presentationOnly?:boolean,before?:object}} [opts]
 * @returns {boolean} создана ли запись
 */
export function commitHistory(label,opts){
  const cur=hist.current();
  const before=opts&&opts.before?opts.before:(cur?cur.command.after:cloneState());
  const after=cloneState();
  if(statesEqual(before,after))return false;
  hist.push(snapshotCommand(before,after,!!(opts&&opts.presentationOnly)),label,opts);
  return true;}
export function resetHistory(label){
  cancelPendingSaves();
  const snap=cloneState();
  hist.reset(snapshotCommand(snap,snap),label);}
function closeTransientInspectors(reason){
  S.currentEditingNode=null;S.currentEditingConn=null;
  setInspectorIntent('node-editor',false,{request:false});setInspectorIntent('conn-editor',false,{request:false});
  nodeEditor.style.display='none';connEditor.style.display='none';requestPanelLayout(reason);}
export function undo(){
  // Незавершённый жест сначала становится одной записью, затем отменяется.
  // Отмена debounce здесь теряла бы саму правку и откатывала предыдущий шаг.
  flushPendingSaves();
  if(!hist.canUndo())return;
  try{if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();}catch(_e){}
  hist.undo();
  softClearHighlight();
  closeTransientInspectors('history-undo');
  emitModelChange();}
export function redo(){
  flushPendingSaves();
  if(!hist.canRedo())return;
  try{if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();}catch(_e){}
  hist.redo();
  softClearHighlight();
  closeTransientInspectors('history-redo');
  emitModelChange();}
export function renderHistoryPanel(){
  const list=$('history-list');if(!list)return;
  list.innerHTML='';
  const entries=hist.entries();
  if(!entries.length){return;}
  const ptr=hist.pointer();
  for(let i=entries.length-1;i>=0;i--){
    const entry=entries[i];
    const item=document.createElement('div');
    item.className='history-item'+(i===ptr?' active':'');
    item.dataset.idx=i;
    const idx=document.createElement('span');idx.className='h-idx';idx.textContent='#'+(i+1);
    const lbl=document.createElement('span');lbl.className='h-label';lbl.textContent=entry.label;
    item.appendChild(idx);item.appendChild(lbl);
    item.onclick=()=>jumpToHistory(i);
    list.appendChild(item);}}
export function jumpToHistory(i){
  flushPendingSaves();
  if(!hist.jumpTo(i))return;
  clearHighlight();closeTransientInspectors('history-jump');
  emitModelChange();}

/* ===== Единая транзакция отложенных правок (задача 1.1).
   beginModelCommit вызывается ДО первой мутации жеста и сохраняет точное «до».
   scheduleModelCommit вызывается ПОСЛЕ мутации; debounce + core merge дают одну
   запись для drag/input, а emitModelChange идёт только после фиксации истории. ===== */
let _pendingCommit=null;
const _heavyCommit=debounce(()=>{
  const txn=_pendingCommit;_pendingCommit=null;
  if(!txn)return;
  const changed=commitHistory(txn.label,{coalesce:true,before:txn.before,presentationOnly:txn.presentationOnly});
  if(!changed)return;
  if(txn.presentationOnly)S._connectionPresentationOnly=true;
  S._suppressNavReset=true;emitModelChange();S._suppressNavReset=false;},150);
export function beginModelCommit(label,opts){
  const presentationOnly=!!(opts&&opts.presentationOnly);
  if(_pendingCommit&&(_pendingCommit.label!==label||_pendingCommit.presentationOnly!==presentationOnly))flushPendingSaves();
  if(!_pendingCommit)_pendingCommit={label,before:cloneState(),presentationOnly};}
export function scheduleModelCommit(label,opts){
  const presentationOnly=!!(opts&&opts.presentationOnly);
  if(!_pendingCommit){
    const cur=hist.current();
    _pendingCommit={label,before:cur?cur.command.after:cloneState(),presentationOnly};}
  else{
    _pendingCommit.label=label;
    // Смешанная серия требует полного обновления, только полностью
    // презентационная серия может пропустить layout.
    _pendingCommit.presentationOnly=_pendingCommit.presentationOnly&&presentationOnly;}
  _heavyCommit();}
export function flushPendingSaves(){if(_heavyCommit.pending())_heavyCommit.flush();}
export function cancelPendingSaves(){_pendingCommit=null;_heavyCommit.cancel();}
// Поздние ссылки для palette.js: прямой импорт создал бы цикл
// history → pathpanel → palette.
S.fx.beginModelCommit=beginModelCommit;
S.fx.scheduleModelCommit=scheduleModelCommit;
S.fx.flushPendingSaves=flushPendingSaves;

// Панель истории — всплывающая (ядро createPopup: клик по toggle, мимо, крестик)
createPopup({
  toggle:$('history-toggle'),
  panel:$('history-panel'),
  closeBtn:$('history-close'),
  openDisplay:'flex',
  onBeforeOpen:renderHistoryPanel});
