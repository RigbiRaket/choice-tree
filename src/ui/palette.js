// Цветовая палитра (пользовательская фича): данные тем, редактор в #palette-panel,
// пер-главные переопределения. Рендер вызывается через S.fx.render (поздняя ссылка).
import { S, getChapterList } from '../state.js';
import { t } from '../i18n/ru.js';
import { $ } from './dom.js';
import { createColorSwatch } from '../core/colorpicker.js';

// Порядок оттенков глав — гамма Rigbi_Raket (Проблемы5): синий → красный → лаймовый → фиолетовый…
export const CHAPTER_HUES=[225,352,100,265,205,25,145,315,60,185,240,90];
export const DEFAULT_PALETTE_DARK={
  toolbarBg:'#141931',btnExport:'#47bd17',btnHidden:'#d92b3a',btnSettings:'#4a527e',
  btnSearch:'#2f66d8',btnTheme:'#4a527e',
  canvasBg:'#151a31',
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
  toolbarBg:'#141931',btnExport:'#47bd17',btnHidden:'#d92b3a',btnSettings:'#4a527e',
  btnSearch:'#2f66d8',btnTheme:'#4a527e',
  canvasBg:'#f4f2ea',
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

export function getChapterNodePalette(chapterName){
  const t=S.isDarkMode?'dark':'light';
  return (S.chapterNodePalettes[t]||(S.chapterNodePalettes[t]={}))[chapterName]||{};}
export function setChapterNodePalette(chapterName,obj){
  const t=S.isDarkMode?'dark':'light';
  if(!S.chapterNodePalettes[t])S.chapterNodePalettes[t]={};
  S.chapterNodePalettes[t][chapterName]=obj;}
export function getChapterNodePaletteForTheme(t,chapterName){
  return (S.chapterNodePalettes[t]||{})[chapterName]||{};}

export function getChapterHue(chName){
  const t=S.isDarkMode?'dark':'light';
  return (S.chapterHueOverrides[t]||{})[chName];}
export function setChapterHue(chName,hue){
  const t=S.isDarkMode?'dark':'light';
  if(!S.chapterHueOverrides[t])S.chapterHueOverrides[t]={};
  S.chapterHueOverrides[t][chName]=hue;}
export function deleteChapterHue(chName){
  const t=S.isDarkMode?'dark':'light';
  if(S.chapterHueOverrides[t])delete S.chapterHueOverrides[t][chName];}
export const NODE_BTN_KEYS=[
  {key:'nodeBg',label:'Фон блока'},
  {key:'nodeStroke',label:'Рамка блока'},
  {key:'nodeImportantBg',label:'Фон блока с ★'},
  {key:'nodeImportantStroke',label:'Рамка важного блока'},
  {key:'nodeAchBg',label:'Фон под текстом достижения'},
  {key:'nodeAchStroke',label:'Рамка достижения'},
  {key:'btnSpoilerBg',label:'Кнопка Спойлер'},
  {key:'btnImportantBg',label:'Кнопка Важное'},
  {key:'btnImportantActiveBg',label:'Активная кнопка ★'},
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
  // Кастомный пикер вместо системного диалога Windows (проблема 7)
  const swatch=createColorSwatch({value:pickerHex,onChange:hex=>{txtInp.value=hex;p[key]=hex;onChange();}});
  const resetBtn=document.createElement('button');
  resetBtn.textContent='↺';resetBtn.title='Сбросить к значению по умолчанию';
  resetBtn.className='pl-reset';
  txtInp.oninput=()=>{
    const v=txtInp.value.trim();
    if(v===''){delete p[key];swatch.setValue(isHex(defVal)?defVal:'#888888');onChange();return;}
    if(v.startsWith('rgb')){const m=v.match(/\d+/g);if(m&&m.length>=3){const hx='#'+m.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');swatch.setValue(hx);p[key]=hx;onChange();}}
    else if(v.startsWith('#')&&(v.length===7||v.length===4)){swatch.setValue(v);p[key]=v;onChange();}};
  resetBtn.onclick=()=>{
    delete p[key];
    const dv=defVal||'';
    swatch.setValue(isHex(dv)?dv:'#888888');
    txtInp.value=dv;
    onChange();};
  row.appendChild(lbl);row.appendChild(swatch.el);row.appendChild(txtInp);row.appendChild(resetBtn);
  return row;}




export function mkPaletteSection(title,buildFn){
  const wrap=document.createElement('div');wrap.className='palette-group';
  const head=document.createElement('div');head.className='pl-sec-head';
  const h4=document.createElement('h4');h4.textContent=title;
  const arrow=document.createElement('span');arrow.textContent='▶';arrow.className='pl-sec-arrow';
  head.appendChild(h4);head.appendChild(arrow);
  const body=document.createElement('div');body.style.display='none';
  head.onclick=()=>{const open=body.style.display!=='none';body.style.display=open?'none':'block';arrow.style.transform=open?'':'rotate(90deg)';};
  wrap.appendChild(head);wrap.appendChild(body);
  buildFn(body);
  return wrap;}
export function mkChapterDropdown(current,onChange){
  const chapters=getChapterList();
  const wrap=document.createElement('div');wrap.className='palette-chapter-dd-wrap';
  const input=document.createElement('input');
  input.type='text';input.placeholder='Выберите главу...';
  input.value=current||'';
  const drop=document.createElement('div');
  drop.className='pl-dd-drop';
  const filterList=(q)=>{
    drop.innerHTML='';
    const fl=chapters.filter(c=>!q||c.toLowerCase().includes(q.toLowerCase()));
    if(!fl.length){drop.style.display='none';return;}
    fl.forEach(ch=>{
      const it=document.createElement('div');
      it.className='pl-dd-item';
      it.textContent=ch;
      it.onmousedown=e=>{e.preventDefault();input.value=ch;drop.style.display='none';onChange(ch);};
      drop.appendChild(it);});
    drop.style.display='block';};
  input.onfocus=()=>filterList(input.value);
  input.oninput=()=>filterList(input.value);
  input.onblur=()=>setTimeout(()=>{drop.style.display='none';},120);
  wrap.appendChild(input);wrap.appendChild(drop);
  return{wrap,input};}
export const _hslToHex=h=>{const s=0.6,l=0.4;const a=s*Math.min(l,1-l);const f=n=>{const k=(n+h/30)%12;const c=l-a*Math.max(Math.min(k-3,9-k,1),-1);return Math.round(255*c).toString(16).padStart(2,'0');};return '#'+f(0)+f(8)+f(4);};
export const _hexToHue=hex=>{const r=parseInt(hex.slice(1,3),16)/255,g=parseInt(hex.slice(3,5),16)/255,b=parseInt(hex.slice(5,7),16)/255;const max=Math.max(r,g,b),min=Math.min(r,g,b);let h=0;if(max!==min){if(max===r)h=((g-b)/(max-min))%6;else if(max===g)h=(b-r)/(max-min)+2;else h=(r-g)/(max-min)+4;h=Math.round(h*60);if(h<0)h+=360;}return h;};
export function buildChapterHueRow(body,chName){
  const allCh=getChapterList();
  // Защита от несуществующей главы (проблема 8): indexOf=-1 давал undefined → #NaNNaNNaN
  const chIdx=allCh.indexOf(chName);
  const defHue=CHAPTER_HUES[(chIdx>=0?chIdx:0)%CHAPTER_HUES.length];
  const stored=getChapterHue(chName);
  const curHue=stored!=null?stored:defHue;
  const curHex=_hslToHex(curHue);
  const row=document.createElement('div');row.className='color-row';
  const lbl=document.createElement('label');lbl.textContent='Цвет главы:';
  lbl.className='pl-hue-lbl';
  const txtInp=document.createElement('input');txtInp.type='text';txtInp.placeholder='#HEX';
  txtInp.className='pl-hex-inp';
  txtInp.value=curHex;
  const swatch=createColorSwatch({value:curHex,onChange:hex=>{const h=_hexToHue(hex);txtInp.value=hex;setChapterHue(chName,h);applyPalette();S.fx.render();}});
  const resetBtn=document.createElement('button');resetBtn.textContent='↺';resetBtn.title='Сбросить';
  resetBtn.className='pl-reset';
  txtInp.oninput=()=>{
    const v=txtInp.value.trim();
    if(v.startsWith('#')&&(v.length===7||v.length===4)){const h=_hexToHue(v);swatch.setValue(v);setChapterHue(chName,h);applyPalette();S.fx.render();}};
  resetBtn.onclick=()=>{deleteChapterHue(chName);const hex=_hslToHex(defHue);swatch.setValue(hex);txtInp.value=hex;applyPalette();S.fx.render();};
  row.appendChild(lbl);row.appendChild(swatch.el);row.appendChild(txtInp);row.appendChild(resetBtn);
  body.appendChild(row);}
export function buildChaptersAndNodesSection(body){
  body.innerHTML='';
  const p=getPaletteForTheme(S.paletteEditTheme);
  const allCh=getChapterList();
  const chSectionTitle=document.createElement('div');chSectionTitle.className='pl-sub-title';chSectionTitle.textContent='Главы';
  body.appendChild(chSectionTitle);
  const chSelRow=document.createElement('div');chSelRow.className='pl-sel-row';
  const chSelLbl=document.createElement('label');chSelLbl.className='pl-sel-lbl';chSelLbl.textContent='Глава:';
  // Проблема 8: если выбранная глава не существует (переименована/удалена) — берём первую реальную
  if(!S.paletteChapterSel||!allCh.includes(S.paletteChapterSel))S.paletteChapterSel=allCh[0]||null;
  const{wrap:ddWrap,input:ddInput}=mkChapterDropdown(S.paletteChapterSel||'',ch=>{
    S.paletteChapterSel=ch;buildChaptersAndNodesSection(body);});
  ddInput.value=S.paletteChapterSel||'';
  chSelRow.appendChild(chSelLbl);chSelRow.appendChild(ddWrap);
  body.appendChild(chSelRow);
  if(S.paletteChapterSel){
    buildChapterHueRow(body,S.paletteChapterSel);}
  const div1=document.createElement('div');div1.className='pl-divider';body.appendChild(div1);
  const ndSectionTitle=document.createElement('div');ndSectionTitle.className='pl-sub-title mt0';ndSectionTitle.textContent='Блоки';
  body.appendChild(ndSectionTitle);
  const ndChRow=document.createElement('div');ndChRow.className='pl-sel-row-sm';
  const ndChLbl=document.createElement('label');ndChLbl.className='pl-sel-lbl';ndChLbl.textContent='Глава:';
  if(!S.paletteNodeChapterSel||!allCh.includes(S.paletteNodeChapterSel))S.paletteNodeChapterSel=allCh[0]||null;
  const{wrap:ndDdWrap,input:ndDdInput}=mkChapterDropdown(S.paletteNodeChapterSel||'',ch=>{
    S.paletteNodeChapterSel=ch;S.paletteNodeInheritActive=false;S.paletteNodeInheritSel=null;buildChaptersAndNodesSection(body);});
  ndDdInput.value=S.paletteNodeChapterSel||'';
  ndChRow.appendChild(ndChLbl);ndChRow.appendChild(ndDdWrap);
  body.appendChild(ndChRow);
  const inhRow=document.createElement('div');inhRow.className='pl-inh-row';
  const inhCheck=document.createElement('input');inhCheck.type='checkbox';inhCheck.className='pl-inh-check';
  inhCheck.checked=S.paletteNodeInheritActive;
  const inhLbl=document.createElement('label');inhLbl.className='pl-inh-lbl';inhLbl.textContent='Наследовать от главы:';
  inhLbl.onclick=()=>{inhCheck.click();};
  const{wrap:inhDdWrap,input:inhDdInput}=mkChapterDropdown(S.paletteNodeInheritSel||(allCh.find(c=>c!==(S.paletteNodeChapterSel||''))||allCh[0]||''),ch=>{
    S.paletteNodeInheritSel=ch;
    if(S.paletteNodeInheritActive&&ch&&S.paletteNodeChapterSel){
      const src=getChapterNodePaletteForTheme(S.paletteEditTheme,ch);
      setChapterNodePalette(S.paletteNodeChapterSel,{...src});
      applyPalette();S.fx.render();buildChaptersAndNodesSection(body);}});
  inhDdInput.value=S.paletteNodeInheritSel||(allCh.find(c=>c!==(S.paletteNodeChapterSel||''))||allCh[0]||'');
  inhDdInput.disabled=!S.paletteNodeInheritActive;
  inhDdInput.style.opacity=S.paletteNodeInheritActive?'1':'0.45';
  inhCheck.onchange=()=>{
    S.paletteNodeInheritActive=inhCheck.checked;
    if(S.paletteNodeInheritActive&&S.paletteNodeInheritSel&&S.paletteNodeChapterSel){
      const src=getChapterNodePaletteForTheme(S.paletteEditTheme,S.paletteNodeInheritSel);
      setChapterNodePalette(S.paletteNodeChapterSel,{...src});
      applyPalette();S.fx.render();}
    buildChaptersAndNodesSection(body);};
  inhRow.appendChild(inhCheck);inhRow.appendChild(inhLbl);inhRow.appendChild(inhDdWrap);
  body.appendChild(inhRow);
  if(S.paletteNodeChapterSel){
    const t=S.paletteEditTheme;
    if(!S.chapterNodePalettes[t])S.chapterNodePalettes[t]={};
    if(!S.chapterNodePalettes[t][S.paletteNodeChapterSel])S.chapterNodePalettes[t][S.paletteNodeChapterSel]={};
    const cp=S.chapterNodePalettes[t][S.paletteNodeChapterSel];
    const themeDefP=S.paletteEditTheme==='dark'?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT;
    NODE_BTN_KEYS.forEach(item=>{
      const row=mkColorRow(item.key,item.label,cp,()=>{
        S.paletteNodeInheritActive=false;
        applyPalette();S.fx.render();},item.hint||null,themeDefP);
      body.appendChild(row);});
    const txtDiv=document.createElement('div');txtDiv.className='pl-divider-sm';body.appendChild(txtDiv);
    const txtSubTitle=document.createElement('div');txtSubTitle.className='pl-sub-title mt0';
    txtSubTitle.textContent='Текст на блоках';
    body.appendChild(txtSubTitle);
    NODE_TEXT_KEYS.forEach(item=>{
      const row=mkColorRow(item.key,item.label,cp,()=>{
        S.paletteNodeInheritActive=false;
        applyPalette();S.fx.render();},item.hint||null,themeDefP);
      body.appendChild(row);});
    const rBtn=document.createElement('button');
    rBtn.textContent='Сбросить настройки блоков для этой главы';
    rBtn.className='pl-reset-blocks';
    rBtn.onclick=()=>{
      setChapterNodePalette(S.paletteNodeChapterSel,{});
      S.paletteNodeInheritActive=false;S.paletteNodeInheritSel=null;
      applyPalette();S.fx.render();buildChaptersAndNodesSection(body);};
    body.appendChild(rBtn);}}
export function mkTextRow(key,label,p,onChange,defaultText){
  const row=document.createElement('div');row.className='color-row';
  const lbl=document.createElement('label');lbl.textContent=label;lbl.className='pl-txt-lbl';
  const txtInp=document.createElement('input');txtInp.type='text';
  txtInp.className='pl-txt-inp';
  txtInp.value=(p[key]!==undefined&&p[key]!=='')?p[key]:defaultText;
  txtInp.placeholder=defaultText;
  const resetBtn=document.createElement('button');resetBtn.textContent='↺';resetBtn.title='Сбросить';
  resetBtn.className='pl-reset';
  txtInp.oninput=()=>{p[key]=txtInp.value;onChange();};
  resetBtn.onclick=()=>{p[key]='';txtInp.value=defaultText;onChange();};
  row.appendChild(lbl);row.appendChild(txtInp);row.appendChild(resetBtn);
  return row;}
// Проблемы 9/9.1: полный реестр переопределяемых текстов кнопок верхней панели.
// dbs — индекс кнопки .dropdown-btn, id — элемент меню, dict — ключ словаря-дефолта.
// Редактируется в панели «Другое» (toolbar.js), хранится в paletteData (обе темы) →
// попадает в файл проекта через serializeProject.
export const TEXT_ITEMS=[
  {key:'txtBtnExport',        dbs:0,                  dict:'btnExportMenu'},
  {key:'txtMenuExportJson',   id:'export-json',       dict:'menuSaveJson'},
  {key:'txtMenuExportAs',     id:'export-as-btn',     dict:'menuExportAs'},
  // Пункты окна «Экспортировать как» — реальные кнопки скрыты в #hidden-actions,
  // окно берёт подписи из их textContent, поэтому переопределения работают и там
  {key:'txtMenuExportPng',    id:'export-png',        dict:'menuExportPng'},
  {key:'txtMenuExportJpeg',   id:'export-jpeg',       dict:'menuExportJpeg'},
  {key:'txtMenuExportMermaid',id:'export-mermaid',    dict:'menuExportMermaid'},
  {key:'txtMenuExportGraphML',id:'export-graphml',    dict:'menuExportGraphML'},
  {key:'txtMenuExportTwine',  id:'export-twine',      dict:'menuExportTwine'},
  {key:'txtMenuShareUrl',     id:'share-url',         dict:'menuShareUrl'},
  {key:'txtMenuImportJson',   id:'import-json',       dict:'menuOpenJson'},
  {key:'txtMenuTemplates',    id:'templates-btn',     dict:'menuTemplates'},
  // Пункты вкладки «Базовые» окна «Шаблоны»
  {key:'txtPresetEmpty',      id:'preset-empty',      dict:'presetEmpty'},
  {key:'txtPresetLinear',     id:'preset-linear',     dict:'presetLinear'},
  {key:'txtPresetBranching',  id:'preset-branching',  dict:'presetBranching'},
  {key:'txtPresetRequirements',id:'preset-requirements',dict:'presetRequirements'},
  {key:'txtPresetSave',       id:'preset-save',       dict:'presetSaveAs'},
  {key:'txtBtnHidden',        dbs:1,                  dict:'btnHiddenMenu'},
  {key:'txtMenuDesc',         id:'toggle-desc',       dict:'toggleDescShow'},
  {key:'txtMenuSpoilers',     id:'toggle-spoilers',   dict:'toggleSpoilersShow'},
  {key:'txtMenuStats',        id:'toggle-stats',      dict:'toggleStatsShow'},
  {key:'txtMenuReqs',         id:'toggle-reqs',       dict:'toggleReqsHide'},
  {key:'txtMenuAchs',         id:'toggle-achs',       dict:'toggleAchsHide'},
  {key:'txtBtnSettings',      dbs:2,                  dict:'btnSettingsMenu'},
  {key:'txtMenuCriteria',     id:'open-settings',     dict:'menuCriteria'},
  {key:'txtMenuPalette',      id:'open-palette',      dict:'menuPalette'},
  {key:'txtMenuOther',        id:'open-other',        dict:'menuOther'},
  {key:'txtMenuDiagnostics',  id:'open-diagnostics',  dict:'menuDiagnostics'},
  {key:'txtMenuResetData',    id:'reset-data',        dict:'resetData'},];
export function openPalette(){
  const panel=$('palette-panel'),groups=$('palette-groups');
  groups.innerHTML='';
  ['dark','light'].forEach(t=>{
    const btn=$('palette-theme-'+t);
    btn.style.opacity=S.paletteEditTheme===t?'1':'0.45';
    btn.style.fontWeight=S.paletteEditTheme===t?'900':'400';
    btn.onclick=()=>{
      if(S.paletteEditTheme===t)return;
      S.paletteEditTheme=t;
      // НЕ меняем S.isDarkMode — редактор палитры не должен переключать тему приложения
      openPalette();};});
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
  groups.appendChild(mkPaletteSection('Главы и Блоки',body=>{
    buildChaptersAndNodesSection(body);}));
  // Категория «Текст» перенесена в панель «Другое» (проблема 9.1) — см. toolbar.js
  panel.style.display='block';}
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
  const dbs=document.querySelectorAll('.dropdown-btn');
  TEXT_ITEMS.forEach(it=>{
    const el=it.dbs!==undefined?dbs[it.dbs]:$(it.id);
    if(!el)return;
    el.textContent=get(it.key)||t(it.dict);});}
export function resetPalette(){
  const t=S.paletteEditTheme;
  S.paletteData[t]={...(t==='dark'?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT)};
  S.chapterNodePalettes={dark:{},light:{}};
  S.chapterHueOverrides={dark:{},light:{}};
  applyPalette();openPalette();S.fx.render();}
$('open-palette').onclick=openPalette;
$('palette-close').onclick=()=>$('palette-panel').style.display='none';
$('palette-reset').onclick=resetPalette;
$('palette-theme-dark').onclick=()=>{S.paletteEditTheme='dark';openPalette();};
$('palette-theme-light').onclick=()=>{S.paletteEditTheme='light';openPalette();};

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
