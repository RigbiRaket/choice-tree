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

// structuredClone быстрее пары JSON.stringify/JSON.parse на больших графах
export const cloneState=()=>structuredClone({
  nodes:S.nodes.map(n=>({id:n.id,x:n.x,y:n.y,title:n.title,description:n.description,chapter:n.chapter,isImportant:n.isImportant,showDescription:n.showDescription,isSpoiler:n.isSpoiler,achievements:n.achievements||[],requirements:n.requirements||[],sp:n.sp||false,width:n.width,height:n.height})),
  connections:S.connections.map(c=>({id:c.id,from:c.from,to:c.to,label1:c.label1,label2:c.label2,isCustomLink:c.isCustomLink,consequences:c.consequences||[],requirements:c.requirements||[],showStats:c.showStats,order:c.order})),
  chapterSettings:S.chapterSettings,collapsedChapters:[...S.collapsedChapters],
  projectTerms:S.projectTerms,
  allDescExpanded:S.allDescExpanded,allSpoilersVisible:S.allSpoilersVisible,showAllStats:S.showAllStats,allReqsVisible:S.allReqsVisible});
export function restoreState(state){
  // клон, чтобы живые объекты не делили ссылки с записью истории
  const d=structuredClone(state);
  S.nodes=d.nodes.map(n=>{
    const nd=new Node(n.id,n.x,n.y,n.title,n.chapter,n.description,n.isImportant);
    nd.showDescription=n.showDescription;nd.isSpoiler=n.isSpoiler;
    nd.achievements=n.achievements||(n.achievement?[{text:n.achievement,imgUrl:n.achievementImg||'',steamDesc:'',howToGet:'',pathType:null,pathId:null}]:[]);
    nd.requirements=n.requirements||[];
    nd.sp=n.sp||false;nd.width=n.width;nd.height=n.height;
    return nd;});
  S.connections=d.connections.map(c=>{
    const cn=new Connection(c.from,c.to,c.label1,c.label2);
    cn.id=c.id;cn.isCustomLink=!!c.isCustomLink;
    cn.consequences=c.consequences||[];cn.requirements=c.requirements||[];
    cn.showStats=c.showStats;
    cn.order=(typeof c.order==='number')?c.order:undefined;
    return cn;});
  S.chapterSettings=d.chapterSettings||{};
  S.collapsedChapters=new Set(d.collapsedChapters||[]);
  S.projectTerms=d.projectTerms||{};
  applyStaticTexts();
  if(d.allDescExpanded!==undefined)S.allDescExpanded=!!d.allDescExpanded;
  if(d.allSpoilersVisible!==undefined)S.allSpoilersVisible=!!d.allSpoilersVisible;
  if(d.showAllStats!==undefined)S.showAllStats=!!d.showAllStats;
  if(d.allReqsVisible!==undefined)S.allReqsVisible=!!d.allReqsVisible;
  const td=$('toggle-desc');if(td)td.textContent=S.allDescExpanded?t('toggleDescHide'):t('toggleDescShow');
  const ts=$('toggle-spoilers');if(ts)ts.textContent=S.allSpoilersVisible?t('toggleSpoilersHide'):t('toggleSpoilersShow');
  const tt=$('toggle-stats');if(tt)tt.textContent=S.showAllStats?t('toggleStatsHide'):t('toggleStatsShow');
  const tr=$('toggle-reqs');if(tr)tr.textContent=S.allReqsVisible?t('toggleReqsHide'):t('toggleReqsShow');
  rebuildInitialStats();}

// Снимковая команда: «до» разделяет объект с «после» предыдущей записи,
// поэтому памяти уходит столько же, сколько при старой схеме одного снимка на запись.
function snapshotCommand(before,after){
  return{
    before,after,
    apply(){restoreState(after);},
    revert(){restoreState(before);},
    goto(){restoreState(after);},
    merge(next){return snapshotCommand(before,next.after);}};}

const hist=createHistory({limit:100,coalesceMs:600,onChange:()=>renderHistoryPanel()});

export function commitHistory(label,opts){
  const cur=hist.current();
  const before=cur?cur.command.after:cloneState();
  hist.push(snapshotCommand(before,cloneState()),label,opts);}
export function resetHistory(label){
  const snap=cloneState();
  hist.reset(snapshotCommand(snap,snap),label);}
export function undo(){
  if(!hist.canUndo())return;
  cancelPendingSaves(); // pending-debounce не должен перезаписать восстановленное состояние
  try{if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();}catch(_e){}
  hist.undo();
  softClearHighlight();
  S.currentEditingNode=null;S.currentEditingConn=null;
  nodeEditor.style.display='none';connEditor.style.display='none';
  emitModelChange();}
export function redo(){
  if(!hist.canRedo())return;
  cancelPendingSaves();
  try{if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();}catch(_e){}
  hist.redo();
  softClearHighlight();
  S.currentEditingNode=null;S.currentEditingConn=null;
  nodeEditor.style.display='none';connEditor.style.display='none';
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
  cancelPendingSaves();
  if(!hist.jumpTo(i))return;
  clearHighlight();nodeEditor.style.display='none';connEditor.style.display='none';
  S.currentEditingNode=null;S.currentEditingConn=null;
  emitModelChange();}
/* ===== Единый debounce тяжёлых коммитов (этап 1.4): во время печати меняется только модель,
   тяжёлое (снимок истории + autoLayout/render/пути через emitModelChange) — после паузы ввода ===== */
const _heavyCommit=debounce(()=>{
  const label=S._pendingCommitLabel||'Правка';
  S._pendingCommitLabel=null;
  commitHistory(label,{coalesce:true});
  S._suppressNavReset=true;emitModelChange();S._suppressNavReset=false;},150);
export function scheduleModelCommit(label){S._pendingCommitLabel=label;_heavyCommit();}
export const flushPendingSaves=()=>{if(_heavyCommit.pending())_heavyCommit.flush();};
export const cancelPendingSaves=()=>{S._pendingCommitLabel=null;_heavyCommit.cancel();};
// Панель истории — всплывающая (ядро createPopup: клик по toggle, мимо, крестик)
createPopup({
  toggle:$('history-toggle'),
  panel:$('history-panel'),
  closeBtn:$('history-close'),
  openDisplay:'flex',
  onBeforeOpen:renderHistoryPanel});
