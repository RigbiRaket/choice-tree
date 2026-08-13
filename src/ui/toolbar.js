// src/ui/toolbar.js — верхняя панель: переключатели, тема, справка, «прочее» (этап 1.3)
import {S} from '../state.js';
import {createPopup} from '../core/ui.js';
import {DEFAULT_TERMS,TERM_LABELS,applyStaticTexts,t} from '../i18n/ru.js';
import {emitModelChange} from '../model/events.js';
import {$} from './dom.js';
import {applyPalette,openPalette,TEXT_ITEMS,getPaletteForTheme,getTextItemDefault,resetProjectStyles} from './palette.js';
import {cloneState,commitHistory,beginModelCommit,scheduleModelCommit,flushPendingSaves,undo,redo,canUndo,canRedo} from './history.js';
import {setControlLabel,setControlIcon,setIconTooltip} from './icons.js';
import {createChildNode,createSiblingBelow,insertNodeAfter,insertNodeBefore} from './nodeops.js';
import {setUtilityPanelOpen,requestPanelLayout} from './panellayout.js';
import {captureGraphVisualContext,restoreGraphVisualContext} from './camera.js';


function toolbarTooltip(control,label,shortcut=''){
  if(!control)return;const text=shortcut?`${label} · ${shortcut}`:label;
  control.setAttribute('aria-label',label);control.removeAttribute('title');control.dataset.iconTooltip=text;
  if(shortcut)control.dataset.shortcut=shortcut;else delete control.dataset.shortcut;
}
const TOOLBAR_SHORT_LABELS={
  'project-menu-toggle':'toolbarShortProject','toolbar-undo':'toolbarShortUndo','toolbar-redo':'toolbarShortRedo','history-toggle':'toolbarShortHistory',
  'toolbar-create-child':'toolbarShortCreateChild','toolbar-create-sibling':'toolbarShortCreateSibling','toolbar-insert-after':'toolbarShortInsertAfter','toolbar-insert-before':'toolbarShortInsertBefore',
  'toggle-desc':'toolbarShortDescriptions','toggle-stats':'toolbarShortEffects','toggle-spoilers':'toolbarShortSpoilers','help-toggle':'toolbarShortHelp',
  'toggle-conn-desc':'toolbarShortConnections','toggle-reqs':'toolbarShortRequirements','toggle-achs':'toolbarShortAchievements','open-walkthrough':'toolbarShortWalkthrough',
  'search-toggle':'toolbarShortSearch','toolbar-settings':'toolbarShortSettings','theme-toggle':'toolbarShortTheme',
};
function syncToolbarShortLabels(){for(const[id,key]of Object.entries(TOOLBAR_SHORT_LABELS)){const el=$(id);if(el)el.dataset.toolbarShortLabel=t(key);}}
let toolbarGeometryRaf=0,toolbarGeometryNeedsLayout=false,lastToolbarHeight=0;
function publishToolbarGeometry(request=true){
  const tb=document.querySelector('.toolbar');if(!tb)return;
  const height=Math.max(58,Math.ceil(tb.getBoundingClientRect().height||58));
  const changed=height!==lastToolbarHeight;lastToolbarHeight=height;
  document.body.style.setProperty('--app-toolbar-height',`${height}px`);
  document.body.style.setProperty('--app-toolbar-center-offset',`${height/2}px`);
  document.body.style.setProperty('--app-toolbar-quarter-offset',`${height/4}px`);
  if(request||changed)void requestPanelLayout('toolbar-geometry');
}
function scheduleToolbarGeometry(request=true){
  toolbarGeometryNeedsLayout=toolbarGeometryNeedsLayout||request;if(toolbarGeometryRaf)return;
  toolbarGeometryRaf=requestAnimationFrame(()=>{toolbarGeometryRaf=0;const needs=toolbarGeometryNeedsLayout;toolbarGeometryNeedsLayout=false;publishToolbarGeometry(needs);});
}
function initToolbarGeometry(){
  const tb=document.querySelector('.toolbar');if(!tb)return;
  if(typeof ResizeObserver==='function')new ResizeObserver(()=>scheduleToolbarGeometry(true)).observe(tb);
  else window.addEventListener('resize',()=>scheduleToolbarGeometry(true),{passive:true});
  scheduleToolbarGeometry(true);
  window.__toolbarGeometry={sync:()=>publishToolbarGeometry(true),height:()=>lastToolbarHeight};
}
function syncToolbarLabelsMode(request=true){
  document.body.classList.toggle('toolbar-tool-name-hidden',S.toolbarToolNameVisible===false);
  document.body.classList.toggle('toolbar-labels-visible',!!S.toolbarLabelsVisible);
  document.body.classList.toggle('toolbar-group-captions-hidden',S.toolbarGroupCaptionsVisible===false);
  const toolName=$('cb-toolbar-tool-name');if(toolName)toolName.checked=S.toolbarToolNameVisible!==false;
  const cb=$('cb-toolbar-labels');if(cb)cb.checked=!!S.toolbarLabelsVisible;
  const captions=$('cb-toolbar-group-captions');if(captions)captions.checked=S.toolbarGroupCaptionsVisible!==false;
  syncToolbarShortLabels();
  scheduleToolbarGeometry(request);
}
function setSettingsHubOpen(open,{restoreFocus=false}={}){
  const hub=$('settings-hub-panel'),trigger=$('toolbar-settings');if(!hub||!trigger)return;
  if(open)S.fx.setSearchOpen?.(false);
  hub.hidden=!open;trigger.setAttribute('aria-expanded',String(!!open));
  document.body.classList.toggle('settings-hub-open',!!open);
  if(open)requestAnimationFrame(()=>hub.querySelector('button:not(:disabled)')?.focus());
  else if(restoreFocus)trigger.focus();
}
S.fx.setSettingsHubOpen=setSettingsHubOpen;
function initSettingsHub(){
  const hub=$('settings-hub-panel'),trigger=$('toolbar-settings'),close=$('settings-hub-close');if(!hub||!trigger)return;
  trigger.onclick=()=>setSettingsHubOpen(hub.hidden);
  if(close)close.onclick=()=>setSettingsHubOpen(false,{restoreFocus:true});
  hub.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();setSettingsHubOpen(false,{restoreFocus:true});}});
  hub.addEventListener('click',e=>{
    const action=e.target.closest?.('[data-settings-target],[data-settings-close]');if(!action)return;
    const targetId=action.dataset.settingsTarget||'';
    setTimeout(()=>{
      setSettingsHubOpen(false);
      if(targetId){const panel=$(targetId),focusable=panel?.querySelector('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])');if(panel&&getComputedStyle(panel).display!=='none')focusable?.focus();}
    },0);
  });
  document.addEventListener('pointerdown',e=>{if(hub.hidden||hub.contains(e.target)||trigger.contains(e.target))return;setSettingsHubOpen(false);},{passive:true});
}
function syncToolbarToggle(control,{active,label,icon,shortcut=''}){
  if(!control)return;setControlLabel(control,label);if(icon)setControlIcon(control,icon);
  control.setAttribute('aria-pressed',String(!!active));control.classList.toggle('is-active',!!active);
  toolbarTooltip(control,label,shortcut);
}
function toolbarGroupItems(group){return [...group.querySelectorAll('[data-toolbar-item]')].filter(el=>!el.disabled);}
function refreshToolbarRoving(){
  document.querySelectorAll('.toolbar-group[data-toolbar-group]').forEach(group=>{
    const enabled=toolbarGroupItems(group);if(!enabled.length)return;
    const current=enabled.find(el=>el===document.activeElement)||enabled.find(el=>el.tabIndex===0)||enabled[0];
    enabled.forEach(el=>{el.tabIndex=el===current?0:-1;});
    group.querySelectorAll('[data-toolbar-item]:disabled').forEach(el=>el.tabIndex=-1);
  });
}
function initToolbarRoving(){
  document.querySelectorAll('.toolbar-group[data-toolbar-group]').forEach(group=>{
    group.addEventListener('focusin',e=>{const item=e.target.closest?.('[data-toolbar-item]');if(!item||!group.contains(item)||item.disabled)return;toolbarGroupItems(group).forEach(el=>el.tabIndex=el===item?0:-1);});
    group.addEventListener('keydown',e=>{
      const item=e.target.closest?.('[data-toolbar-item]');if(!item||!group.contains(item))return;
      const items=toolbarGroupItems(group);if(items.length<2)return;const i=items.indexOf(item);let next=null;
      if(e.key==='ArrowRight')next=items[(i+1)%items.length];
      else if(e.key==='ArrowLeft')next=items[(i-1+items.length)%items.length];
      else if(e.key==='Home')next=items[0];else if(e.key==='End')next=items.at(-1);
      if(next){e.preventDefault();items.forEach(el=>el.tabIndex=el===next?0:-1);next.focus();}
    });
  });
  refreshToolbarRoving();
}
function selectedNode(){return S.selectedNodeId==null?null:S.nodes.find(n=>String(n.id)===String(S.selectedNodeId))||null;}
export function syncToolbarState(){
  const undoBtn=$('toolbar-undo'),redoBtn=$('toolbar-redo'),node=selectedNode();
  if(undoBtn){undoBtn.disabled=!canUndo();toolbarTooltip(undoBtn,t('toolbarUndo'),'Ctrl+Z');}
  if(redoBtn){redoBtn.disabled=!canRedo();toolbarTooltip(redoBtn,t('toolbarRedo'),'Ctrl+Y');}
  const child=$('toolbar-create-child'),sibling=$('toolbar-create-sibling'),after=$('toolbar-insert-after'),before=$('toolbar-insert-before');
  if(child){child.disabled=!node;toolbarTooltip(child,t('toolbarCreateChild'),'Tab');}
  if(sibling){sibling.disabled=!node;toolbarTooltip(sibling,t('toolbarCreateSibling'),'Enter');}
  if(after){after.disabled=!node;toolbarTooltip(after,t('toolbarInsertAfter'),'Ctrl+Shift+E');}
  if(before){before.disabled=!node||!S.connections.some(c=>String(c.to)===String(node.id)&&!c.isCustomLink);toolbarTooltip(before,t('toolbarInsertBefore'),'Ctrl+Q');}
  syncToolbarToggle($('toggle-desc'),{active:S.allDescExpanded,label:t(S.allDescExpanded?'toggleDescHide':'toggleDescShow'),icon:'edit'});
  syncToolbarToggle($('toggle-stats'),{active:S.showAllStats,label:t(S.showAllStats?'toggleStatsHide':'toggleStatsShow'),icon:'effect'});
  syncToolbarToggle($('toggle-spoilers'),{active:S.allSpoilersVisible,label:t(S.allSpoilersVisible?'toggleSpoilersHide':'toggleSpoilersShow'),icon:S.allSpoilersVisible?'eye-off':'eye'});
  let described=0,expanded=0;for(const c of S.connections){if(!String(c.description||'').trim())continue;described++;if(c.showDescription)expanded++;}
  S.allConnDescExpanded=described>0&&expanded===described;
  const connToggle=$('toggle-conn-desc');if(connToggle)connToggle.disabled=described===0;
  syncToolbarToggle(connToggle,{active:S.allConnDescExpanded,label:t(S.allConnDescExpanded?'toggleConnDescHide':'toggleConnDescShow'),icon:'add-connection'});
  syncToolbarToggle($('toggle-reqs'),{active:S.allReqsVisible,label:t(S.allReqsVisible?'toggleReqsHide':'toggleReqsShow'),icon:'requirement'});
  syncToolbarToggle($('toggle-achs'),{active:!S.achsHidden,label:t(S.achsHidden?'toggleAchsShow':'toggleAchsHide'),icon:'achievement'});
  const search=$('search-input'),searchBtn=$('search-toggle');if(search&&searchBtn){searchBtn.setAttribute('aria-expanded',String(!search.classList.contains('hidden')));toolbarTooltip(searchBtn,t('searchAction'),'Ctrl+F');}
  refreshToolbarRoving();
}
S.fx.syncToolbarState=syncToolbarState;

function syncDescriptionToggles(){syncToolbarState();}
S.fx.syncDescriptionToggles=syncDescriptionToggles;
syncDescriptionToggles();
$('toggle-desc').onclick=()=>{
  flushPendingSaves();const before=cloneState(),visualContext=captureGraphVisualContext();
  S.allDescExpanded=!S.allDescExpanded;
  S.nodes.forEach(n=>n.showDescription=S.allDescExpanded);
  syncDescriptionToggles();
  const changed=finishSettingChange(S.allDescExpanded?'Раскрыть описание для блоков':'Скрыть описание для блоков',before,false);
  if(changed)restoreGraphVisualContext(visualContext);};
$('toggle-conn-desc').onclick=()=>{
  // Описания связей — чисто презентационное состояние. Массовая команда
  // выполняет два линейных прохода без промежуточных массивов и одну
  // SVG-перерисовку: без cloneState, JSON-сравнения, autosave и autoLayout.
  let describedCount=0,expandedCount=0;
  for(const c of S.connections){
    if(!String(c.description||'').trim())continue;
    describedCount++;if(c.showDescription)expandedCount++;}
  if(!describedCount){syncDescriptionToggles();return;}
  const expand=expandedCount!==describedCount;
  for(const c of S.connections){if(String(c.description||'').trim())c.showDescription=expand;}
  S.allConnDescExpanded=expand;
  syncDescriptionToggles();
  S._connectionPresentationOnly=true;
  emitModelChange();syncToolbarState();};
$('toggle-spoilers').onclick=()=>{
  flushPendingSaves();const before=cloneState();
  S.allSpoilersVisible=!S.allSpoilersVisible;
  finishSettingChange(S.allSpoilersVisible?'Раскрыть спойлеры':'Скрыть спойлеры',before,false);};
$('toggle-stats').onclick=()=>{
  flushPendingSaves();const before=cloneState();
  S.showAllStats=!S.showAllStats;
  // Раскрытие — изменение представления, а не структуры дерева. Оставляем
  // блоки на месте и перестраиваем только маршруты/плашки связей.
  finishSettingChange(S.showAllStats?'Раскрыть эффекты':'Скрыть эффекты',before,true);};
$('toggle-reqs').onclick=()=>{
  flushPendingSaves();const before=cloneState();
  S.allReqsVisible=!S.allReqsVisible;
  finishSettingChange(S.allReqsVisible?'Раскрыть требования':'Скрыть требования',before,false);};
$('toggle-achs').onclick=()=>{
  flushPendingSaves();const before=cloneState();
  S.achsHidden=!S.achsHidden;
  finishSettingChange(S.achsHidden?'Скрыть достижения':'Раскрыть достижения',before,false);};
function finishSettingChange(label,before,presentationOnly=true){
  const changed=commitHistory(label,{before,presentationOnly});
  if(!changed)return false;
  if(presentationOnly)S._connectionPresentationOnly=true;
  emitModelChange();return true;}
$('toolbar-undo').onclick=()=>{undo();syncToolbarState();};
$('toolbar-redo').onclick=()=>{redo();syncToolbarState();};
$('toolbar-create-child').onclick=()=>{const n=selectedNode();if(n)createChildNode(n);syncToolbarState();};
$('toolbar-create-sibling').onclick=()=>{const n=selectedNode();if(n)createSiblingBelow(n);syncToolbarState();};
$('toolbar-insert-after').onclick=()=>{const n=selectedNode();if(n)insertNodeAfter(n);syncToolbarState();};
$('toolbar-insert-before').onclick=()=>{const n=selectedNode();if(n)insertNodeBefore(n);syncToolbarState();};
$('theme-toggle').onclick=()=>{
  flushPendingSaves();
  const before=cloneState();
  S.isDarkMode=!S.isDarkMode;S.paletteEditTheme=S.isDarkMode?'dark':'light';
  syncSettingsUI();
  finishSettingChange('Тема приложения',before,true);};
const resetStylesBtn=$('reset-styles');
if(resetStylesBtn)resetStylesBtn.onclick=()=>{
  flushPendingSaves();const before=cloneState();
  resetProjectStyles();syncSettingsUI();
  finishSettingChange(t('resetStylesHistory'),before,true);
};
syncToolbarLabelsMode(false);initToolbarGeometry();initSettingsHub();initToolbarRoving();syncToolbarState();
const HOTKEY_GROUPS=[
  {cat:'Общие',items:[
    {keys:['Ctrl','Z'],desc:'Отменить'},
    {keys:['Ctrl','Y'],desc:'Повторить'},
    {keys:['Delete'],desc:'Удалить выбранный блок/связь'},
    {keys:['Ctrl','F'],desc:'Поиск'},
    {keys:['Ctrl','S'],desc:'Сохранить JSON'},  ]},
  {cat:'Управление блоками',items:[
    {keys:['Tab'],desc:'Создать следующий блок(не в режиме редактирования)'},
    {keys:['Enter'],desc:'Создать блок ниже(не в режиме редактирования)'},
    {keys:['Ctrl','Shift','E'],desc:'Вклинить блок справа'},
    {keys:['Ctrl','Q'],desc:'Вклинить блок слева'},
    {keys:['←','→','↑','↓'],desc:'Перемещение по блокам'},
    {keys:['Alt','1'],desc:'Следующая связь'},
    {keys:['Alt','2'],desc:'Предыдущая связь'},
    {keys:['Alt','3'],desc:'Дублировать выбранную связь'},
    {keys:['Alt','3','←/→'],desc:'Добавить параллельную связь слева/справа от выбранного блока'},
    {keys:['Ctrl','C'],desc:'Копировать блок'},
    {keys:['Ctrl','X'],desc:'Вырезать блок'},
    {keys:['Ctrl','V'],desc:'Вставить блок(следующим от выбранного)'},
    {keys:['F2'],desc:'Редактировать блок'},
    {keys:['Ctrl','Enter'],desc:'Закончить редактирование'},
    {keys:['Tab'],desc:'Следующее поле для текста(в режиме редактирования)'},  ]},];
/* ===== Справка (П6 v3 п.8): окно с вкладками «Информация» и «Быстрые клавиши» ===== */
let _helpTab='info';
function buildHelpMenu(){
  const menu=$('help-menu');if(!menu)return;
  menu.innerHTML='';
  const tabs=document.createElement('div');tabs.className='help-tabs';
  const mkTab=(key,label)=>{
    const b=document.createElement('button');
    b.className='help-tab'+(_helpTab===key?' active':'');
    b.textContent=label;
    b.onclick=e=>{e.stopPropagation();_helpTab=key;buildHelpMenu();};
    return b;};
  tabs.appendChild(mkTab('info',t('helpTabInfo')));
  tabs.appendChild(mkTab('keys',t('helpTabKeys')));
  menu.appendChild(tabs);
  if(_helpTab==='info'){
    const info=document.createElement('div');info.className='help-info';
    t('helpInfoText').split('\n\n').forEach(par=>{
      const p=document.createElement('p');p.textContent=par;info.appendChild(p);});
    menu.appendChild(info);
    return;}
  HOTKEY_GROUPS.forEach(g=>{
    const cat=document.createElement('div');cat.className='help-cat';cat.textContent=g.cat;menu.appendChild(cat);
    g.items.forEach(it=>{
      const row=document.createElement('div');row.className='help-row';
      const d=document.createElement('span');d.textContent=it.desc;row.appendChild(d);
      const k=document.createElement('span');k.className='help-keys';
      it.keys.forEach(key=>{const kb=document.createElement('span');kb.className='help-kbd';kb.textContent=key;k.appendChild(kb);});
      row.appendChild(k);menu.appendChild(row);});});}
// Справка — всплывающая панель (ядро createPopup; открытие через classList)
createPopup({
  toggle:$('help-toggle'),
  panel:$('help-menu'),
  isOpen:()=>$('help-menu').classList.contains('open'),
  open:()=>$('help-menu').classList.add('open'),
  close:()=>$('help-menu').classList.remove('open'),
  onBeforeOpen:buildHelpMenu});
function updateOtherSettings(){
  // Изменение сохраняемой настройки — одна транзакция ДО emitModelChange.
  // Сначала фиксируем возможный предыдущий input-жест, затем точное «до».
  flushPendingSaves();
  const before=cloneState();
  let top=$('cb-hide-top').checked;
  let id=$('cb-hide-id').checked;
  let btns=$('cb-hide-btns').checked;
  // Одновременное скрытие id и кнопок эквивалентно скрытию всей шапки.
  if(!top&&id&&btns){top=true;id=false;btns=false;}
  S.uiHideTop=top;S.uiHideId=top?false:id;S.uiHideBtns=top?false:btns;
  const topEl=$('cb-hide-top'),idEl=$('cb-hide-id'),btnsEl=$('cb-hide-btns');
  topEl.checked=S.uiHideTop;idEl.checked=S.uiHideId;btnsEl.checked=S.uiHideBtns;
  idEl.disabled=S.uiHideTop;btnsEl.disabled=S.uiHideTop;
  $('row-hide-id').classList.toggle('disabled-row',S.uiHideTop);
  $('row-hide-btns').classList.toggle('disabled-row',S.uiHideTop);
  const geometryChanged=!!before.uiHideTop!==!!S.uiHideTop;
  finishSettingChange('Скрываемые элементы блока',before,!geometryChanged);}
$('cb-hide-top').onchange=updateOtherSettings;
$('cb-hide-id').onchange=updateOtherSettings;
$('cb-hide-btns').onchange=updateOtherSettings;
const centerDescriptionNode=$('cb-center-desc');
if(centerDescriptionNode)centerDescriptionNode.onchange=()=>{
  flushPendingSaves();const before=cloneState();
  S.centerNodeOnDescriptionExpand=!!centerDescriptionNode.checked;
  finishSettingChange(t('centerDescriptionNodeHistory'),before,true);};
const toolbarToolName=$('cb-toolbar-tool-name');
if(toolbarToolName)toolbarToolName.onchange=()=>{
  flushPendingSaves();const before=cloneState();S.toolbarToolNameVisible=!!toolbarToolName.checked;
  syncToolbarLabelsMode();finishSettingChange(t('toolbarToolNameHistory'),before,true);};
const toolbarLabels=$('cb-toolbar-labels');
if(toolbarLabels)toolbarLabels.onchange=()=>{
  flushPendingSaves();const before=cloneState();S.toolbarLabelsVisible=!!toolbarLabels.checked;
  syncToolbarLabelsMode();finishSettingChange(t('toolbarLabelsHistory'),before,true);};
const toolbarGroupCaptions=$('cb-toolbar-group-captions');
if(toolbarGroupCaptions)toolbarGroupCaptions.onchange=()=>{
  flushPendingSaves();const before=cloneState();S.toolbarGroupCaptionsVisible=!!toolbarGroupCaptions.checked;
  syncToolbarLabelsMode();finishSettingChange(t('toolbarGroupCaptionsHistory'),before,true);};
const editorPanelsModal=$('cb-editor-panels-modal');
if(editorPanelsModal)editorPanelsModal.onchange=()=>{
  flushPendingSaves();const before=cloneState();
  S.uiEditorPanelsModal=!!editorPanelsModal.checked;
  if(S.fx.syncEditorPanelMode)S.fx.syncEditorPanelMode();
  finishSettingChange(t('editorPanelsModalHistory'),before,true);};
/* ===== Задача 1.1 (to-do 2): синхронизация контролов настроек после undo/redo.
   restoreState вернул значения в S — здесь UI приводится к ним: CSS-переменные
   и тексты кнопок (applyPalette), чекбоксы «Другое», открытые панели. ===== */
function syncSettingsUI(){
  document.body.classList.toggle('dark-theme',S.isDarkMode);
  document.documentElement.dataset.theme=S.isDarkMode?'dark':'light';
  syncToolbarLabelsMode();
  const themeBtn=$('theme-toggle');if(themeBtn){setControlIcon(themeBtn,'theme');setIconTooltip(themeBtn,t(S.isDarkMode?'themeToLight':'themeToDark'));}
  applyPalette();
  const top=$('cb-hide-top'),id=$('cb-hide-id'),btns=$('cb-hide-btns');
  if(top&&id&&btns){
    top.checked=S.uiHideTop;id.checked=S.uiHideId;btns.checked=S.uiHideBtns;
    id.disabled=S.uiHideTop;btns.disabled=S.uiHideTop;
    $('row-hide-id').classList.toggle('disabled-row',S.uiHideTop);
    $('row-hide-btns').classList.toggle('disabled-row',S.uiHideTop);}
  const centerDesc=$('cb-center-desc');if(centerDesc)centerDesc.checked=S.centerNodeOnDescriptionExpand!==false;
  const modalEditor=$('cb-editor-panels-modal');
  if(modalEditor)modalEditor.checked=!!S.uiEditorPanelsModal;
  if(S.fx.syncEditorPanelMode)S.fx.syncEditorPanelMode();
  const other=$('other-panel');
  if(other&&other.style.display==='flex'){renderTermsEditor();renderBtnTextsEditor();}
  const pal=$('palette-panel');
  if(pal&&pal.style.display==='flex')openPalette({activate:false,resetContext:false});
  syncDescriptionToggles();
  if(S.fx.syncZoomControl)S.fx.syncZoomControl();
  if(S.fx.syncWalkthroughUI)S.fx.syncWalkthroughUI();
  syncToolbarState();
  if(S.fx.syncMinimapUI){
    const reset=!!S._minimapRestorePending;S._minimapRestorePending=false;
    S.fx.syncMinimapUI(reset);}}
S.fx.syncSettingsUI=syncSettingsUI;
/* ===== Редактор терминов проекта (этап 5.1): переопределения пишутся в
   S.projectTerms (сохраняются в файл), пустое поле = дефолт словаря ===== */
function renderTermsEditor(){
  const host=$('terms-list');if(!host)return;
  host.innerHTML='';
  Object.keys(DEFAULT_TERMS).forEach(key=>{
    const row=document.createElement('div');row.className='term-row';
    const lbl=document.createElement('label');lbl.textContent=TERM_LABELS[key]||key;
    const inp=document.createElement('input');inp.type='text';
    inp.placeholder=DEFAULT_TERMS[key];
    inp.value=S.projectTerms[key]||'';
    inp.oninput=()=>{
      const v=inp.value.trim(),old=S.projectTerms[key]||'';
      if(v===old)return;
      beginModelCommit('Термины проекта');
      if(v)S.projectTerms[key]=v;else delete S.projectTerms[key];
      applyStaticTexts();applyPalette();
      scheduleModelCommit('Термины проекта');};
    row.appendChild(lbl);row.appendChild(inp);host.appendChild(row);});}
/* ===== Тексты кнопок верхней панели (проблемы 9/9.1): перенесены из палитры.
   Пишем в обе темы paletteData, чтобы текст не зависел от текущей темы;
   хранятся в файле проекта (serializeProject → paletteData) ===== */
function renderBtnTextsEditor(){
  const host=$('btn-texts-list');if(!host)return;
  host.innerHTML='';
  const pDark=getPaletteForTheme('dark'),pLight=getPaletteForTheme('light');
  TEXT_ITEMS.forEach(it=>{
    const def=getTextItemDefault(it);
    const row=document.createElement('div');row.className='term-row';
    const lbl=document.createElement('label');lbl.textContent=def;
    const inp=document.createElement('input');inp.type='text';
    inp.placeholder=def;
    inp.value=pDark[it.key]||pLight[it.key]||'';
    inp.oninput=()=>{
      const v=inp.value;
      if((pDark[it.key]||'')===v&&(pLight[it.key]||'')===v)return;
      beginModelCommit('Текст кнопок',{presentationOnly:true});
      pDark[it.key]=v;pLight[it.key]=v;
      applyPalette();
      scheduleModelCommit('Текст кнопок',{presentationOnly:true});};
    row.appendChild(lbl);row.appendChild(inp);host.appendChild(row);});}
/* ===== Задача 2.5: независимые сворачиваемые группы панели «Другое».
   Состояние раскрытия живёт только в DOM текущего сеанса: не сериализуется,
   не попадает в undo/redo и не вызывает emitModelChange(). ===== */
function setOtherGroupExpanded(toggle,expanded){
  const content=$(toggle.getAttribute('aria-controls'));if(!content)return;
  toggle.setAttribute('aria-expanded',String(expanded));
  content.hidden=!expanded;
  toggle.closest('.other-group')?.classList.toggle('expanded',expanded);}
function initOtherGroups(){
  document.querySelectorAll('#other-panel .other-group-toggle').forEach(toggle=>{
    setOtherGroupExpanded(toggle,false);
    toggle.onclick=()=>setOtherGroupExpanded(toggle,toggle.getAttribute('aria-expanded')!=='true');
    toggle.onkeydown=e=>{
      if(e.key!=='Enter'&&e.key!==' ')return;
      e.preventDefault();toggle.click();};});}
initOtherGroups();
$('open-other').onclick=()=>{renderTermsEditor();renderBtnTextsEditor();void setUtilityPanelOpen('other-panel',true);};
$('other-close').onclick=()=>void setUtilityPanelOpen('other-panel',false);
