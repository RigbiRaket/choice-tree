// src/ui/zoomcontrols.js — вертикальный, переключаемый контрол масштаба (задача 4).
// Текущий zoom остаётся состоянием камеры; в проекте сохраняются только вид
// контрола и его видимость. Ползунок и кнопки используют одну transform-математику.
import {S} from '../state.js';
import {
  CANVAS_MIN_SCALE,CANVAS_MAX_SCALE,CANVAS_SCALE_STEP,CANVAS_CONTROL_SCALE_STEP,
  clampCanvasScale,stepCanvasScale,computeWorldViewport,getWorldViewportCenter,zoomTransformAtWorldPoint,
} from '../core/canvas.js';
import {emitModelChange} from '../model/events.js';
import {$,canvas,updateTransform} from './dom.js';
import {cloneState,commitHistory,flushPendingSaves} from './history.js';
import {t} from '../i18n/ru.js';
import {requestPanelLayout} from './panellayout.js';

let initialized=false;
let layoutFrame=0;

function percentLabel(scale){return `${Math.round(scale*100)}%`;}
export function normalizeZoomControlSettings(raw){
  const src=raw&&typeof raw==='object'?raw:{};
  return{mode:src.mode==='buttons'?'buttons':'slider',visible:src.visible!==false};}
function ensureSettings(){S.zoomControlSettings=normalizeZoomControlSettings(S.zoomControlSettings);return S.zoomControlSettings;}
function getViewportAnchor(){
  const rect=canvas.getBoundingClientRect();
  const world=computeWorldViewport({x:S.canvasOffsetX,y:S.canvasOffsetY,scale:S.scale},rect.width,rect.height);
  return{anchor:getWorldViewportCenter(world),width:rect.width,height:rect.height};}
function applyScaleAtAnchor(scale,anchor,width,height){
  const tr=zoomTransformAtWorldPoint({x:S.canvasOffsetX,y:S.canvasOffsetY,scale:S.scale},anchor,clampCanvasScale(scale),width,height);
  S.canvasOffsetX=tr.x;S.canvasOffsetY=tr.y;S.scale=tr.scale;updateTransform();}
/** Мгновенный zoom вокруг центра viewport без промежуточных кадров. */
export function setCanvasScaleAtCenter(nextScale){
  const target=clampCanvasScale(nextScale);
  if(Math.abs(target-S.scale)<1e-6){syncZoomControl();return;}
  const a=getViewportAnchor();applyScaleAtAnchor(target,a.anchor,a.width,a.height);
}
function changeByButton(direction){
  setCanvasScaleAtCenter(stepCanvasScale(S.scale,direction,CANVAS_CONTROL_SCALE_STEP));}
function commitControlSetting(label,mutate){
  flushPendingSaves();const before=cloneState(),settings=ensureSettings(),old=JSON.stringify(settings);mutate(settings);
  S.zoomControlSettings=normalizeZoomControlSettings(settings);if(JSON.stringify(S.zoomControlSettings)===old){syncZoomControl();return false;}
  syncZoomControl();const changed=commitHistory(label,{before,presentationOnly:true});if(changed){S._connectionPresentationOnly=true;emitModelChange();}return changed;}
function rectsOverlap(a,b,pad=0){return a.left<b.right+pad&&a.right>b.left-pad&&a.top<b.bottom+pad&&a.bottom>b.top-pad;}

/** Phase 5: ambient geometry is owned by PanelLayoutManager. */
export function syncZoomControlLayout(){requestPanelLayout('zoom-control');}
export function scheduleZoomControlLayout(){if(layoutFrame)return;layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;requestPanelLayout('zoom-control');});}

export function syncZoomControl(){
  const group=$('zoom-control'),slider=$('zoom-slider'),output=$('zoom-value'),sliderView=document.querySelector('.zoom-slider-view'),buttonsView=document.querySelector('.zoom-buttons-view');
  if(!group||!slider||!output)return;
  const settings=ensureSettings(),scale=clampCanvasScale(S.scale);
  group.hidden=!settings.visible;group.dataset.mode=settings.mode;
  sliderView.hidden=settings.mode!=='slider';buttonsView.hidden=settings.mode!=='buttons';
  slider.value=String(scale);
  const text=percentLabel(scale);output.value=text;output.textContent=text;
  slider.setAttribute('aria-valuetext',text);slider.removeAttribute('title');slider.dataset.tooltip=t('zoomCurrent',{value:text});
  const plus=$('zoom-in'),minus=$('zoom-out');
  if(plus)plus.disabled=scale>=CANVAS_MAX_SCALE-1e-6;if(minus)minus.disabled=scale<=CANVAS_MIN_SCALE+1e-6;
  const modeSlider=$('zoom-mode-slider'),modeButtons=$('zoom-mode-buttons'),visible=$('cb-zoom-control-visible');
  if(modeSlider)modeSlider.checked=settings.mode==='slider';if(modeButtons)modeButtons.checked=settings.mode==='buttons';if(visible)visible.checked=settings.visible;
  scheduleZoomControlLayout();}

export function initZoomControl(){
  if(initialized)return;
  const group=$('zoom-control'),slider=$('zoom-slider'),plus=$('zoom-in'),minus=$('zoom-out');if(!group||!slider)return;
  initialized=true;S.zoomControlSettings=normalizeZoomControlSettings(S.zoomControlSettings);
  slider.min=String(CANVAS_MIN_SCALE);slider.max=String(CANVAS_MAX_SCALE);slider.step=String(CANVAS_SCALE_STEP);
  slider.setAttribute('aria-label',t('zoomSliderLabel'));group.setAttribute('aria-label',t('zoomControlsLabel'));
  plus?.setAttribute('aria-label',t('zoomIn'));if(plus){plus.removeAttribute('title');plus.dataset.iconTooltip=t('zoomIn');}
  minus?.setAttribute('aria-label',t('zoomOut'));if(minus){minus.removeAttribute('title');minus.dataset.iconTooltip=t('zoomOut');}
  slider.addEventListener('input',()=>setCanvasScaleAtCenter(slider.value));
  slider.addEventListener('change',()=>setCanvasScaleAtCenter(slider.value));
  plus?.addEventListener('click',()=>changeByButton(1));minus?.addEventListener('click',()=>changeByButton(-1));
  for(const btn of [plus,minus])btn?.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&navigator.vibrate)navigator.vibrate(7);});
  $('zoom-mode-slider')?.addEventListener('change',e=>{if(e.target.checked)commitControlSetting('Вид управления масштабом',x=>x.mode='slider');});
  $('zoom-mode-buttons')?.addEventListener('change',e=>{if(e.target.checked)commitControlSetting('Вид управления масштабом',x=>x.mode='buttons');});
  $('cb-zoom-control-visible')?.addEventListener('change',e=>commitControlSetting('Видимость управления масштабом',x=>x.visible=!!e.target.checked));
  window.addEventListener('resize',scheduleZoomControlLayout);
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(scheduleZoomControlLayout).observe(group);
  S.fx.syncZoomControl=syncZoomControl;S.fx.syncZoomControlLayout=scheduleZoomControlLayout;S.fx.cancelZoomAnimation=()=>{};syncZoomControl();}

export function getCanvasScale(){return S.scale;}
