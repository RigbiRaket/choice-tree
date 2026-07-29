// src/ui/toolbar.js — верхняя панель: переключатели, тема, справка, «прочее» (этап 1.3)
import {S} from '../state.js';
import {createPopup} from '../core/ui.js';
import {DEFAULT_TERMS,TERM_LABELS,applyStaticTexts,t} from '../i18n/ru.js';
import {emitModelChange} from '../model/events.js';
import {$} from './dom.js';
import {applyPalette,openPalette,TEXT_ITEMS,getPaletteForTheme} from './palette.js';
import {commitHistory,scheduleModelCommit} from './history.js';

$('toggle-desc').onclick=()=>{
  S.allDescExpanded=!S.allDescExpanded;
  S.nodes.forEach(n=>n.showDescription=S.allDescExpanded);
  $('toggle-desc').textContent=S.allDescExpanded?t('toggleDescHide'):t('toggleDescShow');
  emitModelChange();
  commitHistory(S.allDescExpanded?'Раскрыть описания':'Скрыть описания');};
$('toggle-spoilers').onclick=()=>{
  S.allSpoilersVisible=!S.allSpoilersVisible;
  $('toggle-spoilers').textContent=S.allSpoilersVisible?t('toggleSpoilersHide'):t('toggleSpoilersShow');
  emitModelChange();
  commitHistory(S.allSpoilersVisible?'Раскрыть спойлеры':'Скрыть спойлеры');};
$('toggle-stats').onclick=()=>{
  S.showAllStats=!S.showAllStats;
  $('toggle-stats').textContent=S.showAllStats?t('toggleStatsHide'):t('toggleStatsShow');
  emitModelChange();
  commitHistory(S.showAllStats?'Раскрыть эффекты':'Скрыть эффекты');};
$('toggle-reqs').onclick=()=>{
  S.allReqsVisible=!S.allReqsVisible;
  $('toggle-reqs').textContent=S.allReqsVisible?t('toggleReqsHide'):t('toggleReqsShow');
  emitModelChange();
  commitHistory(S.allReqsVisible?'Раскрыть требования':'Скрыть требования');};
$('toggle-achs').onclick=()=>{
  S.achsHidden=!S.achsHidden;
  $('toggle-achs').textContent=S.achsHidden?t('toggleAchsShow'):t('toggleAchsHide');
  emitModelChange();
  commitHistory(S.achsHidden?'Скрыть достижения':'Раскрыть достижения');};
$('theme-toggle').onclick=()=>{S.isDarkMode=!S.isDarkMode;document.body.classList.toggle('dark-theme',S.isDarkMode);$('theme-toggle').textContent=S.isDarkMode?'☀️':'🌙';S.paletteEditTheme=S.isDarkMode?'dark':'light';applyPalette();S.fx.render();if($('palette-panel').style.display==='block')openPalette();};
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
    {keys:['Ctrl','Tab'],desc:'Вклинить блок справа'},
    {keys:['Ctrl','Shift','Tab'],desc:'Вклинить блок слева'},
    {keys:['←','→','↑','↓'],desc:'Перемещение по блокам'},
    {keys:['Alt','1'],desc:'Следующая связь'},
    {keys:['Alt','2'],desc:'Предыдущая связь'},
    {keys:['Alt','3'],desc:'Создать новую связь'},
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
  const top=$('cb-hide-top').checked;
  const id=$('cb-hide-id').checked;
  const btns=$('cb-hide-btns').checked;
  if(top){
    $('cb-hide-id').disabled=true;$('cb-hide-btns').disabled=true;
    $('row-hide-id').classList.add('disabled-row');$('row-hide-btns').classList.add('disabled-row');
    S.uiHideTop=true;S.uiHideId=false;S.uiHideBtns=false;}else {
    $('cb-hide-id').disabled=false;$('cb-hide-btns').disabled=false;
    $('row-hide-id').classList.remove('disabled-row');$('row-hide-btns').classList.remove('disabled-row');
    S.uiHideTop=false;S.uiHideId=id;S.uiHideBtns=btns;
    if(id&&btns){$('cb-hide-top').checked=true;updateOtherSettings();return;}}
  S.fx.render();}
$('cb-hide-top').onchange=updateOtherSettings;
$('cb-hide-id').onchange=updateOtherSettings;
$('cb-hide-btns').onchange=updateOtherSettings;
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
      const v=inp.value.trim();
      if(v)S.projectTerms[key]=v;else delete S.projectTerms[key];
      applyStaticTexts();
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
    const def=t(it.dict);
    const row=document.createElement('div');row.className='term-row';
    const lbl=document.createElement('label');lbl.textContent=def;
    const inp=document.createElement('input');inp.type='text';
    inp.placeholder=def;
    inp.value=pDark[it.key]||pLight[it.key]||'';
    inp.oninput=()=>{
      const v=inp.value;
      pDark[it.key]=v;pLight[it.key]=v;
      applyPalette();
      scheduleModelCommit('Текст кнопок');};
    row.appendChild(lbl);row.appendChild(inp);host.appendChild(row);});}
$('open-other').onclick=()=>{renderTermsEditor();renderBtnTextsEditor();$('other-panel').style.display='block';};
$('other-close').onclick=()=>$('other-panel').style.display='none';
