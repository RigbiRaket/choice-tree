// Задача 9: UI режима прохождения.
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {
  initWalkthrough,
  getCurrentNode,
  getCurrentStats,
  getAvailableChoices,
  getChoicePreview,
  getWalkthroughDisplayStats,
  makeChoice,
  stepBack,
  jumpToStep,
  getHistory,
} from '../model/walkthrough.js';
import {getStatSchemaForChapter} from '../model/schema.js';
import {formatRequirement as formatSharedRequirement,compileDerived} from '../model/stats.js';
import {achievementEarnedInWalkthrough} from '../model/achievements.js';
import {cloneState,commitHistory,flushPendingSaves} from './history.js';
import {iconMarkup} from './icons.js';

let walkthroughState=null;
// Незавершённый предпросмотр намеренно сеансовный: он не сериализуется и
// очищается при back/jump/restart/import/reset. Эффекты до «Продолжить» не применяются.
let pendingChoiceId=null;
// Раскрытие вариантов в истории — локальное состояние панели, не часть проекта.
const historyExpandedSteps=new Set();
let historySectionExpanded=false;
let historyPage=0;

const walkthroughReducedMotion=()=>!!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
function historyPageSize(){
  const h=Number(window.innerHeight)||768;
  if(h<=620)return 6;
  if(h<=780)return 8;
  if(h<=980)return 10;
  return 12;
}
function historyPageForStep(step){
  return Math.max(0,Math.floor(Math.max(0,Number(step)||0)/historyPageSize()));
}
function scrollWalkthroughTop(){
  const content=document.getElementById('walkthrough-content');if(!content)return;
  const behavior=walkthroughReducedMotion()?'auto':'smooth';
  requestAnimationFrame(()=>{
    if(typeof content.scrollTo==='function')content.scrollTo({top:0,left:0,behavior});
    else content.scrollTop=0;
  });
}

export function initWalkthroughPanel(){
  const btn=document.getElementById('open-walkthrough');
  const panel=document.getElementById('walkthrough-panel');
  const closeBtn=document.getElementById('walkthrough-close');
  if(!btn||!panel)return;
  btn.addEventListener('click',()=>{
    panel.style.display='flex';
    walkthroughState?renderWalkthroughState():renderWalkthroughWelcome();
  });
  closeBtn?.addEventListener('click',()=>{pendingChoiceId=null;panel.style.display='none';});
  // undo/redo и JSON-восстановление сохранённой настройки видимости эффектов.
  S.fx.syncWalkthroughUI=()=>{
    if(panel.style.display==='none')return;
    walkthroughState?renderWalkthroughState():renderWalkthroughWelcome();
  };
}

function startWalkthrough(){
  const rootNode=S.nodes.find(n=>S.connections.every(c=>c.to!==n.id));
  if(!rootNode){alert(t('noRootNode'));return;}
  pendingChoiceId=null;historyExpandedSteps.clear();historySectionExpanded=false;historyPage=0;
  walkthroughState=initWalkthrough(rootNode.id,S.initialStats,S.nodes,S.chapterSettings||{});
  renderWalkthroughState();highlightCurrentNode();
}

function renderWalkthroughWelcome(){
  const content=document.getElementById('walkthrough-content');if(!content)return;
  content.innerHTML=`<div class="wt-welcome"><p>${escapeHtml(t('walkthroughWelcome'))}</p><button id="walkthrough-start" class="btn-save">${escapeHtml(t('walkthroughStart'))}</button></div>`;
  document.getElementById('walkthrough-start')?.addEventListener('click',startWalkthrough);
}

function renderWalkthroughState(){
  const content=document.getElementById('walkthrough-content');if(!content||!walkthroughState)return;
  const currentNodeId=getCurrentNode(walkthroughState),currentNode=S.nodes.find(n=>n.id===currentNodeId);
  const choices=getAvailableChoices(walkthroughState,S.nodes,S.connections,getStatSchemaForChapter);
  const displayStats=getWalkthroughDisplayStats(walkthroughState,S.nodes,S.chapterSettings||{});
  const statsVisible=S.walkthroughStatsVisible!==false;
  let html='<div class="wt-state">';

  html+=`<div class="wt-current-node"><strong>${escapeHtml(t('walkthroughCurrentNode'))}:</strong> <span class="wt-node-title">${escapeHtml(currentNode?.title||'???')}</span>${currentNode?.description?`<div class="wt-node-desc">${formatDescription(currentNode.description)}</div>`:''}</div>`;

  const earnedAchievements=(currentNode?.achievements||[]).filter(ach=>achievementEarnedInWalkthrough(ach,currentNodeId,walkthroughState));
  if(earnedAchievements.length){
    html+=`<div class="wt-achievements"><strong>${escapeHtml(t('walkthroughAchievements'))}:</strong><ul>`;
    earnedAchievements.forEach(ach=>{html+=`<li>${iconMarkup('achievement')} ${escapeHtml(ach.text||'')}</li>`;});
    html+='</ul></div>';
  }

  html+='<div class="wt-stats">';
  html+=`<div class="wt-section-head"><strong>${escapeHtml(t('walkthroughCurrentStats'))}</strong><button type="button" id="walkthrough-stats-toggle" class="wt-section-toggle" aria-expanded="${statsVisible?'true':'false'}" aria-controls="walkthrough-stats-body">${escapeHtml(statsVisible?t('walkthroughEffectsHide'):t('walkthroughEffectsShow'))}</button></div>`;
  html+=`<div id="walkthrough-stats-body" class="wt-stats-body"${statsVisible?'':' hidden'}>`;
  if(!displayStats.length)html+=`<div class="wt-empty-effects">${escapeHtml(t('walkthroughNoEffects'))}</div>`;
  for(const group of displayStats){
    html+=`<div class="wt-stat-category" data-chapter="${escapeAttr(group.chapter)}"><strong class="wt-cat-name">${escapeHtml(group.category)}:</strong><ul class="wt-stats-list">`;
    for(const st of group.stats){
      const text=st.text?` <span class="wt-stat-text">${escapeHtml(st.text)}</span>`:'';
      html+=`<li><span class="wt-stat-name">${escapeHtml(st.name)}:</span> <span class="wt-stat-value">${escapeHtml(String(st.value))}</span>${text}</li>`;
    }
    html+='</ul></div>';
  }
  html+='</div></div>';

  html+='<div class="wt-choices">';
  html+=`<strong>${escapeHtml(t('walkthroughChoices'))}:</strong>`;
  if(!choices.length)html+=`<p class="wt-no-choices">${escapeHtml(t('walkthroughNoChoices'))}</p>`;
  else{
    html+='<ul class="wt-choices-list">';
    choices.forEach((choice,idx)=>{
      const cls=choice.available?'wt-choice-available':'wt-choice-blocked';
      const label=choice.conn.label1||t('defaultConnLabel'),selected=String(choice.conn.id)===String(pendingChoiceId);
      const failed=choice.failedReqs||[];
      const tooltipId=`wt-blocked-tip-${idx}`;
      const failedText=failed.map(formatRequirement).join('; ');
      const ariaBlocked=!choice.available?` aria-disabled="true" aria-describedby="${tooltipId}" aria-label="${escapeAttr(`${label}. ${t('walkthroughUnavailable')}: ${failedText}`)}"`:'';
      html+=`<li class="${cls}${selected?' is-previewing':''}"><button type="button" class="wt-choice-btn" data-conn-id="${escapeAttr(String(choice.conn.id))}"${ariaBlocked}>${escapeHtml(label)}</button>`;
      if(!choice.available){
        html+=`<div class="wt-block-tooltip" id="${tooltipId}" role="note"><span class="wt-warning-icon" aria-hidden="true">!</span><div><strong>${escapeHtml(t('walkthroughUnmetRequirements'))}</strong><ul>`;
        (failed.length?failed:(choice.conn.requirements||[])).forEach(req=>{html+=`<li>${escapeHtml(formatRequirement(req))}</li>`;});
        html+='</ul></div></div>';
      }else if((choice.conn.requirements||[]).length){
        html+=`<span class="wt-choice-met">${escapeHtml(t('walkthroughRequirementsMet'))}</span>`;
      }
      html+='</li>';
    });
    html+='</ul>';
  }
  html+='</div>';

  const pendingConn=pendingChoiceId===null?null:S.connections.find(c=>String(c.id)===String(pendingChoiceId)&&c.from===currentNodeId);
  if(pendingConn){
    const preview=getChoicePreview(walkthroughState,pendingConn);
    if(preview.available){
      const label=pendingConn.label1||t('defaultConnLabel');
      html+=`<div class="wt-preview" data-conn-id="${escapeAttr(String(pendingConn.id))}"><strong class="wt-preview-title">${escapeHtml(t('walkthroughPreview'))}: ${escapeHtml(label)}</strong>`;
      html+=preview.description?`<div class="wt-preview-description">${formatDescription(preview.description)}</div>`:`<div class="wt-preview-empty">${escapeHtml(t('walkthroughNoDescription'))}</div>`;
      if(preview.requirements.length){
        html+=`<div class="wt-preview-section"><span>${escapeHtml(t('walkthroughPreviewRequirements'))}:</span><ul>`;
        preview.requirements.forEach(req=>{html+=`<li>${escapeHtml(formatRequirement(req))}</li>`;});html+='</ul></div>';
      }
      if(preview.consequences.length){
        html+=`<div class="wt-preview-section"><span>${escapeHtml(t('walkthroughPreviewEffects'))}:</span><ul>`;
        preview.consequences.forEach(effect=>{html+=`<li>${escapeHtml(formatConsequence(effect))}</li>`;});html+='</ul></div>';
      }
      html+=`<button type="button" id="walkthrough-continue" class="btn-save">${escapeHtml(t('walkthroughContinue'))}</button></div>`;
    }else pendingChoiceId=null;
  }

  const history=getHistory(walkthroughState);
  if(history.length>1){
    const pageSize=historyPageSize(),pageCount=Math.max(1,Math.ceil(history.length/pageSize));
    historyPage=Math.min(Math.max(0,historyPage),pageCount-1);
    html+=`<section class="wt-history${historySectionExpanded?' is-expanded':''}" aria-labelledby="walkthrough-history-title"><div class="wt-history-head"><strong id="walkthrough-history-title">${escapeHtml(t('walkthroughHistory'))}</strong><button type="button" id="walkthrough-history-toggle" class="wt-section-toggle wt-history-disclosure" aria-expanded="${historySectionExpanded?'true':'false'}" aria-controls="walkthrough-history-body">${iconMarkup(historySectionExpanded?'collapse':'expand')}<span>${escapeHtml(historySectionExpanded?t('walkthroughHistoryHide'):t('walkthroughHistoryShow'))}</span></button></div>`;
    if(historySectionExpanded){
      const pageStart=historyPage*pageSize,pageEnd=Math.min(history.length,pageStart+pageSize);
      html+=`<div id="walkthrough-history-body" class="wt-history-body"><ol class="wt-history-list" start="${pageStart+1}">`;
      history.slice(pageStart,pageEnd).forEach((step,offset)=>{
        const idx=pageStart+offset,node=S.nodes.find(n=>n.id===step.nodeId),cls=idx===walkthroughState.currentStep?'wt-history-current':'wt-history-past';
        const historicalState={steps:walkthroughState.steps,currentStep:idx};
        const historicalChoices=getAvailableChoices(historicalState,S.nodes,S.connections,getStatSchemaForChapter);
        const nextStep=history[idx+1]||null,selectedId=nextStep?.connId==null?null:String(nextStep.connId);
        const selectedChoice=selectedId==null?null:historicalChoices.find(choice=>String(choice.conn.id)===selectedId);
        const expanded=historyExpandedSteps.has(idx);
        html+=`<li class="${cls}" data-history-step="${idx}"><div class="wt-history-row"><button type="button" class="wt-history-btn" data-step="${idx}"><span class="wt-history-index" aria-hidden="true">${idx+1}.</span><span>${escapeHtml(node?.title||'???')}</span></button>`;
        if(historicalChoices.length){
          html+=`<button type="button" class="wt-history-options-toggle" data-history-toggle="${idx}" aria-expanded="${expanded?'true':'false'}" aria-controls="wt-history-options-${idx}">${escapeHtml(expanded?t('walkthroughHistoryHideChoices'):t('walkthroughHistoryShowChoices'))}</button>`;
        }
        html+='</div>';
        if(selectedChoice){
          const selectedLabel=selectedChoice.conn.label1||t('defaultConnLabel');
          html+=`<div class="wt-history-selected"><span>${escapeHtml(t('walkthroughHistorySelected'))}:</span> <strong>${escapeHtml(selectedLabel)}</strong></div>`;
        }
        if(historicalChoices.length){
          html+=`<ul id="wt-history-options-${idx}" class="wt-history-options"${expanded?'':' hidden'}>`;
          historicalChoices.forEach(choice=>{
            const choiceId=String(choice.conn.id),isSelected=selectedId===choiceId;
            const optionCls=choice.available?'wt-history-option-available':'wt-history-option-blocked';
            const label=choice.conn.label1||t('defaultConnLabel');
            html+=`<li class="wt-history-option ${optionCls}${isSelected?' is-selected':''}" data-conn-id="${escapeAttr(choiceId)}">${isSelected?`<span class="wt-history-check" aria-hidden="true">${iconMarkup('success')}</span> `:''}${escapeHtml(label)}</li>`;
          });
          html+='</ul>';
        }
        html+='</li>';
      });
      html+='</ol>';
      if(pageCount>1){
        html+=`<nav class="wt-history-pagination" aria-label="${escapeAttr(t('walkthroughHistoryPagination'))}"><button type="button" class="wt-history-page-btn wt-history-prev" data-history-page="${historyPage-1}"${historyPage===0?' disabled':''}>${iconMarkup('undo')}<span>${escapeHtml(t('walkthroughHistoryPrevPage'))}</span></button><span class="wt-history-page-status" aria-live="polite">${escapeHtml(t('walkthroughHistoryPage',{current:historyPage+1,total:pageCount}))}</span><button type="button" class="wt-history-page-btn wt-history-next" data-history-page="${historyPage+1}"${historyPage>=pageCount-1?' disabled':''}><span>${escapeHtml(t('walkthroughHistoryNextPage'))}</span>${iconMarkup('redo')}</button></nav>`;
      }
      html+='</div>';
    }
    html+='</section>';
  }
  html+='<div class="wt-nav-actions">';
  if(walkthroughState.currentStep>0)html+=`<button id="walkthrough-back" class="btn-danger wt-destructive-action">${iconMarkup('undo')}<span>${escapeHtml(t('walkthroughBack'))}</span></button>`;
  html+=`<button id="walkthrough-restart" class="btn-danger wt-destructive-action">${iconMarkup('restore')}<span>${escapeHtml(t('walkthroughRestart'))}</span></button></div></div>`;
  content.innerHTML=html;

  content.querySelectorAll('.wt-choice-btn').forEach(btn=>btn.addEventListener('click',e=>{
    const el=/** @type {HTMLButtonElement} */(e.currentTarget);
    if(el.getAttribute('aria-disabled')==='true')return;
    pendingChoiceId=el.dataset.connId||null;
    renderWalkthroughState();
    document.getElementById('walkthrough-continue')?.focus();
  }));

  document.getElementById('walkthrough-continue')?.addEventListener('click',()=>{
    if(!walkthroughState||pendingChoiceId===null)return;
    const conn=S.connections.find(c=>String(c.id)===String(pendingChoiceId));
    if(!conn||!getChoicePreview(walkthroughState,conn).available)return;
    walkthroughState=makeChoice(walkthroughState,conn,S.nodes,getStatSchemaForChapter,compileDerived(S.chapterSettings||{}),S.chapterSettings||{});
    pendingChoiceId=null;historyPage=historyPageForStep(walkthroughState.currentStep);renderWalkthroughState();scrollWalkthroughTop();highlightCurrentNode();
  });

  document.getElementById('walkthrough-history-toggle')?.addEventListener('click',()=>{
    historySectionExpanded=!historySectionExpanded;
    if(historySectionExpanded&&walkthroughState)historyPage=historyPageForStep(walkthroughState.currentStep);
    renderWalkthroughState();
    document.getElementById('walkthrough-history-toggle')?.focus({preventScroll:true});
  });
  content.querySelectorAll('.wt-history-page-btn').forEach(btn=>btn.addEventListener('click',e=>{
    const el=/** @type {HTMLButtonElement} */(e.currentTarget),target=parseInt(el.dataset.historyPage||'',10);
    if(!walkthroughState||isNaN(target)||el.disabled)return;
    const previous=historyPage;historyPage=target;renderWalkthroughState();
    const selector=target>previous?'.wt-history-prev':'.wt-history-next';
    (content.querySelector(selector)||document.getElementById('walkthrough-history-toggle'))?.focus({preventScroll:true});
    content.querySelector('.wt-history')?.scrollIntoView({block:'nearest'});
  }));
  content.querySelectorAll('.wt-history-btn').forEach(btn=>btn.addEventListener('click',e=>{
    const idx=parseInt(/** @type {HTMLElement} */(e.currentTarget).dataset.step||'',10);
    if(!isNaN(idx)&&walkthroughState){pendingChoiceId=null;walkthroughState=jumpToStep(walkthroughState,idx);historyPage=historyPageForStep(idx);renderWalkthroughState();scrollWalkthroughTop();highlightCurrentNode();}
  }));
  content.querySelectorAll('.wt-history-options-toggle').forEach(btn=>btn.addEventListener('click',e=>{
    const idx=parseInt(/** @type {HTMLElement} */(e.currentTarget).dataset.historyToggle||'',10);
    if(isNaN(idx))return;
    if(historyExpandedSteps.has(idx))historyExpandedSteps.delete(idx);else historyExpandedSteps.add(idx);
    renderWalkthroughState();
    content.querySelector(`.wt-history-options-toggle[data-history-toggle="${idx}"]`)?.focus();
  }));
  document.getElementById('walkthrough-back')?.addEventListener('click',()=>{
    if(walkthroughState){pendingChoiceId=null;walkthroughState=stepBack(walkthroughState,1);historyPage=historyPageForStep(walkthroughState.currentStep);renderWalkthroughState();scrollWalkthroughTop();highlightCurrentNode();}
  });
  document.getElementById('walkthrough-restart')?.addEventListener('click',()=>{pendingChoiceId=null;historyExpandedSteps.clear();historySectionExpanded=false;historyPage=0;walkthroughState=null;startWalkthrough();});
  document.getElementById('walkthrough-stats-toggle')?.addEventListener('click',()=>{
    flushPendingSaves();const before=cloneState();S.walkthroughStatsVisible=!statsVisible;
    commitHistory(S.walkthroughStatsVisible?t('walkthroughEffectsShowHistory'):t('walkthroughEffectsHideHistory'),{before,presentationOnly:true});
    renderWalkthroughState();
  });
}

function highlightCurrentNode(){
  if(!walkthroughState)return;S.selectedNodeId=getCurrentNode(walkthroughState);if(S.fx.render)S.fx.render();
}
function escapeHtml(str){const div=document.createElement('div');div.textContent=String(str??'');return div.innerHTML;}
function escapeAttr(str){return escapeHtml(str).replace(/`/g,'&#96;');}
function formatDescription(desc){
  if(!desc)return '';
  return String(desc).split(/\n\n+/).filter(p=>p.trim()).map(p=>`<p>${escapeHtml(p).replace(/\n/g,'<br>')}</p>`).join('');
}
function formatRequirement(req){return req?`${req.category}/${formatSharedRequirement(req)}`:'';}
function formatConsequence(effect){
  const name=[effect?.category,effect?.stat].filter(Boolean).join('/');
  const parts=[];
  if(effect?.value!==undefined&&effect?.value!==null&&String(effect.value).trim()!==''){
    const n=Number(effect.value);parts.push(Number.isFinite(n)?`${n>=0?'+':''}${n}`:String(effect.value));
  }
  if(effect?.text!==undefined&&effect?.text!==null&&String(effect.text).trim()!=='')parts.push(`«${String(effect.text).trim()}»`);
  return `${name}${parts.length?': '+parts.join(', '):''}`;
}

export function resetWalkthrough(){walkthroughState=null;pendingChoiceId=null;historyExpandedSteps.clear();historySectionExpanded=false;historyPage=0;}
export function getWalkthroughState(){return walkthroughState;}
export function getWalkthroughPendingChoiceId(){return pendingChoiceId;}
export function setWalkthroughState(st){
  pendingChoiceId=null;historyExpandedSteps.clear();historySectionExpanded=false;historyPage=0;
  if(st&&Array.isArray(st.steps)&&st.steps.length&&typeof st.currentStep==='number')walkthroughState=st;
  else walkthroughState=null;
}
