// Цветовая палитра (пользовательская фича): данные тем, редактор в #palette-panel,
// пер-главные переопределения. Рендер вызывается через S.fx.render (поздняя ссылка).
import { S, getChapterList } from '../state.js';
import { t } from '../i18n/ru.js';
import { $ } from './dom.js';
import { createColorSwatch } from '../core/colorpicker.js';
import {createIcon,setControlLabel,setIconTooltip} from './icons.js';
import {setUtilityPanelOpen} from './panellayout.js';

// Порядок оттенков глав — гамма Rigbi_Raket (Проблемы5): синий → красный → лаймовый → фиолетовый…
export const CHAPTER_HUES=[225,352,100,265,205,25,145,315,60,185,240,90];
export const DEFAULT_PALETTE_DARK={
  toolbarBg:'#141A33',btnExport:'#47bd17',btnHidden:'#d92b3a',btnSettings:'#4a527e',
  btnSearch:'#2f66d8',btnTheme:'#4a527e',
  canvasBg:'#0B1024',
  nodeBg:'#1e2440',nodeStroke:'#3d4570',
  nodeImportantBg:'#5c4610',nodeImportantStroke:'#f59e0b',
  nodeAchBg:'#2d2a1a',nodeAchStroke:'#92400e',
  btnSpoilerBg:'#1e3a5f',btnImportantBg:'#5c4610',btnImportantActiveBg:'#f59e0b',btnLinkBg:'#1e1b4b',
  btnAddBg:'#16360d',btnDescBg:'#16360d',btnDeleteBg:'#451a1a',
  txtBtnExport:'',txtBtnHidden:'',txtBtnSettings:'',
  txtMenuExportJson:'',txtMenuExportAs:'',txtMenuTemplates:'',
  txtMenuShareUrl:'',txtMenuImportJson:'',txtPresetSave:'',
  txtMenuDesc:'',txtMenuSpoilers:'',txtMenuStats:'',txtMenuReqs:'',txtMenuAchs:'',
  txtMenuCriteria:'',txtMenuPalette:'',txtMenuOther:'',txtMenuDiagnostics:'',txtMenuResetData:'',
  txtNodeId:'#9aa3c7',txtNodeTitle:'#f2f0e9',txtNodeDesc:'#9aa3c7',txtNodeAch:'#fcd34d',};
export const DEFAULT_PALETTE_LIGHT={
  toolbarBg:'#FCFAF6',btnExport:'#47bd17',btnHidden:'#d92b3a',btnSettings:'#4a527e',
  btnSearch:'#2f66d8',btnTheme:'#4a527e',
  canvasBg:'#F3F0E9',
  nodeBg:'#ffffff',nodeStroke:'#c9cfe6',
  nodeImportantBg:'#fffde7',nodeImportantStroke:'#f59e0b',
  nodeAchBg:'#fef3c7',nodeAchStroke:'#f59e0b',
  btnSpoilerBg:'#f0f4ff',btnImportantBg:'#fffde7',btnImportantActiveBg:'#f59e0b',btnLinkBg:'#e0e7ff',
  btnAddBg:'#e4f9d8',btnDescBg:'#e4f9d8',btnDeleteBg:'#fef2f2',
  txtBtnExport:'',txtBtnHidden:'',txtBtnSettings:'',
  txtMenuExportJson:'',txtMenuExportAs:'',txtMenuTemplates:'',
  txtMenuShareUrl:'',txtMenuImportJson:'',txtPresetSave:'',
  txtMenuDesc:'',txtMenuSpoilers:'',txtMenuStats:'',txtMenuReqs:'',txtMenuAchs:'',
  txtMenuCriteria:'',txtMenuPalette:'',txtMenuOther:'',txtMenuDiagnostics:'',txtMenuResetData:'',
  txtNodeId:'#6b74a0',txtNodeTitle:'#151a31',txtNodeDesc:'#3d4570',txtNodeAch:'#92400e',};

// paletteData в S объявлен null: DEFAULT_PALETTE_* определены здесь, а не в state.js
S.paletteData={dark:{...DEFAULT_PALETTE_DARK},light:{...DEFAULT_PALETTE_LIGHT}};

export function getPaletteForTheme(t){return S.paletteData[t]||(S.paletteData[t]={});}
const beginPaletteCommit=label=>{if(S.fx.beginModelCommit)S.fx.beginModelCommit(label,{presentationOnly:true});};
const schedulePaletteCommit=label=>{if(S.fx.scheduleModelCommit)S.fx.scheduleModelCommit(label,{presentationOnly:true});};
const sameObject=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function getChapterNodePalette(chapterName){
  const t=S.isDarkMode?'dark':'light';
  return (S.chapterNodePalettes[t]||(S.chapterNodePalettes[t]={}))[chapterName]||{};}
export function setChapterNodePaletteForTheme(t,chapterName,obj){
  if(!S.chapterNodePalettes[t])S.chapterNodePalettes[t]={};
  S.chapterNodePalettes[t][chapterName]=obj;}
export function setChapterNodePalette(chapterName,obj){
  setChapterNodePaletteForTheme(S.isDarkMode?'dark':'light',chapterName,obj);}
export function getChapterNodePaletteForTheme(t,chapterName){
  return (S.chapterNodePalettes[t]||{})[chapterName]||{};}

export function getChapterHueForTheme(t,chName){return (S.chapterHueOverrides[t]||{})[chName];}
export function getChapterHue(chName){return getChapterHueForTheme(S.isDarkMode?'dark':'light',chName);}
export function setChapterHueForTheme(t,chName,hue){
  if(!S.chapterHueOverrides[t])S.chapterHueOverrides[t]={};
  S.chapterHueOverrides[t][chName]=hue;}
export function setChapterHue(chName,hue){setChapterHueForTheme(S.isDarkMode?'dark':'light',chName,hue);}
export function deleteChapterHueForTheme(t,chName){
  if(S.chapterHueOverrides[t])delete S.chapterHueOverrides[t][chName];}
export function deleteChapterHue(chName){deleteChapterHueForTheme(S.isDarkMode?'dark':'light',chName);}
export const NODE_BTN_KEYS=[
  {key:'nodeBg',label:'Фон блока'},
  {key:'nodeStroke',label:'Рамка блока'},
  {key:'nodeImportantBg',label:'Фон важного блока'},
  {key:'nodeImportantStroke',label:'Рамка важного блока'},
  {key:'nodeAchBg',label:'Фон под текстом достижения'},
  {key:'nodeAchStroke',label:'Рамка достижения'},
  {key:'btnSpoilerBg',label:'Кнопка Спойлер'},
  {key:'btnImportantBg',label:'Кнопка Важное'},
  {key:'btnImportantActiveBg',label:'Активная кнопка «Важное»'},
  {key:'btnLinkBg',label:'Кнопка Связать'},
  {key:'btnAddBg',label:'Кнопка Добавить'},
  {key:'btnDescBg',label:'Кнопка Описание'},
  {key:'btnDeleteBg',label:'Кнопка Удалить'},];
export const NODE_TEXT_KEYS=[
  {key:'txtNodeId',label:'Цвет ID'},
  {key:'txtNodeTitle',label:'Цвет заголовка'},
  {key:'txtNodeDesc',label:'Цвет описания'},
  {key:'txtNodeAch',label:'Цвет достижения'},];
export function mkColorRow(key,label,p,onChange,hint,defPalette){
  const row=document.createElement('div');row.className='color-row';
  const lbl=document.createElement('label');lbl.textContent=label;
  if(hint&&hint!==''){const h=document.createElement('small');h.className='pl-hint';h.textContent=hint;lbl.appendChild(h);}
  const ownVal=p[key];
  const defVal=defPalette?defPalette[key]:null;
  const isHex=v=>v&&typeof v==='string'&&v.startsWith('#')&&(v.length===4||v.length===7);
  const pickerHex=isHex(ownVal)?ownVal:isHex(defVal)?defVal:'#888888';
  const txtInp=document.createElement('input');txtInp.type='text';txtInp.placeholder='#HEX';
  txtInp.className='pl-hex-inp';
  txtInp.value=(ownVal!==undefined&&ownVal!=='')?ownVal:(defVal||pickerHex);
  // Задача 1.1: первый event жеста сохраняет точное «до», последующие
  // события того же drag/input объединяются debounce-историей.
  const historyLabel='Палитра: '+label;
  const begin=()=>beginPaletteCommit(historyLabel),commit=()=>schedulePaletteCommit(historyLabel);
  // Кастомный пикер вместо системного диалога Windows (проблема 7)
  const swatch=createColorSwatch({value:pickerHex,onChange:hex=>{if(p[key]===hex)return;begin();txtInp.value=hex;p[key]=hex;onChange();commit();}});
  const resetBtn=document.createElement('button');
  resetBtn.appendChild(createIcon('restore'));setIconTooltip(resetBtn,'Сбросить к значению по умолчанию');
  resetBtn.className='pl-reset icon-only';
  txtInp.oninput=()=>{
    const v=txtInp.value.trim();
    if(v===''){if(p[key]===undefined)return;begin();delete p[key];swatch.setValue(isHex(defVal)?defVal:'#888888');onChange();commit();return;}
    if(v.startsWith('rgb')){const m=v.match(/\d+/g);if(m&&m.length>=3){const hx='#'+m.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');if(p[key]===hx)return;begin();swatch.setValue(hx);p[key]=hx;onChange();commit();}}
    else if(v.startsWith('#')&&(v.length===7||v.length===4)){if(p[key]===v)return;begin();swatch.setValue(v);p[key]=v;onChange();commit();}};
  resetBtn.onclick=()=>{
    const had=p[key]!==undefined;
    if(had)begin();
    delete p[key];
    const dv=defVal||'';
    swatch.setValue(isHex(dv)?dv:'#888888');
    txtInp.value=dv;
    onChange();
    if(had)commit();};
  row.appendChild(lbl);row.appendChild(swatch.el);row.appendChild(txtInp);row.appendChild(resetBtn);
  return row;}




let paletteSectionSeq=0;
function setPaletteSectionExpanded(toggle,content,expanded){
  toggle.setAttribute('aria-expanded',String(expanded));
  content.hidden=!expanded;}
export function mkPaletteSection(title,buildFn){
  const wrap=document.createElement('section');wrap.className='palette-group other-group';
  const head=document.createElement('button');head.type='button';head.className='palette-group-toggle other-group-toggle';
  const contentId=`palette-group-content-${++paletteSectionSeq}`;
  head.setAttribute('aria-expanded','false');head.setAttribute('aria-controls',contentId);
  const label=document.createElement('span');label.textContent=title;
  const arrow=document.createElement('span');arrow.className='other-group-chevron';arrow.setAttribute('aria-hidden','true');arrow.appendChild(createIcon('collapse'));
  head.appendChild(label);head.appendChild(arrow);
  const body=document.createElement('div');body.id=contentId;body.className='palette-group-content other-group-content';body.hidden=true;
  head.onclick=()=>setPaletteSectionExpanded(head,body,head.getAttribute('aria-expanded')!=='true');
  head.onkeydown=e=>{if(e.key!=='Enter'&&e.key!==' ')return;e.preventDefault();head.click();};
  wrap.appendChild(head);wrap.appendChild(body);
  buildFn(body);
  return wrap;}
export function mkChapterDropdown(current,onChange,{placeholder=t('paletteChapterPlaceholder'),exclude=null}={}){
  const chapters=getChapterList().filter(ch=>!exclude||ch!==exclude);
  const wrap=document.createElement('div');wrap.className='palette-chapter-dd-wrap';
  const input=document.createElement('input');
  input.type='text';input.placeholder=placeholder;input.value=current||'';input.setAttribute('autocomplete','off');
  const drop=document.createElement('div');drop.className='pl-dd-drop';
  const filterList=(q)=>{drop.innerHTML='';const fl=chapters.filter(c=>!q||c.toLowerCase().includes(q.toLowerCase()));if(!fl.length){drop.style.display='none';return;}fl.forEach(ch=>{const it=document.createElement('div');it.className='pl-dd-item';it.textContent=ch;it.onmousedown=e=>{e.preventDefault();input.value=ch;drop.style.display='none';onChange(ch);};drop.appendChild(it);});drop.style.display='block';};
  input.onfocus=()=>filterList(input.value);input.oninput=()=>filterList(input.value);input.onblur=()=>setTimeout(()=>{drop.style.display='none';},120);
  wrap.appendChild(input);wrap.appendChild(drop);return{wrap,input};}
export const _hslToHex=h=>{const s=0.6,l=0.4;const a=s*Math.min(l,1-l);const f=n=>{const k=(n+h/30)%12;const c=l-a*Math.max(Math.min(k-3,9-k,1),-1);return Math.round(255*c).toString(16).padStart(2,'0');};return '#'+f(0)+f(8)+f(4);};
export const _hexToHue=hex=>{const r=parseInt(hex.slice(1,3),16)/255,g=parseInt(hex.slice(3,5),16)/255,b=parseInt(hex.slice(5,7),16)/255;const max=Math.max(r,g,b),min=Math.min(r,g,b);let h=0;if(max!==min){if(max===r)h=((g-b)/(max-min))%6;else if(max===g)h=(b-r)/(max-min)+2;else h=(r-g)/(max-min)+4;h=Math.round(h*60);if(h<0)h+=360;}return h;};
export function buildChapterHueRow(body,chName){
  const allCh=getChapterList();
  // Защита от несуществующей главы (проблема 8): indexOf=-1 давал undefined → #NaNNaNNaN
  const chIdx=allCh.indexOf(chName);
  const defHue=CHAPTER_HUES[(chIdx>=0?chIdx:0)%CHAPTER_HUES.length];
  const editTheme=S.paletteEditTheme;
  const stored=getChapterHueForTheme(editTheme,chName);
  const curHue=stored!=null?stored:defHue;
  const curHex=_hslToHex(curHue);
  const row=document.createElement('div');row.className='color-row';
  const lbl=document.createElement('label');lbl.textContent='Цвет главы:';
  lbl.className='pl-hue-lbl';
  const txtInp=document.createElement('input');txtInp.type='text';txtInp.placeholder='#HEX';
  txtInp.className='pl-hex-inp';
  txtInp.value=curHex;
  const historyLabel='Палитра: цвет главы';
  const begin=()=>beginPaletteCommit(historyLabel),commit=()=>schedulePaletteCommit(historyLabel);
  const swatch=createColorSwatch({value:curHex,onChange:hex=>{const h=_hexToHue(hex);if(getChapterHueForTheme(editTheme,chName)===h)return;begin();txtInp.value=hex;setChapterHueForTheme(editTheme,chName,h);applyPalette();S.fx.render();commit();}});
  const resetBtn=document.createElement('button');resetBtn.appendChild(createIcon('restore'));setIconTooltip(resetBtn,'Сбросить');
  resetBtn.className='pl-reset icon-only';
  txtInp.oninput=()=>{
    const v=txtInp.value.trim();
    if(v.startsWith('#')&&(v.length===7||v.length===4)){const h=_hexToHue(v);if(getChapterHueForTheme(editTheme,chName)===h)return;begin();swatch.setValue(v);setChapterHueForTheme(editTheme,chName,h);applyPalette();S.fx.render();commit();}};
  resetBtn.onclick=()=>{const had=getChapterHueForTheme(editTheme,chName)!=null;if(had)begin();deleteChapterHueForTheme(editTheme,chName);const hex=_hslToHex(defHue);swatch.setValue(hex);txtInp.value=hex;applyPalette();S.fx.render();if(had)commit();};
  row.appendChild(lbl);row.appendChild(swatch.el);row.appendChild(txtInp);row.appendChild(resetBtn);
  body.appendChild(row);}
export function buildChaptersAndNodesSection(body){
  body.innerHTML='';
  const allCh=getChapterList();
  if(S.paletteChapterSel&&!allCh.includes(S.paletteChapterSel))S.paletteChapterSel=null;
  S.paletteNodeChapterSel=S.paletteChapterSel||null;
  if(S.paletteNodeInheritSel&&(!allCh.includes(S.paletteNodeInheritSel)||S.paletteNodeInheritSel===S.paletteChapterSel))S.paletteNodeInheritSel=null;
  if(!S.paletteChapterSel)S.paletteNodeInheritActive=false;

  const contextTitle=document.createElement('div');contextTitle.className='pl-sub-title palette-context-title';contextTitle.textContent=t('paletteChapterFlow');body.appendChild(contextTitle);
  const chSelRow=document.createElement('div');chSelRow.className='pl-sel-row palette-context-row';
  const chSelLbl=document.createElement('label');chSelLbl.className='pl-sel-lbl';chSelLbl.textContent=t('paletteChapterLabel');
  const{wrap:ddWrap,input:ddInput}=mkChapterDropdown(S.paletteChapterSel||'',ch=>{S.paletteChapterSel=ch;S.paletteNodeChapterSel=ch;S.paletteNodeInheritActive=false;S.paletteNodeInheritSel=null;buildChaptersAndNodesSection(body);},{placeholder:t('paletteChapterPlaceholder')});
  ddInput.value=S.paletteChapterSel||'';chSelRow.appendChild(chSelLbl);chSelRow.appendChild(ddWrap);body.appendChild(chSelRow);
  if(!S.paletteChapterSel){const empty=document.createElement('div');empty.className='palette-context-empty';empty.textContent=t('paletteChapterEmpty');body.appendChild(empty);return;}

  const chapter=S.paletteChapterSel;
  buildChapterHueRow(body,chapter);
  const div1=document.createElement('div');div1.className='pl-divider';body.appendChild(div1);
  const blocksTitle=document.createElement('div');blocksTitle.className='pl-sub-title mt0';blocksTitle.textContent=t('paletteBlocksTitle');body.appendChild(blocksTitle);
  const inhRow=document.createElement('div');inhRow.className='pl-inh-row';
  const inhCheck=document.createElement('input');inhCheck.type='checkbox';inhCheck.className='pl-inh-check';inhCheck.checked=!!S.paletteNodeInheritActive;
  const inhLbl=document.createElement('label');inhLbl.className='pl-inh-lbl';inhLbl.textContent=t('paletteInheritFrom');inhLbl.onclick=()=>inhCheck.click();
  const{wrap:inhDdWrap,input:inhDdInput}=mkChapterDropdown(S.paletteNodeInheritSel||'',ch=>{S.paletteNodeInheritSel=ch;if(S.paletteNodeInheritActive&&ch){const src=getChapterNodePaletteForTheme(S.paletteEditTheme,ch),next={...src};const cur=getChapterNodePaletteForTheme(S.paletteEditTheme,chapter);if(!sameObject(cur,next)){beginPaletteCommit('Палитра: наследование блоков');setChapterNodePaletteForTheme(S.paletteEditTheme,chapter,next);applyPalette();S.fx.render();schedulePaletteCommit('Палитра: наследование блоков');}buildChaptersAndNodesSection(body);}},{placeholder:t('paletteInheritPlaceholder'),exclude:chapter});
  inhDdInput.value=S.paletteNodeInheritSel||'';inhDdInput.disabled=!S.paletteNodeInheritActive;inhDdInput.style.opacity=S.paletteNodeInheritActive?'1':'0.45';
  inhCheck.onchange=()=>{S.paletteNodeInheritActive=inhCheck.checked;if(S.paletteNodeInheritActive&&S.paletteNodeInheritSel){const src=getChapterNodePaletteForTheme(S.paletteEditTheme,S.paletteNodeInheritSel),next={...src};const cur=getChapterNodePaletteForTheme(S.paletteEditTheme,chapter);if(!sameObject(cur,next)){beginPaletteCommit('Палитра: наследование блоков');setChapterNodePaletteForTheme(S.paletteEditTheme,chapter,next);applyPalette();S.fx.render();schedulePaletteCommit('Палитра: наследование блоков');}}buildChaptersAndNodesSection(body);};
  inhRow.appendChild(inhCheck);inhRow.appendChild(inhLbl);inhRow.appendChild(inhDdWrap);body.appendChild(inhRow);

  const theme=S.paletteEditTheme;if(!S.chapterNodePalettes[theme])S.chapterNodePalettes[theme]={};if(!S.chapterNodePalettes[theme][chapter])S.chapterNodePalettes[theme][chapter]={};
  const cp=S.chapterNodePalettes[theme][chapter],themeDefP=theme==='dark'?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT;
  NODE_BTN_KEYS.forEach(item=>body.appendChild(mkColorRow(item.key,item.label,cp,()=>{S.paletteNodeInheritActive=false;applyPalette();S.fx.render();},item.hint||null,themeDefP)));
  const txtDiv=document.createElement('div');txtDiv.className='pl-divider-sm';body.appendChild(txtDiv);
  const txtSubTitle=document.createElement('div');txtSubTitle.className='pl-sub-title mt0';txtSubTitle.textContent='Текст на блоках';body.appendChild(txtSubTitle);
  NODE_TEXT_KEYS.forEach(item=>body.appendChild(mkColorRow(item.key,item.label,cp,()=>{S.paletteNodeInheritActive=false;applyPalette();S.fx.render();},item.hint||null,themeDefP)));
  const rBtn=document.createElement('button');rBtn.textContent='Сбросить настройки блоков для этой главы';rBtn.className='pl-reset-blocks';rBtn.onclick=()=>{const had=Object.keys(getChapterNodePaletteForTheme(S.paletteEditTheme,chapter)||{}).length>0;if(had)beginPaletteCommit('Палитра: сброс блоков главы');setChapterNodePaletteForTheme(S.paletteEditTheme,chapter,{});S.paletteNodeInheritActive=false;S.paletteNodeInheritSel=null;applyPalette();S.fx.render();buildChaptersAndNodesSection(body);if(had)schedulePaletteCommit('Палитра: сброс блоков главы');};body.appendChild(rBtn);
}
export function mkTextRow(key,label,p,onChange,defaultText){
  const row=document.createElement('div');row.className='color-row';
  const lbl=document.createElement('label');lbl.textContent=label;lbl.className='pl-txt-lbl';
  const txtInp=document.createElement('input');txtInp.type='text';
  txtInp.className='pl-txt-inp';
  txtInp.value=(p[key]!==undefined&&p[key]!=='')?p[key]:defaultText;
  txtInp.placeholder=defaultText;
  const resetBtn=document.createElement('button');resetBtn.appendChild(createIcon('restore'));setIconTooltip(resetBtn,'Сбросить');
  resetBtn.className='pl-reset icon-only';
  txtInp.oninput=()=>{p[key]=txtInp.value;onChange();};
  resetBtn.onclick=()=>{p[key]='';txtInp.value=defaultText;onChange();};
  row.appendChild(lbl);row.appendChild(txtInp);row.appendChild(resetBtn);
  return row;}
// Проблемы 9/9.1: полный реестр переопределяемых текстов кнопок верхней панели.
// id — элемент toolbar/menu; dict — ключ словаря-дефолта. Phase 4 не зависит от порядка dropdown.
// Редактируется в панели «Другое» (toolbar.js), хранится в paletteData (обе темы) →
// попадает в файл проекта через serializeProject.
export const TEXT_ITEMS=[
  {key:'txtBtnExport',        id:'project-menu-toggle',      dict:'btnExportMenu'},
  {key:'txtMenuExportJson',   id:'export-json',       dict:'menuSaveJson'},
  {key:'txtMenuExportAs',     id:'export-as-btn',     dict:'menuExportAs'},
  // Пункты окна «Экспортировать как» — реальные кнопки скрыты в #hidden-actions,
  // окно берёт подписи из их textContent, поэтому переопределения работают и там
  {key:'txtMenuExportPng',    id:'export-png',        dict:'menuExportPng'},
  {key:'txtMenuExportJpeg',   id:'export-jpeg',       dict:'menuExportJpeg'},
  {key:'txtMenuExportMermaid',id:'export-mermaid',    dict:'menuExportMermaid'},
  {key:'txtMenuExportGraphML',id:'export-graphml',    dict:'menuExportGraphML'},
  {key:'txtMenuExportTwine',  id:'export-twine',      dict:'menuExportTwine'},
  {key:'txtMenuExportXlsx',   id:'export-xlsx',       dict:'menuExportXlsx'},
  {key:'txtMenuShareUrl',     id:'share-url',         dict:'menuShareUrl'},
  {key:'txtMenuImportJson',   id:'import-json',       dict:'menuOpenJson'},
  {key:'txtMenuTemplates',    id:'templates-btn',     dict:'menuTemplates'},
  // Пункты вкладки «Базовые» окна «Шаблоны»
  {key:'txtPresetEmpty',      id:'preset-empty',      dict:'presetEmpty'},
  {key:'txtPresetLinear',     id:'preset-linear',     dict:'presetLinear'},
  {key:'txtPresetBranching',  id:'preset-branching',  dict:'presetBranching'},
  {key:'txtPresetRequirements',id:'preset-requirements',dict:'presetRequirements'},
  {key:'txtPresetSave',       id:'preset-save',       dict:'presetSaveAs'},
  {key:'txtMenuDesc',         id:'toggle-desc',       dict:'toggleDescShow'},
  {key:'txtMenuConnDesc',     id:'toggle-conn-desc',  dict:'toggleConnDescShow'},
  {key:'txtMenuSpoilers',     id:'toggle-spoilers',   dict:'toggleSpoilersShow'},
  {key:'txtMenuStats',        id:'toggle-stats',      dict:'toggleStatsShow'},
  {key:'txtMenuReqs',         id:'toggle-reqs',       dict:'toggleReqsHide'},
  {key:'txtMenuAchs',         id:'toggle-achs',       dict:'toggleAchsHide'},
  {key:'txtMenuCriteria',     id:'open-settings',     dict:'menuCriteria'},
  {key:'txtMenuPalette',      id:'open-palette',      dict:'menuPalette'},
  {key:'txtMenuOther',        id:'open-other',        dict:'menuOther'},
  {key:'txtMenuDiagnostics',  id:'open-diagnostics',  dict:'menuDiagnostics'},
  {key:'txtMenuResetData',    id:'reset-data',        dict:'resetData'},];
export function getTextItemDefault(it){
  const dynamic={
    txtMenuDesc:S.allDescExpanded?'toggleDescHide':'toggleDescShow',
    txtMenuConnDesc:S.allConnDescExpanded?'toggleConnDescHide':'toggleConnDescShow',
    txtMenuSpoilers:S.allSpoilersVisible?'toggleSpoilersHide':'toggleSpoilersShow',
    txtMenuStats:S.showAllStats?'toggleStatsHide':'toggleStatsShow',
    txtMenuReqs:S.allReqsVisible?'toggleReqsHide':'toggleReqsShow',
    txtMenuAchs:S.achsHidden?'toggleAchsShow':'toggleAchsHide'};
  return t(dynamic[it.key]||it.dict);}
function selectPaletteEditTheme(theme){
  if(S.paletteEditTheme===theme)return;
  beginPaletteCommit('Палитра: тема редактора');
  S.paletteEditTheme=theme;openPalette({resetContext:false});
  schedulePaletteCommit('Палитра: тема редактора');}
export function openPalette({activate=true,resetContext=true}={}){
  const panel=$('palette-panel'),groups=$('palette-groups');
  if(resetContext){S.paletteChapterSel=null;S.paletteNodeChapterSel=null;S.paletteNodeInheritSel=null;S.paletteNodeInheritActive=false;}
  groups.innerHTML='';paletteSectionSeq=0;
  ['dark','light'].forEach(t=>{
    const btn=$('palette-theme-'+t);
    btn.setAttribute('aria-pressed',String(S.paletteEditTheme===t));
    btn.onclick=()=>{
      // НЕ меняем S.isDarkMode — редактор палитры не должен переключать тему приложения.
      selectPaletteEditTheme(t);};});
  const p=getPaletteForTheme(S.paletteEditTheme);
  const defP=S.paletteEditTheme==='dark'?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT;
  groups.appendChild(mkPaletteSection('Панель инструментов',body=>{
    [{key:'toolbarBg',label:'Цвет панели'},
     {key:'btnExport',label:'Экспорт / Импорт'},
     {key:'btnHidden',label:'Скрываемые объекты'},
     {key:'btnSettings',label:'Настройки'},
     {key:'btnSearch',label:'Поиск'},
     {key:'btnTheme',label:'Переключатель темы'},    ].forEach(item=>body.appendChild(mkColorRow(item.key,item.label,p,applyPalette,null,defP)));}));
  groups.appendChild(mkPaletteSection('Фон холста',body=>{
    body.appendChild(mkColorRow('canvasBg','Фон холста',p,applyPalette,null,defP));}));
  groups.appendChild(mkPaletteSection(t('paletteChapterFlow'),body=>{
    buildChaptersAndNodesSection(body);}));
  // Категория «Текст» перенесена в панель «Другое» (проблема 9.1) — см. toolbar.js
  void setUtilityPanelOpen('palette-panel',true,{activate});}
export function getChapterColorsByIndex(chapterName,allChapterNames){
  let hue;
  const themeHue=getChapterHue(chapterName);
  if(themeHue!=null){hue=themeHue;}
  else{hue=CHAPTER_HUES[allChapterNames.indexOf(chapterName)%CHAPTER_HUES.length];}
  return S.isDarkMode
    ?{bg:`hsla(${hue},35%,12%,0.35)`,border:`hsla(${hue},55%,50%,0.75)`,text:'#ffffff',nodeBorder:`hsla(${hue},50%,45%,0.8)`}
    :{bg:`hsla(${hue},50%,97%,0.45)`,border:`hsla(${hue},60%,38%,0.8)`,text:'#ffffff',nodeBorder:`hsla(${hue},55%,38%,0.8)`};}
// Этап 4.1: слой CSS-переменных между палитрой и стилями.
// applyPalette() пишет --tool-* в :root, а style.css ссылается на них через var().
// Ключ палитры → CSS-переменная; пустое/auto значение снимает переменную (работает fallback из CSS).
const CSS_VAR_KEYS=[
  ['toolbarBg','--tool-toolbar-bg'],
  ['btnExport','--tool-btn-export'],
  ['btnHidden','--tool-btn-hidden'],
  ['btnSettings','--tool-btn-settings'],
  ['btnSearch','--tool-btn-search'],
  ['btnTheme','--tool-btn-theme'],
  ['canvasBg','--tool-canvas-bg'],];
export function applyPalette(){
  const theme=S.isDarkMode?'dark':'light';
  const p=getPaletteForTheme(theme);
  const defP=theme==='dark'?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT;
  const get=(key)=>p[key]!==undefined?p[key]:defP[key]||'';
  const rootStyle=document.documentElement.style;
  CSS_VAR_KEYS.forEach(([key,cssVar])=>{
    const v=get(key);
    if(v&&v!=='auto')rootStyle.setProperty(cssVar,v);
    else rootStyle.removeProperty(cssVar);});
  // Тексты кнопок — данные палитры, а не стили: остаются прямым присвоением;
  // дефолты — словарь (этап 5.1); реестр — TEXT_ITEMS (проблема 9)
  TEXT_ITEMS.forEach(it=>{
    const el=$(it.id);
    if(!el)return;
    setControlLabel(el,get(it.key)||getTextItemDefault(it));});
  // E5: Export/Import is icon-only by default, so its styled tooltip follows
  // the user-customizable visible label without reintroducing native title.
  const project=$('project-menu-toggle');if(project){const label=project.querySelector(':scope > .ui-label,[data-ui-label]')?.textContent?.trim();if(label)project.dataset.iconTooltip=label;project.removeAttribute('title');}}
export function resetPalette(){
  const t=S.paletteEditTheme,def={...(t==='dark'?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT)};
  const changed=!sameObject(S.paletteData[t],def)||!sameObject(S.chapterNodePalettes,{dark:{},light:{}})||!sameObject(S.chapterHueOverrides,{dark:{},light:{}});
  if(changed)beginPaletteCommit('Палитра: сброс темы');
  S.paletteData[t]=def;
  S.chapterNodePalettes={dark:{},light:{}};
  S.chapterHueOverrides={dark:{},light:{}};
  applyPalette();openPalette({resetContext:false});S.fx.render();
  if(changed)schedulePaletteCommit('Палитра: сброс темы');}
export function resetProjectStyles(){
  const preserveText=(source,defaults)=>{const next={...defaults};for(const item of TEXT_ITEMS){if(source&&source[item.key]!==undefined)next[item.key]=source[item.key];}return next;};
  S.paletteData={
    dark:preserveText(S.paletteData?.dark,DEFAULT_PALETTE_DARK),
    light:preserveText(S.paletteData?.light,DEFAULT_PALETTE_LIGHT)};
  S.chapterNodePalettes={dark:{},light:{}};
  S.chapterHueOverrides={dark:{},light:{}};
  S.isDarkMode=true;S.paletteEditTheme='dark';
  S.paletteChapterSel=null;S.paletteNodeChapterSel=null;S.paletteNodeInheritSel=null;S.paletteNodeInheritActive=false;
}
$('open-palette').onclick=()=>openPalette({activate:true,resetContext:true});
$('palette-close').onclick=()=>void setUtilityPanelOpen('palette-panel',false);
$('palette-reset').onclick=resetPalette;
$('palette-theme-dark').onclick=()=>selectPaletteEditTheme('dark');
$('palette-theme-light').onclick=()=>selectPaletteEditTheme('light');

export function _resolveNodeColor(n,key,fallback){
  const chPal=getChapterNodePalette(n?.chapter);
  const curPal=getPaletteForTheme(S.isDarkMode?'dark':'light');
  const defPal=S.isDarkMode?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT;
  if(chPal[key]!==undefined &&chPal[key]!=='')return chPal[key];
  if(curPal[key]!==undefined &&curPal[key]!=='auto' &&curPal[key]!=='')return curPal[key];
  if(defPal[key]!==undefined)return defPal[key];
  return fallback;}
export function _getNodeStrokeForReset(n){
  if(!n)return S.isDarkMode?'#3d4570':'#ccc';
  if(n.isImportant){
    return _resolveNodeColor(n,'nodeImportantStroke','#f59e0b');}
  const allCh=getChapterList();
  const clr=getChapterColorsByIndex(n.chapter,allCh);
  const chPal=getChapterNodePalette(n.chapter);
  const curPal=getPaletteForTheme(S.isDarkMode?'dark':'light');
  if(chPal.nodeStroke&&chPal.nodeStroke!=='')return chPal.nodeStroke;
  if(curPal.nodeStroke&&curPal.nodeStroke!=='')return curPal.nodeStroke;
  return clr.nodeBorder;}
