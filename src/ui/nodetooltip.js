// src/ui/nodetooltip.js — единый styled GUI-tooltip foundation для HTML/SVG controls.
// Нативный browser `title` намеренно не используется: один tooltip channel,
// aria-describedby добавляется только пока видимая подсказка относится к trigger.
let tooltip=null;
let currentAnchor=null;
let hoverAnchor=null;
let keyboardFocusAnchor=null;
let pointerAction=null;
let showTimer=0;
let focusTimer=0;
let focusTicket=0;
let hideTimer=0;
let positionFrame=0;
let lastShownAt=0;
let inputModality='keyboard';
let suppressEscapeRestoreFocus=false;
let escapeRestoreReleaseTimer=0;
let genericTooltipReady=false;
let removalObserver=null;

const TOOLTIP_MOUSE_DELAY=250;
const TOOLTIP_FOCUS_DELAY=160;
const TOOLTIP_SUBSEQUENT_DELAY=60;
const TOOLTIP_SUBSEQUENT_WINDOW=1000;
const TOOLTIP_HIDE_GRACE=60;
const TOOLTIP_AFTER_POINTER_ACTION_DELAY=300;
const TOOLBAR_TOOLTIP_GAP=6;
const TOOLTIP_SELECTOR='[data-tooltip],[data-icon-tooltip]';

function clearShowTimer(){if(showTimer){clearTimeout(showTimer);showTimer=0;}}
function cancelFocusTooltipSchedule(){
  focusTicket++;
  if(focusTimer){clearTimeout(focusTimer);focusTimer=0;}
}
function clearHideTimer(){if(hideTimer){clearTimeout(hideTimer);hideTimer=0;}}
function stopPositionTracking(){if(positionFrame){cancelAnimationFrame(positionFrame);positionFrame=0;}}
function sanitizeAnchor(anchor){if(anchor?.removeAttribute)anchor.removeAttribute('title');return anchor;}
function tooltipLabel(anchor){
  return String(anchor?.dataset?.tooltip||anchor?.dataset?.iconTooltip||anchor?.getAttribute?.('aria-label')||'').trim();
}

/**
 * Подключает styled tooltip к любому DOM/SVG trigger без native title.
 * @param {Element} anchor
 * @param {string} label
 * @param {{ariaLabel?:boolean,icon?:boolean}} options
 */
export function setStyledTooltip(anchor,label,{ariaLabel=false,icon=false}={}){
  if(!anchor)return;
  sanitizeAnchor(anchor);
  const text=String(label??'').trim();
  if(icon)delete anchor.dataset.tooltip;else delete anchor.dataset.iconTooltip;
  if(!text){
    delete anchor.dataset.tooltip;
    delete anchor.dataset.iconTooltip;
    if(currentAnchor===anchor)hideNodeActionTooltip();
    return;
  }
  if(icon)anchor.dataset.iconTooltip=text;else anchor.dataset.tooltip=text;
  if(ariaLabel)anchor.setAttribute('aria-label',text);
  if(currentAnchor===anchor&&tooltip&&!tooltip.hidden){
    tooltip.textContent=text;
    positionTooltip(anchor);
  }
}

function ensureTooltip(){
  if(tooltip&&tooltip.isConnected)return tooltip;
  tooltip=document.getElementById('node-action-tooltip');
  if(!tooltip){
    tooltip=document.createElement('div');
    tooltip.id='node-action-tooltip';
    tooltip.className='node-action-tooltip';
    tooltip.setAttribute('role','tooltip');
    tooltip.hidden=true;
    document.body.appendChild(tooltip);
  }
  return tooltip;
}

function tooltipAnchorRect(anchor){
  if(!anchor?.getBoundingClientRect)return null;
  // SVG <g> bounds are not a stable hit-box under browser/page zoom: nested
  // <svg><use> geometry can make the group's client rect wider than the visible
  // button. Node actions have an explicit 24x22 background rect; use that exact
  // rendered rect so the styled tooltip is centered over what the user sees.
  if(anchor.dataset?.tooltipPlacement==='node-above-center'){
    const hit=[...(anchor.children||[])].find(el=>String(el.tagName||'').toLowerCase()==='rect');
    const rect=hit?.getBoundingClientRect?.();
    if(rect&&rect.width>0&&rect.height>0)return rect;
  }
  return anchor.getBoundingClientRect();
}

function positionTooltip(anchor){
  const tip=ensureTooltip();
  if(tip.hidden||!anchor?.isConnected)return;
  const anchorRect=tooltipAnchorRect(anchor);
  if(!anchorRect)return;
  const tipRect=tip.getBoundingClientRect();
  const gap=8,pad=8;
  const centeredLeft=anchorRect.left+(anchorRect.width-tipRect.width)/2;
  const unclampedCenter=centeredLeft>=pad&&centeredLeft+tipRect.width<=window.innerWidth-pad;
  let left=unclampedCenter?centeredLeft:Math.max(pad,Math.min(centeredLeft,window.innerWidth-tipRect.width-pad));

  // Toolbar can grow to several rows under browser zoom. A tooltip positioned
  // above a lower-row button would then live *inside* the fixed toolbar and be
  // covered by it. Treat the complete live toolbar rect as the exclusion edge:
  // whenever there is room, toolbar tooltips start below its actual bottom.
  const toolbar=anchor.closest?.('.toolbar');
  const liveToolbar=toolbar||document.querySelector?.('.toolbar');
  const toolbarRect=liveToolbar?.getBoundingClientRect?.()||null;
  const panel=anchor.closest?.('.panel-frame')||anchor.closest?.('#path-variants-panel');
  const panelHeader=anchor.closest?.('.panel-frame-header');
  let top=anchorRect.top-tipRect.height-gap;
  let placeBelow=top<pad;
  if(toolbar){
    const desiredTop=toolbarRect.bottom+TOOLBAR_TOOLTIP_GAP;
    const viewportMaxTop=Math.max(pad,window.innerHeight-tipRect.height-pad);
    top=Math.min(desiredTop,viewportMaxTop);
    placeBelow=top>=toolbarRect.bottom-0.5;
    tip.classList.add('is-toolbar-tooltip');
  }else{
    // Header controls in a managed panel often sit immediately below the live
    // toolbar. If the normal "above" placement would enter that toolbar band,
    // render below the control instead. This keeps Palette reset/close tooltips
    // visible at 100–200% without letting them escape above the app chrome.
    const toolbarFloor=toolbarRect?toolbarRect.bottom+TOOLBAR_TOOLTIP_GAP:pad;
    if(placeBelow||(panelHeader&&top<toolbarFloor)){
      top=anchorRect.bottom+gap;
      placeBelow=true;
    }
    tip.classList.remove('is-toolbar-tooltip');
  }
  tip.classList.toggle('is-panel-tooltip',!!panel);
  top=Math.max(pad,Math.min(top,window.innerHeight-tipRect.height-pad));
  tip.classList.toggle('is-below',placeBelow);
  tip.style.left=`${Math.round(left)}px`;
  tip.style.top=`${Math.round(top)}px`;
}

function startPositionTracking(){
  stopPositionTracking();
  const tick=()=>{
    if(!tooltip||tooltip.hidden||!currentAnchor?.isConnected){positionFrame=0;return;}
    positionTooltip(currentAnchor);
    positionFrame=requestAnimationFrame(tick);
  };
  positionFrame=requestAnimationFrame(tick);
}

function hideCurrentVisual(){
  stopPositionTracking();
  if(currentAnchor?.isConnected)currentAnchor.removeAttribute('aria-describedby');
  currentAnchor=null;
  if(!tooltip)return;
  tooltip.hidden=true;
  tooltip.classList.remove('is-below','is-toolbar-tooltip','is-panel-tooltip');
}

function showTooltip(anchor,label){
  clearShowTimer();clearHideTimer();
  if(!anchor?.isConnected)return;
  sanitizeAnchor(anchor);
  const text=String(label||tooltipLabel(anchor)).trim();
  if(!text)return;
  const tip=ensureTooltip();
  if(currentAnchor&&currentAnchor!==anchor&&currentAnchor.isConnected)currentAnchor.removeAttribute('aria-describedby');
  currentAnchor=anchor;
  tip.textContent=text;
  tip.hidden=false;
  anchor.setAttribute('aria-describedby',tip.id);
  lastShownAt=Date.now();
  positionTooltip(anchor);
  startPositionTracking();
}

function tooltipDelay(kind){
  if(lastShownAt&&Date.now()-lastShownAt<=TOOLTIP_SUBSEQUENT_WINDOW)return TOOLTIP_SUBSEQUENT_DELAY;
  return kind==='focus'?TOOLTIP_FOCUS_DELAY:TOOLTIP_MOUSE_DELAY;
}

function keyboardFocusOwnsTooltip(anchor=keyboardFocusAnchor){
  if(!anchor||anchor!==keyboardFocusAnchor||!anchor.isConnected)return false;
  const active=document.activeElement;
  return active===anchor||anchor.contains?.(active);
}

function keyboardFocusOwnsCurrentTooltip(){
  return currentAnchor===keyboardFocusAnchor&&keyboardFocusOwnsTooltip(currentAnchor);
}

function scheduleFocusTooltip(anchor,label,delayOverride=null){
  if(!anchor?.isConnected)return;
  cancelFocusTooltipSchedule();clearHideTimer();
  if(currentAnchor&&currentAnchor!==anchor)hideCurrentVisual();
  const ticket=focusTicket;
  const delay=delayOverride??tooltipDelay('focus');
  focusTimer=setTimeout(()=>{
    focusTimer=0;
    if(ticket!==focusTicket||keyboardFocusAnchor!==anchor||!keyboardFocusOwnsTooltip(anchor))return;
    showTooltip(anchor,label);
  },delay);
}

function scheduleTooltip(anchor,label,kind='mouse',delayOverride=null){
  if(!anchor?.isConnected)return;
  if(kind==='focus'){scheduleFocusTooltip(anchor,label,delayOverride);return;}
  clearShowTimer();clearHideTimer();
  // A tooltip for a previous trigger must never remain frozen while the user
  // already points at another control and waits for that control's delay.
  if(currentAnchor&&currentAnchor!==anchor)hideCurrentVisual();
  const delay=delayOverride??tooltipDelay(kind);
  showTimer=setTimeout(()=>{
    showTimer=0;
    if(anchor!==hoverAnchor||!anchor.isConnected)return;
    showTooltip(anchor,label);
  },delay);
}

function restoreKeyboardFocusTooltip(exceptAnchor=null){
  const a=keyboardFocusAnchor;
  if(!a||a===exceptAnchor||!keyboardFocusOwnsTooltip(a))return false;
  scheduleFocusTooltip(a,tooltipLabel(a),TOOLTIP_SUBSEQUENT_DELAY);
  return true;
}

function scheduleHide(){
  // Keyboard focus only protects the tooltip that actually belongs to that
  // focused trigger. It must not keep a hover tooltip on another button alive.
  if(keyboardFocusOwnsCurrentTooltip())return;
  clearShowTimer();clearHideTimer();
  hideTimer=setTimeout(()=>{hideTimer=0;hideNodeActionTooltip();},TOOLTIP_HIDE_GRACE);
}

export function hideNodeActionTooltip(){
  clearShowTimer();cancelFocusTooltipSchedule();clearHideTimer();
  hideCurrentVisual();
}

/**
 * Делает SVG-группу полноценной кнопкой и подключает общую HTML-подсказку.
 * Tooltip lifecycle остаётся только в delegated foundation ниже: прямые handlers
 * здесь создавали гонки mouse/focus после click при rerender SVG.
 * @param {SVGGElement} group
 * @param {{label:string,onActivate:()=>void,pressed?:boolean,expanded?:boolean}} options
 */
export function setupNodeActionButton(group,{label,onActivate,pressed,expanded}){
  group.setAttribute('role','button');
  group.setAttribute('tabindex','0');
  group.dataset.tooltipPlacement='node-above-center';
  setStyledTooltip(group,label,{ariaLabel:true,icon:true});
  if(typeof pressed==='boolean')group.setAttribute('aria-pressed',String(pressed));
  if(typeof expanded==='boolean')group.setAttribute('aria-expanded',String(expanded));

  const activate=e=>{
    e.preventDefault();
    e.stopPropagation();
    onActivate();
  };
  group.addEventListener('click',activate);
  group.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '||e.code==='Space')activate(e);});
}

function sanitizeTooltipTree(node){
  if(!(node instanceof Element))return;
  if(node.matches?.(TOOLTIP_SELECTOR))sanitizeAnchor(node);
  node.querySelectorAll?.(TOOLTIP_SELECTOR).forEach(sanitizeAnchor);
}

function pointAnchor(x,y,fallbackTarget=null){
  const under=Number.isFinite(x)&&Number.isFinite(y)?document.elementFromPoint?.(x,y):null;
  return sanitizeAnchor(under?.closest?.(TOOLTIP_SELECTOR)||fallbackTarget?.closest?.(TOOLTIP_SELECTOR)||null);
}

/**
 * Делегированная tooltip foundation. Импортируется Tree, Hub и Kanban.
 * Hover, keyboard-focus и pointer-activation имеют раздельное ownership, поэтому
 * click/focus/rerender не могут заблокировать следующие tooltip и не оставляют
 * старую подсказку висеть у предыдущего trigger.
 */
export function initIconTooltips(){
  if(genericTooltipReady)return;
  genericTooltipReady=true;
  const findAnchor=target=>sanitizeAnchor(target?.closest?.(TOOLTIP_SELECTOR)||null);
  document.querySelectorAll?.(TOOLTIP_SELECTOR).forEach(sanitizeAnchor);

  document.addEventListener('mouseover',e=>{
    const a=findAnchor(e.target);
    if(!a||a.contains(e.relatedTarget))return;
    inputModality='pointer';
    hoverAnchor=a;
    scheduleTooltip(a,tooltipLabel(a),'mouse');
  });

  document.addEventListener('mouseout',e=>{
    const a=findAnchor(e.target);
    if(!a||a.contains(e.relatedTarget))return;
    if(hoverAnchor===a)hoverAnchor=null;
    if(currentAnchor===a&&!keyboardFocusOwnsCurrentTooltip())hideCurrentVisual();
    if(!restoreKeyboardFocusTooltip(a))scheduleHide();
  });

  document.addEventListener('focusin',e=>{
    const a=findAnchor(e.target);
    if(!a)return;
    // Escape handlers commonly close an overlay/input and synchronously restore
    // focus to its launcher. That restoration is navigation housekeeping, not a
    // new keyboard exploration step, so it must not immediately spawn a tooltip.
    // The suppression lives only for the current Escape task; a later Tab/arrow
    // focus behaves normally and still receives the accessible styled tooltip.
    if(suppressEscapeRestoreFocus){
      keyboardFocusAnchor=null;
      cancelFocusTooltipSchedule();
      return;
    }
    // Only an actual keyboard modality may claim focus ownership. Relying on
    // :focus-visible here is browser-dependent after pointer clicks and was one
    // source of the intermittent stuck-tooltip state.
    if(inputModality==='keyboard'){
      keyboardFocusAnchor=a;
      scheduleTooltip(a,tooltipLabel(a),'focus');
    }else if(keyboardFocusAnchor===a){
      keyboardFocusAnchor=null;
      cancelFocusTooltipSchedule();
    }
  });

  document.addEventListener('focusout',e=>{
    const a=findAnchor(e.target);
    if(!a)return;
    if(keyboardFocusAnchor===a){keyboardFocusAnchor=null;cancelFocusTooltipSchedule();}
    if(currentAnchor!==a)return;
    if(hoverAnchor?.isConnected){scheduleTooltip(hoverAnchor,tooltipLabel(hoverAnchor),'mouse');}
    else hideNodeActionTooltip();
  });

  document.addEventListener('pointerdown',e=>{
    inputModality='pointer';
    keyboardFocusAnchor=null;
    cancelFocusTooltipSchedule();
    const a=findAnchor(e.target);
    hoverAnchor=a;
    pointerAction={anchor:a,x:e.clientX,y:e.clientY};
    // Pointer activation always clears any visible/focus-owned tooltip, even if
    // the click is outside a tooltip trigger. This prevents stale ownership.
    hideNodeActionTooltip();
  },true);

  document.addEventListener('pointerup',e=>{
    inputModality='pointer';
    const action=pointerAction;
    pointerAction=null;
    const x=Number.isFinite(e.clientX)?e.clientX:action?.x;
    const y=Number.isFinite(e.clientY)?e.clientY:action?.y;
    // Reconcile after click handlers/rerender. A trigger may have been replaced
    // under a stationary pointer, in which case no new mouseover event is fired.
    requestAnimationFrame(()=>{
      const a=pointAnchor(x,y,e.target);
      hoverAnchor=a;
      if(!a?.isConnected)return;
      scheduleTooltip(a,tooltipLabel(a),'mouse',TOOLTIP_AFTER_POINTER_ACTION_DELAY);
    });
  },true);

  document.addEventListener('pointercancel',()=>{
    inputModality='pointer';
    pointerAction=null;
    hoverAnchor=null;
    keyboardFocusAnchor=null;
    hideNodeActionTooltip();
  },true);

  document.addEventListener('keydown',e=>{
    inputModality='keyboard';
    pointerAction=null;
    if(e.key==='Escape'){
      keyboardFocusAnchor=null;
      hideNodeActionTooltip();
      suppressEscapeRestoreFocus=true;
      if(escapeRestoreReleaseTimer)clearTimeout(escapeRestoreReleaseTimer);
      escapeRestoreReleaseTimer=setTimeout(()=>{suppressEscapeRestoreFocus=false;escapeRestoreReleaseTimer=0;},0);
    }
  },true);

  document.addEventListener('scroll',()=>{if(currentAnchor?.isConnected)positionTooltip(currentAnchor);},true);
  window.addEventListener('resize',()=>{if(currentAnchor?.isConnected)positionTooltip(currentAnchor);});

  if(typeof MutationObserver!=='undefined'){
    removalObserver=new MutationObserver(records=>{
      for(const record of records){
        if(record.type==='attributes')sanitizeAnchor(record.target);
        for(const node of record.addedNodes||[])sanitizeTooltipTree(node);
      }
      if(hoverAnchor&&!hoverAnchor.isConnected)hoverAnchor=null;
      if(currentAnchor&&!currentAnchor.isConnected)hideNodeActionTooltip();
      if(keyboardFocusAnchor&&!keyboardFocusAnchor.isConnected){keyboardFocusAnchor=null;cancelFocusTooltipSchedule();}
    });
    removalObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['title']});
  }

  // Small readiness sentinel for browser/screenshot harnesses. It does not carry
  // application state and avoids racing a synthetic hover against app startup.
  if(typeof window!=='undefined')window.__mindTreeTooltipReady=true;
}
