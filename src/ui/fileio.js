// src/ui/fileio.js — экспорт PNG/JPEG/JSON, импорт JSON, автосохранение (этапы 1.3, 2.3).
// Файловая механика (FS Access API + fallback, IndexedDB) — core/fileio;
// здесь — сериализация проекта и применение загруженных данных к состоянию.
import {S} from '../state.js';
import {computeContentBounds,exportSvgRegion,exportSvgVector} from '../core/canvas.js';
import {createFileIO,createAutosave} from '../core/fileio.js';
import {showConfirm,showDialog} from '../core/ui.js';
import {t,applyStaticTexts} from '../i18n/ru.js';
import {createIcon,setControlIcon,setIconText,setIconTooltip} from './icons.js';
import {Node,Connection} from '../model/entities.js';
import {wrapProject,unwrapProject} from '../model/envelope.js';
import {migrateData,repairVariableRefs} from '../model/migrations.js';
import {rebuildInitialStats} from '../model/schema.js';
import {emitModelChange,onModelChange} from '../model/events.js';
import {$,svg,canvas,updateTransform} from './dom.js';
import {applyPalette} from './palette.js';
import {resetHistory,flushPendingSaves} from './history.js';
import {getWalkthroughState,setWalkthroughState} from './walkthrough.js';
import {normalizeZoomControlSettings} from './zoomcontrols.js';
import {normalizeFavoritePaths} from '../model/favoritepaths.js';
import {normalizeAchievements} from '../model/achievements.js';
import {normalizePanelLayoutSettings,requestPanelLayout,setInspectorIntent} from './panellayout.js';

// Лимит стороны canvas в браузерах ~16384px (Chrome); берём с запасом.
// Больше — canvas молча пустой, экспорт «не работает» (Проблемы9 з.6.2).
const CANVAS_SIDE_LIMIT=15000;
async function doExport(format){
  if(!S.nodes.length)return;
  const b=computeContentBounds(S.nodes,120);
  const w=b.maxX-b.minX,h=b.maxY-b.minY;
  const baseOpts={
    format,
    background:format==='jpeg'?(S.isDarkMode?'#0B1024':'#F3F0E9'):undefined,
    extraCss:'.node-icon-btn,.node-id-label{display:none!important}\ntext{font-family:Onest,"Segoe UI Variable","Segoe UI",system-ui,sans-serif}',
    resetTransformId:'viewport'};
  let pixelRatio=3;
  if(w*pixelRatio>CANVAS_SIDE_LIMIT||h*pixelRatio>CANVAS_SIDE_LIMIT){
    const choice=await showDialog({
      title:t('exportTooBigTitle'),
      message:t('exportTooBigMsg'),
      buttons:[
        {text:t('cancel'),value:null,cancel:true},
        {text:t('exportTiles'),value:'tiles'},
        {text:t('exportScaled'),value:'scale'},
        {text:t('exportAsSvg'),value:'svg',kind:'primary'}]});
    if(!choice)return;
    if(choice==='svg'){await doExportSvg();return;}
    if(choice==='tiles'){await doExportTiles(format,b,baseOpts);return;}
    pixelRatio=Math.min(CANVAS_SIDE_LIMIT/w,CANVAS_SIDE_LIMIT/h);}
  try{
    await exportSvgRegion(svg,{x:b.minX,y:b.minY,width:w,height:h},{
      ...baseOpts,pixelRatio,download:`decision-tree-map.${format}`});}
  catch(err){
    console.warn('image export failed:',err);
    showDialog({title:t('exportImgFailedTitle'),message:t('exportImgFailedMsg',{err:String(err&&err.message?err.message:err)}),
      buttons:[{text:t('close'),value:false,cancel:true}]});}}
// Экспорт плитками (Проблемы9 з.6.2): нарезка в исходном масштабе; каждая плитка —
// отдельный файл part_РЯДxКОЛОНКА, скачиваются поочерёдно с паузой (иначе браузер
// глотает часть скачиваний). ZIP сознательно не делаем — без зависимостей.
async function doExportTiles(format,b,baseOpts){
  const pixelRatio=2;
  const tileWorld=Math.floor(CANVAS_SIDE_LIMIT/pixelRatio/2); // ~3750 мира = 7500px плитка
  const w=b.maxX-b.minX,h=b.maxY-b.minY;
  const cols=Math.ceil(w/tileWorld),rows=Math.ceil(h/tileWorld);
  try{
    for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
      const x=b.minX+c*tileWorld,y=b.minY+r*tileWorld;
      const tw=Math.min(tileWorld,b.maxX-x),th=Math.min(tileWorld,b.maxY-y);
      await exportSvgRegion(svg,{x,y,width:tw,height:th},{
        ...baseOpts,pixelRatio,download:`decision-tree-part_${r+1}x${c+1}.${format}`});
      await new Promise(res=>setTimeout(res,350));}
    downloadBlob(new Blob([t('exportTilesMapTxt',{rows:String(rows),cols:String(cols)})],{type:'text/plain'}),'decision-tree-parts-map.txt');}
  catch(err){
    console.warn('tile export failed:',err);
    showDialog({title:t('exportImgFailedTitle'),message:t('exportImgFailedMsg',{err:String(err&&err.message?err.message:err)}),
      buttons:[{text:t('close'),value:false,cancel:true}]});}}
// Векторный экспорт SVG (Проблемы9.2 п.5 / П9.4 п.1): без лимита canvas, внутри
// файла — пан/зум-скрипт (драг, колесо, +/−, 0 — весь граф); стартовый вид —
// окно вокруг корневого блока в масштабе ~1:1, а не «всё дерево мелко».
async function doExportSvg(){
  if(!S.nodes.length)return;
  const b=computeContentBounds(S.nodes,120);
  const root=S.nodes[0];
  const IW=1600,IH=900;
  const initialView={
    x:root.x+root.width/2-IW*0.25,
    y:root.y+root.height/2-IH/2,
    width:IW,height:IH};
  try{
    await exportSvgVector(svg,{x:b.minX,y:b.minY,width:b.maxX-b.minX,height:b.maxY-b.minY},{
      background:S.isDarkMode?'#0B1024':'#F3F0E9',
      extraCss:'.node-icon-btn,.node-id-label{display:none!important}\ntext{font-family:Onest,"Segoe UI Variable","Segoe UI",system-ui,sans-serif}',
      resetTransformId:'viewport',
      initialView,
      download:'decision-tree-map.svg'});}
  catch(err){
    console.warn('svg export failed:',err);
    showDialog({title:t('exportImgFailedTitle'),message:t('exportImgFailedMsg',{err:String(err&&err.message?err.message:err)}),
      buttons:[{text:t('close'),value:false,cancel:true}]});}}
$('export-png').onclick=()=>doExport('png');
$('export-jpeg').onclick=()=>doExport('jpeg');
$('export-svg').onclick=()=>doExportSvg();

export function serializeProject(){
  return{
    nodes:S.nodes.map(n=>({id:n.id,t:n.title,d:n.description,c:n.chapter,i:n.isImportant,acs:normalizeAchievements(n.achievements),sp:n.sp||false,spoiler:n.isSpoiler||false,rq:n.requirements||[]})),
    connections:S.connections.map(c=>({id:c.id,f:c.from,t:c.to,l1:c.label1,l2:c.label2,d:c.description||'',cl:c.isCustomLink,cs:(c.consequences||[]).map(e=>({category:e.category,stat:e.stat,varId:e.varId,value:e.value,text:e.text})),rq:c.requirements||[],ss:c.showStats,o:c.order})),
    settings:S.chapterSettings,
    terms:S.projectTerms,
    paletteData:S.paletteData,
    chapterHueOverrides:S.chapterHueOverrides,
    chapterNodePalettes:S.chapterNodePalettes,
    walkthrough:getWalkthroughState()||undefined,
    favoritePaths:normalizeFavoritePaths(S.favoritePaths),
    uiState:{isDarkMode:S.isDarkMode,allDescExpanded:S.allDescExpanded,allSpoilersVisible:S.allSpoilersVisible,uiHideId:S.uiHideId,uiHideBtns:S.uiHideBtns,uiHideTop:S.uiHideTop,centerNodeOnDescriptionExpand:S.centerNodeOnDescriptionExpand!==false,uiEditorPanelsModal:!!S.uiEditorPanelsModal,paletteEditTheme:S.paletteEditTheme,walkthroughStatsVisible:S.walkthroughStatsVisible!==false,toolbarToolNameVisible:S.toolbarToolNameVisible!==false,toolbarLabelsVisible:!!S.toolbarLabelsVisible,toolbarGroupCaptionsVisible:S.toolbarGroupCaptionsVisible!==false,minimap:structuredClone(S.minimapSettings),zoomControl:structuredClone(normalizeZoomControlSettings(S.zoomControlSettings)),panelLayout:structuredClone(normalizePanelLayoutSettings(S.panelLayoutSettings))}};}

export function applyProjectData(d,historyLabel){
  if(S.fx.cancelZoomAnimation)S.fx.cancelZoomAnimation();
  // Phase 6: editor selection is transient UI state, not part of a project roundtrip.
  // A restored/imported model contains new Node/Connection instances, so references
  // from the previous model must never keep an Inspector Pair logically open.
  S.currentEditingNode=null;S.currentEditingConn=null;S.selectedNodeId=null;
  setInspectorIntent('node-editor',false,{request:false});setInspectorIntent('conn-editor',false,{request:false});
  const restoredNodeEditor=$('node-editor'),restoredConnEditor=$('conn-editor');
  if(restoredNodeEditor)restoredNodeEditor.style.display='none';if(restoredConnEditor)restoredConnEditor.style.display='none';
  d=repairVariableRefs(d);
  S.favoritePaths=normalizeFavoritePaths(d.favoritePaths);
  S.nodes=(d.nodes||[]).map(n=>{
    const nd=new Node(n.id,n.x||0,n.y||0,n.t||n.title,n.c||n.ch,n.d||n.desc,n.i||n.imp);
    nd.achievements=normalizeAchievements(n.acs||(n.a?[{text:n.a||'',imgUrl:n.ai||'',steamDesc:'',howToGet:'',pathType:null,pathId:null}]:[]));
    nd.sp=n.sp||false;nd.isSpoiler=!!(n.spoiler??n.isSpoiler);nd.requirements=n.rq||[];
    return nd;});
  S.allConnDescExpanded=false;
  S.connections=(d.connections||[]).map(c=>{
    const cn=new Connection(c.f||c.from,c.t||c.to,c.l1,c.l2);
    // id связи сохраняется в файле (Проблемы4 п.2): на него ссылаются достижения
    // с «Выбрать определённый путь» (pathType='conn', pathId=conn.id) — без
    // восстановления id эти ссылки рвались при каждом открытии файла
    if(c.id!==undefined&&c.id!==null)cn.id=c.id;
    cn.description=String(c.d??c.description??'');cn.showDescription=false;
    cn.isCustomLink=c.cl||false;cn.consequences=c.cs||[];cn.requirements=c.rq||[];cn.showStats=c.ss||false;
    // Порядок входящих связей (Проблемы9 задача 3). В старых файлах поля нет →
    // undefined, и getInConnsOrdered откатывается на порядок добавления.
    cn.order=(typeof c.o==='number')?c.o:undefined;
    return cn;});
  S.chapterSettings=d.settings||d.chapterSettings||{};
  S.projectTerms=d.terms||{};
  applyStaticTexts();
  rebuildInitialStats();
  if(d.paletteData)S.paletteData=d.paletteData;
  if(d.chapterHueOverrides){
    const h=d.chapterHueOverrides;
    if(h.dark||h.light){S.chapterHueOverrides=h;}
    else{S.chapterHueOverrides={dark:{...h},light:{...h}};}}
  if(d.chapterNodePalettes){
    const c=d.chapterNodePalettes;
    if(c.dark||c.light){S.chapterNodePalettes=c;}
    else{S.chapterNodePalettes={dark:{...c},light:{...c}};}}
  const restoredWalkthrough=d.walkthrough||null; // применяем ПОСЛЕ model change: тот сбрасывает старую сессию
  setWalkthroughState(null); // старый проект и незавершённый preview больше не видны во время импорта
  // Старые файлы без настройки мини-карты безопасно открываются как docked,
  // незакреплённые и скрытые. Сохраняется разрешение открытия по наведению;
  // кратковременная фактическая открытость панели в JSON не записывается.
  S.minimapSettings=d.uiState&&d.uiState.minimap?structuredClone(d.uiState.minimap):{
    mode:'docked',pinned:false,hoverEnabled:true,floating:{x:760,y:100,width:280,height:190}};
  S._minimapRestorePending=true;
  S.zoomControlSettings=normalizeZoomControlSettings(d.uiState&&d.uiState.zoomControl);
  S.panelLayoutSettings=normalizePanelLayoutSettings(d.uiState&&d.uiState.panelLayout);
  if(d.uiState){
    const u=d.uiState;
    if(u.isDarkMode!==undefined){
      S.isDarkMode=u.isDarkMode;
      document.body.classList.toggle('dark-theme',S.isDarkMode);
      document.documentElement.dataset.theme=S.isDarkMode?'dark':'light';
      const tBtn=$('theme-toggle');if(tBtn){setControlIcon(tBtn,'theme');setIconTooltip(tBtn,t(S.isDarkMode?'themeToLight':'themeToDark'));}}
    if(u.allDescExpanded!==undefined){
      S.allDescExpanded=u.allDescExpanded;
      S.nodes.forEach(n=>n.showDescription=S.allDescExpanded);}
    if(u.allSpoilersVisible!==undefined)S.allSpoilersVisible=u.allSpoilersVisible;
    if(u.uiHideId!==undefined)S.uiHideId=u.uiHideId;
    if(u.uiHideBtns!==undefined)S.uiHideBtns=u.uiHideBtns;
    if(u.uiHideTop!==undefined)S.uiHideTop=u.uiHideTop;
    S.centerNodeOnDescriptionExpand=u.centerNodeOnDescriptionExpand!==false;
    S.uiEditorPanelsModal=u.uiEditorPanelsModal===true;
    S.walkthroughStatsVisible=u.walkthroughStatsVisible!==false;
    S.toolbarToolNameVisible=u.toolbarToolNameVisible!==false;
    S.toolbarLabelsVisible=u.toolbarLabelsVisible===true;
    S.toolbarGroupCaptionsVisible=u.toolbarGroupCaptionsVisible!==false;
    if(u.paletteEditTheme)S.paletteEditTheme=u.paletteEditTheme;}
  else {S.walkthroughStatsVisible=true;S.uiEditorPanelsModal=false;S.toolbarToolNameVisible=true;S.toolbarLabelsVisible=false;S.toolbarGroupCaptionsVisible=true;S.centerNodeOnDescriptionExpand=true;}
  S.collapsedChapters.clear();
  // JSON-восстановление настроек синхронизирует не только S, но и весь UI:
  // тему, css-переменные, подписи, чекбоксы и открытые панели.
  if(S.fx.syncSettingsUI)S.fx.syncSettingsUI();else applyPalette();
  requestPanelLayout('project-restore');
  emitModelChange();
  // Задача 9.3: модельное обновление при импорте сбрасывает прежнее прохождение;
  // затем безопасно восстанавливаем сериализованную сессию. Pending preview не
  // сериализуется и setWalkthroughState() всегда его очищает.
  setWalkthroughState(restoredWalkthrough);
  if(S.fx.syncWalkthroughUI)S.fx.syncWalkthroughUI();
  // Камера на корневой блок (П9.3 п.1): после импорта смотрим на начало дерева,
  // а не на прежнюю позицию канваса (на больших проектах это «пустота»).
  // После emitModelChange раскладка уже пересчитана — координаты корня финальные.
  centerOnRoot();
  resetHistory(historyLabel);}

// Центрирует вид на корневом блоке (первый узел — соглашение всего кода)
export function centerOnRoot(){
  const root=S.nodes[0];
  if(!root)return;
  const vw=canvas.clientWidth||window.innerWidth,vh=canvas.clientHeight||window.innerHeight;
  S.scale=1;
  S.canvasOffsetX=vw*0.25-(root.x+root.width/2)*S.scale;
  S.canvasOffsetY=vh*0.5-(root.y+root.height/2)*S.scale;
  updateTransform();
  if(S.fx&&S.fx.render)S.fx.render();}

/* ===== Сохранение/открытие через core/fileio: «Сохранить» пишет в тот же файл,
   если он был открыт/сохранён через FS Access API; иначе спрашивает место.
   Без FS API (file:// в Firefox и т.п.) «Сохранить как…» спрашивает имя файла
   диалогом (проблема 12), чтобы пункт отличался от простого «Сохранить». ===== */
function promptText(title,initial){
  const inp=document.createElement('input');
  inp.type='text';inp.value=initial||'';
  inp.style.cssText='width:100%;padding:8px 10px;border:1px solid #ccc;border-radius:6px;font-size:13px;margin-bottom:14px;box-sizing:border-box';
  setTimeout(()=>{inp.focus();inp.select();},0);
  return showDialog({title,content:inp,buttons:[
    {text:t('cancel'),value:null,cancel:true},
    {text:'OK',value:true,kind:'primary'},
  ]}).then(v=>v?inp.value.trim():null);}
const projectFile=createFileIO({
  suggestedName:'decision-tree.json',
  description:'Decision tree project',
  extensions:['.json'],
  mimeType:'application/json',
  onError:(err)=>showDialog({title:t('saveFailedTitle'),
    message:'Файловое сохранение не завершилось: '+String(err&&err.message?err.message:err)+'\nПроект будет скачан через резервный механизм.',
    buttons:[{text:t('close'),value:false,cancel:true}]}),
  promptName:async suggested=>{
    const n=await promptText(t('saveAsPrompt'),suggested);
    if(n===null)return null;
    if(!n)return suggested;
    // Расширение пользователя уважается (Проблемы2 п.3): file.txt останется file.txt;
    // .json добавляется только если расширения нет вовсе
    return /\.[A-Za-z0-9]+$/.test(n)?n:n+'.json';}});
export function serializeProjectEnvelope(){
  return wrapProject(serializeProject());}
const projectJson=()=>JSON.stringify(serializeProjectEnvelope(),null,2); // конверт (этап 3.1)
// Сериализация большого проекта может бросить (Проблемы9 з.6.1) — не молчим:
// показываем диалог с причиной, сохранение отменяется явно.
function projectJsonSafe(){
  try{return projectJson();}
  catch(err){
    console.warn('serializeProject failed:',err);
    showDialog({title:t('saveFailedTitle'),message:String(err&&err.message?err.message:err),
      buttons:[{text:t('close'),value:false,cancel:true}]});
    return null;}}
/* ===== Предупреждение при уходе со страницы (Проблемы2 п.5): в проекте есть
   несохранённые изменения → браузер спросит подтверждение перезагрузки/закрытия.
   Свой UI в beforeunload запрещён браузерами — показывается системный диалог;
   «сохранить в JSON» пользователь делает из программы (Ctrl+S). Флаг снимается
   при сохранении файла. Автосейв в IndexedDB продолжает работать как страховка. */
let _dirty=false;
onModelChange(()=>{_dirty=true;});
const _markSaved=()=>{_dirty=false;};
window.addEventListener('beforeunload',e=>{
  // Отложенная правка палитры/настроек должна успеть попасть в историю и dirty.
  flushPendingSaves();
  if(!_dirty)return;
  e.preventDefault();
  e.returnValue='';});
$('export-json').onclick=async()=>{flushPendingSaves();const j=projectJsonSafe();if(j!==null&&await projectFile.save(j))_markSaved();};
$('export-json-as').onclick=async()=>{flushPendingSaves();const j=projectJsonSafe();if(j!==null&&await projectFile.saveAs(j))_markSaved();};
$('import-json').onclick=async()=>{
  flushPendingSaves();
  const res=await projectFile.open();
  if(!res)return;
  try{
    const {data,sourceVersion}=unwrapProject(JSON.parse(res.text));
    applyProjectData(migrateData(data,sourceVersion),'Импорт');
    _markSaved();} // только что открытый файл = сохранённое состояние
  catch(err){
    alert(t('openFailed',{err:err&&err.message?err.message:err}));
    return;}
  autosave.clear();};

// Экспорт в другие форматы (этап 6.5)
import{exportToMermaid}from'../export/mermaid.js';
import{exportToGraphML}from'../export/graphml.js';
import{exportToTwine}from'../export/twine.js';
import{exportToXlsxBlob}from'../export/xlsx.js';
import{downloadBlob}from'../core/fileio.js';

$('export-mermaid').onclick=()=>{
  if(!S.nodes.length)return;
  const content=exportToMermaid(S.nodes,S.connections);
  downloadBlob(new Blob([content],{type:'text/plain'}), 'decision-tree.mmd');
};

$('export-graphml').onclick=()=>{
  if(!S.nodes.length)return;
  const content=exportToGraphML(S.nodes,S.connections);
  downloadBlob(new Blob([content],{type:'application/xml'}), 'decision-tree.graphml');
};

$('export-twine').onclick=()=>{
  if(!S.nodes.length)return;
  const title=S.projectTerms.projectName||'Дерево решений';
  const content=exportToTwine(S.nodes,S.connections,title);
  downloadBlob(new Blob([content],{type:'text/plain'}), 'decision-tree.twee');
};

$('export-xlsx').onclick=async()=>{
  if(!S.nodes.length)return;
  const ok=await showConfirm(t('xlsxGoogleSheetsWarning'),{okText:t('xlsxExportOk')});
  if(!ok)return;
  try{downloadBlob(exportToXlsxBlob(serializeProject()),'decision-tree.xlsx');}
  catch(err){
    console.warn('xlsx export failed:',err);
    showDialog({title:t('xlsxGoogleSheetsTitle'),message:t('xlsxExportFailed',{err:String(err&&err.message?err.message:err)}),buttons:[{text:t('close'),value:false,cancel:true}]});}
};

/* ===== Пресеты (этап 5.3): новое дерево из шаблона или свой пресет файлом.
   Пресет = обычный файл проекта (конверт), «Сохранить как пресет» = saveAs
   в отдельный файл-шаблон; примеры инлайнятся сборкой ===== */
async function loadPreset(data,label){
  if(!(S.nodes.length<=1&&S.connections.length===0)&&
     !await showConfirm(t('presetConfirm'),{okText:t('presetOk'),danger:true}))return;
  applyProjectData(structuredClone(data),label);
  projectFile.forget(); // новый проект не должен перезаписать прежний файл
  autosave.clear();}
$('preset-empty').onclick=()=>loadPreset({
  nodes:[{id:1,t:'Корневой блок',d:'',c:'Глава',i:false,acs:[],sp:false,rq:[]}],
  connections:[],settings:{},terms:{}},'Пустое дерево');

function loadInlinedPreset(id,label){
  const el=document.getElementById(id);
  if(!el)return;
  const {data,sourceVersion}=unwrapProject(JSON.parse(el.textContent));
  loadPreset(migrateData(data,sourceVersion),label);}

$('preset-linear').onclick=()=>loadInlinedPreset('preset-linear-data','Линейная история');
$('preset-branching').onclick=()=>loadInlinedPreset('preset-branching-data','Ветвление');
$('preset-requirements').onclick=()=>loadInlinedPreset('preset-requirements-data','С условиями');

/* ===== Пользовательские пресеты (проблема 11): «Сохранить как пресет» сохраняет
   шаблон ВНУТРИ программы (localStorage) — он появляется в меню рядом с примерами.
   Раньше пункт просто скачивал JSON и в проекте ничего не менялось. ===== */
const USER_PRESETS_KEY='decision-tree-user-presets';
function loadUserPresets(){
  try{return JSON.parse(localStorage.getItem(USER_PRESETS_KEY)||'[]')||[];}
  catch(e){return [];}}
function saveUserPresets(list){
  try{localStorage.setItem(USER_PRESETS_KEY,JSON.stringify(list));}
  catch(e){alert(t('presetStoreFailed'));}}
function renderUserPresets(){
  const host=$('user-presets-host');if(!host)return;
  host.innerHTML='';
  loadUserPresets().forEach((p,idx)=>{
    const row=document.createElement('div');row.className='user-preset-row';
    const btn=document.createElement('button');
    setIconText(btn,'pin',p.name);
    btn.onclick=()=>loadPreset(p.data,p.name);
    const del=document.createElement('button');
    del.className='user-preset-del icon-only';del.appendChild(createIcon('delete'));setIconTooltip(del,t('presetDelete'));
    del.onclick=async e=>{
      e.stopPropagation();
      if(!await showConfirm(t('presetDeleteConfirm',{name:p.name}),{okText:t('deleteWord'),danger:true}))return;
      const list=loadUserPresets();list.splice(idx,1);saveUserPresets(list);renderUserPresets();};
    row.appendChild(btn);row.appendChild(del);host.appendChild(row);});}
renderUserPresets();
$('preset-save').onclick=async()=>{
  if(!S.nodes.length)return;
  const name=await promptText(t('presetNamePrompt'),'');
  if(name===null||!name)return;
  const list=loadUserPresets();
  const existing=list.findIndex(p=>p.name===name);
  const rec={name,data:serializeProject()};
  if(existing>=0){
    if(!await showConfirm(t('presetOverwriteConfirm',{name}),{okText:t('presetOk'),danger:true}))return;
    list[existing]=rec;}
  else list.push(rec);
  saveUserPresets(list);
  renderUserPresets();};

/* ===== Проблема 2: реорганизация меню. «Экспортировать как» и «Шаблоны» —
   модальные окна; реальные кнопки экспорта/пресетов лежат скрытыми в #hidden-actions,
   а окна лишь делегируют клики на них (id и обработчики не тронуты). ===== */
function mkDialogBtn(label,onClick){
  const b=document.createElement('button');
  b.textContent=label;
  b.className='dialog-list-btn';
  b.onclick=onClick;
  return b;}
// Закрываем через cancel-кнопку showDialog, чтобы снять обработчик Escape и завершить Promise.
const closeDialogOf=content=>{
  const ov=content.closest('.modal-overlay');
  const cancel=ov&&ov.querySelector('[data-dialog-cancel]');
  if(cancel)cancel.click();};
$('export-as-btn').onclick=()=>{
  if(!S.nodes.length)return;
  const content=document.createElement('div');
  content.className='action-dialog-list';
  // Порядок из ТЗ: PNG, JPEG, SVG (П9.2 п.5), Mermaid, GraphML, Twine (CSV удалён — Проблемы7 п.4).
  // Подписи — textContent скрытых кнопок: applyPalette держит там переопределения из «Другое».
  ['export-png','export-jpeg','export-svg','export-mermaid','export-graphml','export-twine','export-xlsx'].forEach(id=>{
    content.appendChild(mkDialogBtn($(id).textContent,()=>{$(id).click();closeDialogOf(content);}));});
  showDialog({title:t('exportAsTitle'),content,buttons:[{text:t('close'),value:false,cancel:true}]});};
$('templates-btn').onclick=()=>{
  const content=document.createElement('div');
  content.className='templates-dialog';
  const tabs=document.createElement('div');tabs.className='tpl-tabs';
  const tabBasic=mkDialogBtn(t('templatesTabBasic'),null);tabBasic.className='tpl-tab';
  const tabCustom=mkDialogBtn(t('templatesTabCustom'),null);tabCustom.className='tpl-tab';
  tabs.appendChild(tabBasic);tabs.appendChild(tabCustom);
  const body=document.createElement('div');body.className='tpl-body';
  content.appendChild(tabs);content.appendChild(body);
  const closeDlg=()=>closeDialogOf(content);
  const showBasic=()=>{
    tabBasic.classList.add('active');tabCustom.classList.remove('active');
    body.innerHTML='';
    ['preset-empty','preset-linear','preset-branching','preset-requirements'].forEach(id=>{
      body.appendChild(mkDialogBtn($(id).textContent,()=>{$(id).click();closeDlg();}));});};
  const showCustom=()=>{
    tabCustom.classList.add('active');tabBasic.classList.remove('active');
    body.innerHTML='';
    const list=loadUserPresets();
    if(!list.length){const p=document.createElement('div');p.className='tpl-empty';p.textContent=t('templatesNoCustom');body.appendChild(p);return;}
    list.forEach((preset,idx)=>{
      const row=document.createElement('div');row.className='tpl-custom-row';
      const btn=mkDialogBtn(preset.name,()=>{loadPreset(preset.data,preset.name);closeDlg();});setIconText(btn,'pin',preset.name);
      const del=document.createElement('button');del.className='user-preset-del icon-only';del.appendChild(createIcon('delete'));setIconTooltip(del,t('presetDelete'));
      del.onclick=async e=>{
        e.stopPropagation();
        if(!await showConfirm(t('presetDeleteConfirm',{name:preset.name}),{okText:t('deleteWord'),danger:true}))return;
        const l=loadUserPresets();l.splice(idx,1);saveUserPresets(l);renderUserPresets();showCustom();};
      row.appendChild(btn);row.appendChild(del);body.appendChild(row);});};
  tabBasic.onclick=showBasic;tabCustom.onclick=showCustom;
  showBasic();
  showDialog({title:t('templatesTitle'),content,buttons:[{text:t('close'),value:false,cancel:true}]});};

/* ===== Автосохранение в IndexedDB: страховка от потери вкладки.
   Пишется после каждого изменения модели (debounce в ядре); при старте
   app.js предлагает восстановление через maybeRestoreAutosave ===== */
const autosave=createAutosave({dbName:'decision-tree-autosave',debounceMs:1500});
onModelChange(()=>autosave.schedule(serializeProject));
export async function maybeRestoreAutosave(){
  const rec=await autosave.load();
  if(!rec||!rec.data||!(rec.data.nodes||[]).length)return false;
  // Пустой стартовый проект (один корневой блок) молча заменяем автосейвом нечего терять;
  // непустой не трогаем без подтверждения.
  const isPristine=S.nodes.length<=1&&S.connections.length===0;
  if(!isPristine&&!await showConfirm(t('autosaveFound',{date:new Date(rec.savedAt).toLocaleString()}),{okText:t('restore')}))return false;
  applyProjectData(rec.data,'Автосохранение');
  return true;}

/* ===== Сброс данных (Проблемы3 п.1): удаляет все снимки (автосейв в IndexedDB
   и историю) и возвращает страницу к изначальному состоянию перезагрузкой —
   так сбрасываются и палитра, и термины, и все переключатели UI. ===== */
$('reset-data').onclick=async()=>{
  if(!await showConfirm(t('resetDataConfirm'),{okText:t('resetDataOk'),danger:true}))return;
  await autosave.clear();
  projectFile.forget();
  _dirty=false; // не показывать системный диалог beforeunload при перезагрузке
  location.reload();};
