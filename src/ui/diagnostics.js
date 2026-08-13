// @ts-check
// src/ui/diagnostics.js — панель «Проблемы»: недостижимые блоки, тупики,
// анализ блокирующих требований (этап 6.1).

import {S} from '../state.js';
import {$} from './dom.js';
import {t} from '../i18n/ru.js';
import {analyzeDiagnosticsAsync, findFirstFailedCheck} from '../model/diagnostics.js';
import {navigateToNode} from './search.js';
import {setIconText} from './icons.js';
import {setUtilityPanelOpen} from './panellayout.js';

let diagnosticsCache = null;
let diagnosticsPromise = null;
let diagnosticsVersion = 0;
let selectedDiagnosticKey = null;
let diagnosticsStale = false;

/** Пересчитать диагностику (вызывается после изменений модели). */
function syncDiagnosticsStale(stale){
  diagnosticsStale=!!stale;const panel=$('diagnostics-panel'),badge=$('diagnostics-stale-badge');
  if(panel)panel.dataset.diagnosticsStale=diagnosticsStale?'true':'false';if(badge)badge.hidden=!diagnosticsStale;
}
function selectedProblemNodeId(){
  const raw=String(selectedDiagnosticKey||'').split(':')[1];
  return raw!==undefined&&raw!==''?raw:null;
}
function syncGraphProblems(diag,selectedNodeId=selectedProblemNodeId()){
  const entries=[];
  for(const node of diag?.unreachable||[])entries.push({nodeId:node.id,severity:'critical'});
  for(const node of diag?.deadends||[])entries.push({nodeId:node.id,severity:'warning'});
  const selected=selectedNodeId!==null&&entries.some(e=>String(e.nodeId)===String(selectedNodeId))?selectedNodeId:null;
  S.fx.setGraphProblemVisualState?.(entries,selected);
}
export function invalidateDiagnostics() {
  diagnosticsVersion++;
  diagnosticsCache = null;
  diagnosticsPromise = null;
  S.graphProblemSeverityByNodeId=new Map();S.graphSelectedProblemNodeId=null;S.fx.syncGraphVisualStates?.();
  if($('diagnostics-panel')?.style.display==='flex')syncDiagnosticsStale(true);
}

/** Получить результаты диагностики (с кэшированием). */
async function getDiagnostics(onProgress) {
  if(diagnosticsCache)return diagnosticsCache;
  if(diagnosticsPromise)return diagnosticsPromise;
  const version=diagnosticsVersion;
  const nodes=S.nodes.slice(),connections=S.connections.slice(),outConnsMap=S.outConnsMap;
  const pending=analyzeDiagnosticsAsync(nodes,connections,outConnsMap,onProgress).then(result=>{
    if(version===diagnosticsVersion)diagnosticsCache=result;
    return result;
  }).finally(()=>{if(diagnosticsPromise===pending)diagnosticsPromise=null;});
  diagnosticsPromise=pending;
  return pending;
}

/** Открыть панель «Проблемы». */
export async function openDiagnostics() {
  // Make the progressive state observable immediately on click. setUtilityPanelOpen
  // applies the open intent synchronously; renderDiagnostics paints the 0/N state
  // before either async layout or analysis can finish.
  const layoutPromise=setUtilityPanelOpen('diagnostics-panel',true);
  const renderPromise=renderDiagnostics();
  await layoutPromise;
  await renderPromise;
}
async function refreshDiagnostics(){
  diagnosticsVersion++;diagnosticsCache=null;diagnosticsPromise=null;syncDiagnosticsStale(false);await renderDiagnostics();
}

/** Рендерит уже вычисленную (в том числе частичную) диагностику. */
function renderDiagnosticContents(host, diag, progress=null) {
  host.innerHTML='';
  syncGraphProblems(diag);
  if(progress){
    const loading=document.createElement('div');loading.className='diag-loading';loading.setAttribute('role','status');loading.setAttribute('aria-live','polite');
    const head=document.createElement('div');head.className='diag-progress-head';const label=document.createElement('span');label.textContent=t('diagnosticsLoading');const count=document.createElement('span');count.textContent=`${progress.processed}/${progress.total}`;head.append(label,count);
    const bar=document.createElement('progress');bar.className='diag-progress';bar.max=Math.max(1,progress.total);bar.value=Math.min(progress.processed,bar.max);bar.setAttribute('aria-label',t('diagnosticsLoading'));
    loading.append(head,bar);host.appendChild(loading);
    if(!diag.unreachable.length&&!diag.deadends.length&&progress.processed<progress.total){const skeleton=document.createElement('div');skeleton.className='diag-skeleton';skeleton.setAttribute('aria-hidden','true');for(let i=0;i<2;i++){const row=document.createElement('div');row.className='diag-skeleton-row';row.innerHTML='<span></span><span></span>';skeleton.appendChild(row);}host.appendChild(skeleton);}
  }

  // Общая статистика доступна сразу и обновляется по мере прохода. Пользователь
  // видит найденные проблемы в этом же открытии панели, не дожидаясь всего дерева.
  const stats = document.createElement('div');
  stats.className = 'diag-stats';
  stats.innerHTML = `
    <div class="diag-stat-row">
      <span>Недостижимые блоки:</span>
      <span class="diag-count ${diag.unreachable.length > 0 ? 'diag-error' : ''}">${diag.unreachable.length}${progress?' +':''}</span>
    </div>
    <div class="diag-stat-row">
      <span>Тупики:</span>
      <span class="diag-count ${diag.deadends.length > 0 ? 'diag-warn' : ''}">${diag.deadends.length}${progress?' +':''}</span>
    </div>
  `;
  host.appendChild(stats);

  if (diag.unreachable.length > 0) {
    const unreachSection = document.createElement('div');
    unreachSection.className = 'diag-section';
    const unreachTitle = document.createElement('h4');
    setIconText(unreachTitle,'warning','Недостижимые блоки');
    unreachTitle.style.color = 'var(--ds-red-60)';
    unreachSection.appendChild(unreachTitle);
    for (const node of diag.unreachable) {
      const item = createNodeItem(node, 'unreachable', diag.blockedPathByNodeId?.get(node.id)||null);
      unreachSection.appendChild(item);
    }
    host.appendChild(unreachSection);
  }

  if (diag.deadends.length > 0) {
    const deadendSection = document.createElement('div');
    deadendSection.className = 'diag-section';
    const deadendTitle = document.createElement('h4');
    setIconText(deadendTitle,'warning','Тупики (нет исходящих связей)');
    deadendTitle.style.color = 'var(--ds-amber-60)';
    deadendSection.appendChild(deadendTitle);
    for (const node of diag.deadends) {
      const item = createNodeItem(node, 'deadend', null);
      deadendSection.appendChild(item);
    }
    host.appendChild(deadendSection);
  }

  if (!progress && diag.unreachable.length === 0 && diag.deadends.length === 0) {
    const ok = document.createElement('div');ok.className='diag-ok';const title=document.createElement('div');title.className='diag-ok-title';setIconText(title,'success',t('diagnosticsEmptyTitle'));const note=document.createElement('div');note.className='diag-ok-note';note.textContent=t('diagnosticsEmptyNote');ok.append(title,note);host.appendChild(ok);
  }
}

/** Рендерит содержимое панели «Проблемы». */
async function renderDiagnostics(isRetry=false) {
  const host = $('diagnostics-content');
  if (!host) return;

  const version=diagnosticsVersion;syncDiagnosticsStale(false);
  const loadingShownAt=performance.now();
  renderDiagnosticContents(host,{unreachable:[],deadends:[],blockedPathByNodeId:new Map()},{processed:0,total:S.nodes.length});
  let diag;
  let lastProgressPaint=0,lastIssueCount=-1;
  try{
    diag=await getDiagnostics(progress=>{
      if(version!==diagnosticsVersion||$('diagnostics-panel')?.style.display!=='flex')return;
      const now=performance.now(),issueCount=progress.unreachable.length+progress.deadends.length;
      // Не перестраиваем большой DOM на каждом блоке. Новая найденная проблема
      // показывается сразу, а счётчик без новых проблем обновляется не чаще ~12 fps.
      if(progress.processed<progress.total&&issueCount===lastIssueCount&&now-lastProgressPaint<80)return;
      lastProgressPaint=now;lastIssueCount=issueCount;
      const panel=$('diagnostics-panel'),scrollTop=host.scrollTop||0;
      renderDiagnosticContents(host,progress,{processed:progress.processed,total:progress.total});
      host.scrollTop=scrollTop;
    });
  }catch(err){
    diagnosticsCache=null;diagnosticsPromise=null;
    if(!isRetry&&version===diagnosticsVersion&&$('diagnostics-panel')?.style.display==='flex'){
      await new Promise(resolve=>setTimeout(resolve,0));
      return renderDiagnostics(true);
    }
    return;
  }
  if(version!==diagnosticsVersion){
    if($('diagnostics-panel')?.style.display==='flex')void renderDiagnostics();
    return;
  }
  // Very small fixtures can finish before the browser has a chance to paint the
  // progressive state. Keep it visible for two frame budgets (~32 ms), not as a
  // fake loading delay but so keyboard/screen-reader and visual users receive the
  // same explicit transition even on an instant analysis.
  const remaining=32-(performance.now()-loadingShownAt);
  if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
  if(version!==diagnosticsVersion)return;
  renderDiagnosticContents(host,diag,null);
}

/** Создаёт элемент списка для узла с проблемой. */
function createNodeItem(node, type, blockedPath=null) {
  const item = document.createElement('div');
  item.className = 'diag-item';
  item.dataset.severity=type==='unreachable'?'critical':'warning';
  const diagnosticKey=`${type}:${String(node.id)}`;
  item.dataset.diagnosticKey=diagnosticKey;
  item.dataset.nodeId=String(node.id);
  if(selectedDiagnosticKey===diagnosticKey)item.classList.add('is-selected');

  const title = document.createElement('div');
  title.className = 'diag-item-title';
  title.textContent = `#${node.id} ${node.title || '(без названия)'}`;
  title.onclick = () => {
    const host=$('diagnostics-content'),panel=$('diagnostics-panel');
    const scrollTop=host?.scrollTop||0;
    selectedDiagnosticKey=diagnosticKey;S.graphSelectedProblemNodeId=node.id;syncGraphProblems({unreachable:[...host.querySelectorAll('.diag-item[data-severity="critical"]')].map(el=>({id:el.dataset.nodeId})),deadends:[...host.querySelectorAll('.diag-item[data-severity="warning"]')].map(el=>({id:el.dataset.nodeId}))},node.id);
    host?.querySelectorAll('.diag-item.is-selected').forEach(el=>el.classList.remove('is-selected'));
    item.classList.add('is-selected');
    navigateToNode(node);
    // Навигация не закрывает диагностику и не сбрасывает позицию списка.
    requestAnimationFrame(()=>{host.scrollTop=scrollTop;});
  };
  item.appendChild(title);

  // Для недостижимых — показываем причину блокировки
  if (type === 'unreachable' && blockedPath) {
    // Причину строим из пути, уже найденного analyzeDiagnosticsAsync().
    // Никаких повторных worker-запросов во время DOM-рендера.
    const failure = findFirstFailedCheck(blockedPath, S.nodeById, S.connById, node);
    if (failure) {
      const reason = document.createElement('div');
      reason.className = 'diag-reason';

      const stepNum = failure.stepIndex + 1;
      const reasonType = failure.reason === 'node' ? 'блока' : 'связи';

      reason.innerHTML = `
        <div class="diag-reason-step">Блокировка на шаге ${stepNum} (требования ${reasonType}):</div>
        <div class="diag-reason-details">${failure.details}</div>
      `;
      item.appendChild(reason);
    }
  }

  return item;
}

/** Инициализация панели «Проблемы». */
export function initDiagnostics() {
  const openBtn = $('open-diagnostics');
  if (openBtn) {
    openBtn.onclick = openDiagnostics;
  }

  const refreshBtn=$('diagnostics-refresh');if(refreshBtn)refreshBtn.onclick=()=>void refreshDiagnostics();
  const closeBtn = $('diagnostics-close');
  if (closeBtn) {
    closeBtn.onclick = () => {
      void setUtilityPanelOpen('diagnostics-panel',false);
    };
  }
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    const panel=$('diagnostics-panel');
    if(panel&&panel.style.display!=='none')void setUtilityPanelOpen('diagnostics-panel',false);
  });
}
