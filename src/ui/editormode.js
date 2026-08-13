// @ts-check
// Design Phase 6 — explicit window mode for primary inspectors. Criteria and
// other utility surfaces remain managed by PanelLayoutManager.
import {S} from '../state.js';
import {$,nodeEditor,connEditor} from './dom.js';
import {requestPanelLayout,getInspectorPairState} from './panellayout.js';
import {setControlIcon,setIconTooltip} from './icons.js';

const overlay=$('editor-modal-overlay');
const panels=[nodeEditor,connEditor].filter(Boolean);
const visible=el=>!!el&&el.style.display!=='none'&&getComputedStyle(el).display!=='none';
const intentOpen=el=>!!el&&(el.dataset.inspectorIntent?el.dataset.inspectorIntent==='open':visible(el));

function clearLegacySideLayout(){
  document.body.classList.remove('editor-panels-side-coordinating','editor-panels-side-clearance','editor-panels-side-stacked','editor-panels-path-stacked');
  for(const name of ['--editor-side-right','--editor-side-max-width','--editor-stack-top','--editor-stack-editor-height','--editor-side-surface-left','--path-stack-top'])document.body.style.removeProperty(name);
  document.querySelectorAll('.editor-side-surface-active').forEach(el=>el.classList.remove('editor-side-surface-active'));
  nodeEditor?.style.removeProperty('left');nodeEditor?.style.removeProperty('right');nodeEditor?.style.removeProperty('top');
  connEditor?.style.removeProperty('left');connEditor?.style.removeProperty('right');connEditor?.style.removeProperty('top');
}
function syncWindowButtons(modal){
  document.querySelectorAll('[data-inspector-window-toggle]').forEach(btn=>{
    btn.setAttribute('aria-pressed',String(modal));
    const label=modal?'Вернуть редакторы в рабочую область':'Открыть редакторы в оконном режиме';
    setControlIcon(btn,modal?'restore':'float');setIconTooltip(btn,label);
  });
}
function setPanelModalA11y(panel,modal){
  if(!panel)return;
  panel.setAttribute('role',modal?'dialog':'region');
  if(modal)panel.setAttribute('aria-modal','true');else panel.removeAttribute('aria-modal');
}

export function updateSideSurfaceLayout(){requestPanelLayout('editor-surface-change');}
function updateModalSurface(){
  const modal=!!S.uiEditorPanelsModal;
  document.body.classList.toggle('editor-panels-modal',modal);
  const nodeOpen=intentOpen(nodeEditor),connOpen=intentOpen(connEditor);
  // Inspector Pair visibility remains owned by PanelLayoutManager in window
  // mode too: Spacious may pair, tighter layouts tab, Focus shows one.
  setPanelModalA11y(nodeEditor,modal);setPanelModalA11y(connEditor,modal);syncWindowButtons(modal);
  if(overlay){const shown=modal&&(nodeOpen||connOpen);overlay.hidden=!shown;overlay.setAttribute('aria-hidden',String(!shown));}
  if(modal)clearLegacySideLayout();
  requestPanelLayout('editor-mode');
}
export function syncEditorPanelMode(){updateModalSurface();}
function closeVisibleModalEditors(){
  if(!S.uiEditorPanelsModal)return false;
  const active=getInspectorPairState().activeId;
  if(active==='conn-editor'&&intentOpen(connEditor)){$('close-conn')?.click();return true;}
  if(intentOpen(nodeEditor)){$('close-editor')?.click();return true;}
  if(intentOpen(connEditor)){$('close-conn')?.click();return true;}
  return false;
}
function toggleWindowMode(){
  const cb=$('cb-editor-panels-modal');
  if(cb){cb.checked=!S.uiEditorPanelsModal;cb.dispatchEvent(new Event('change',{bubbles:true}));return;}
  S.uiEditorPanelsModal=!S.uiEditorPanelsModal;updateModalSurface();
}
if(overlay)overlay.addEventListener('pointerdown',e=>{if(e.target!==overlay)return;e.preventDefault();closeVisibleModalEditors();});
document.querySelectorAll('[data-inspector-window-toggle]').forEach(btn=>btn.addEventListener('click',toggleWindowMode));
const observer=new MutationObserver(updateModalSurface);
// Phase 6: inspectorIntent is the canonical open/closed input. Watching style/class
// here would make this controller observe its own modal geometry/classes and can
// create an infinite MutationObserver feedback loop.
panels.forEach(panel=>observer.observe(panel,{attributes:true,attributeFilter:['data-inspector-intent']}));
window.addEventListener('resize',()=>requestPanelLayout('editor-resize'));
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||!S.uiEditorPanelsModal)return;closeVisibleModalEditors();});
S.fx.syncEditorPanelMode=syncEditorPanelMode;S.fx.updateEditorSideLayout=updateSideSurfaceLayout;
syncEditorPanelMode();
