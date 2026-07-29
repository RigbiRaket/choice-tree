// src/ui/editors.js — редакторы блока и связи: достижения, эффекты, требования, автосохранение (этап 1.3)
import {S} from '../state.js';
import {showConfirm} from '../core/ui.js';
import {t} from '../i18n/ru.js';
import {getNode,getInConnsOrdered} from '../model/livegraph.js';
import {normalizeStatItem,getStatSchemaForChapter,statNameOf,getStatTypeFromSchema} from '../model/schema.js';
import {reqNumOp,reqTextOp,reqTextJoin} from '../model/stats.js';
import {emitModelChange} from '../model/events.js';
import {$,nodeEditor,connEditor,viewport,getWrappedLines} from './dom.js';
import {commitHistory,scheduleModelCommit,flushPendingSaves} from './history.js';
import {clearHighlight,showPathVariants} from './pathpanel.js';
import {buildFieldEditors} from './nodefields.js';
import {deleteNodeConfirm} from './nodeops.js';

export function editNode(node){
  S.currentEditingNode=node;
  $('node-id-display').textContent=node.id;
  $('node-title').value=node.title;
  $('node-desc').value=node.description;
  $('node-chapter').value=node.chapter;
  $('node-sp').checked=node.sp||false;
  buildFieldEditors(node); // подключаемые поля узла (этап 5.4)
  $('delete-node').style.display=node.id===S.nodes[0].id?'none':'block';
  nodeEditor.style.display='block';
  renderReqEditor(node,'node-req-list');}
export function editConnection(conn){
  S.currentEditingConn=conn;
  $('conn-label1').value=conn.label1;
  const toNode=getNode(conn.to);
  $('conn-editor-title').textContent=t('connEditorTitle',{title:toNode?.title||t('nodeEditorTitle')});
  connEditor.style.display='block';
  positionConnEditor();
  renderConsequencesEditor(conn);
  renderReqEditor(conn,'conn-req-list');
  if(!S._suppressNavReset)updateConnNav();}
export function updateConnNav(){
  const nav=$('conn-nav'),ctr=$('conn-counter');
  if(!nav)return;
  const inc=S.selectedNodeId!==null
    ?getInConnsOrdered(S.selectedNodeId)
    :[];
  if(inc.length>1){
    nav.style.opacity='1';
    nav.style.pointerEvents='auto';
    ctr.textContent=`${S._currentConnIdx+1}/${inc.length}`;
    $('conn-prev').disabled=false;
    $('conn-next').disabled=false;}else if(inc.length===1){
    nav.style.opacity='0.35';
    nav.style.pointerEvents='none';
    ctr.textContent='1 /1';}else {
    nav.style.opacity='0';
    nav.style.pointerEvents='none';
    ctr.textContent='';}}
export function _navSwitchConn(delta){
  if(S.selectedNodeId===null)return;
  const inc=getInConnsOrdered(S.selectedNodeId);
  if(!inc.length)return;
  S._currentConnIdx=(S._currentConnIdx+delta+inc.length)%inc.length;
  const conn=inc[S._currentConnIdx];
  S._suppressNavReset=true;
  editConnection(conn);
  S._suppressNavReset=false;
  updateConnNav();
  S.activePathHash=null;
  S._lastForceConnId=conn.id;
  showPathVariants(S.selectedNodeId,conn.id);}
$('conn-prev').onclick=()=>_navSwitchConn(-1);
$('conn-next').onclick=()=>_navSwitchConn(+1);
// Изменение порядка связей кнопками ↑/↓ (Проблемы9 задача 4): меняем местами
// значения order соседних связей в стабильном порядке getInConnsOrdered.
export function reorderConn(connId,direction){
  if(S.selectedNodeId===null||connId===undefined||connId===null)return;
  const list=getInConnsOrdered(S.selectedNodeId);
  const i=list.findIndex(c=>c.id===connId);
  if(i===-1)return;
  const j=i+direction;
  if(j<0||j>=list.length)return;
  // Если order ещё нигде не задан — сначала фиксируем текущий порядок явно
  if(list.some(c=>typeof c.order!=='number'))list.forEach((c,k)=>{c.order=k;});
  const tmp=list[i].order;list[i].order=list[j].order;list[j].order=tmp;
  emitModelChange();
  commitHistory(t('connMoveHistory'));
  S._currentConnIdx=j;
  S._suppressNavReset=true;
  editConnection(list[i]);
  S._suppressNavReset=false;
  updateConnNav();}
$('conn-move-up').onclick=()=>reorderConn(S.currentEditingConn?.id,-1);
$('conn-move-down').onclick=()=>reorderConn(S.currentEditingConn?.id,+1);
$('conn-move-up').title=t('connMoveUp');
$('conn-move-down').title=t('connMoveDown');
function varIdOf(schema,category,stat){
  const cat=schema.find(c=>c.category===category);
  const st=cat?.stats?.find(x=>statNameOf(x)===stat);
  return (st&&typeof st==='object'&&st.id)?st.id:undefined;}
// П1: тексты уже существующих второстепенных эффектов (для подсказок в требованиях).
// Приоритет — эффекты того же стата (category/stat); при их отсутствии — все тексты.
let _effTextSeq=0;
function collectEffectTexts(category,stat){
  const same=new Set(),other=new Set();
  (S.connections||[]).forEach(c=>(c.consequences||[]).forEach(e=>{
    const txt=e&&e.text&&String(e.text).trim();
    if(!txt)return;
    if(e.category===category&&e.stat===stat)same.add(txt);else other.add(txt);}));
  return [...same,...[...other].filter(x=>!same.has(x))];}
function buildLabel2FromConsequences(cs){
  if(!cs||!cs.length)return '';
  const grp={};
  cs.forEach(e=>{if(!grp[e.category])grp[e.category]=[];grp[e.category].push(e);});
  return Object.entries(grp).map(([cat,effs])=>{
    const parts=effs.map(e=>{
      const nm=e.stat||'',dp=[];
      if(e.text&&e.text.trim())dp.push(`${nm}:${e.text.trim()}`);
      if(e.value!==undefined&&e.value!==null&&e.value!==0)dp.push(`${nm}:${(e.value>0?'+':'')+e.value}`);
      else if(!e.text||!e.text.trim())return '';
      return dp.join('; ');}).filter(Boolean);
    return parts.length?`${cat}-${parts.join('; ')}`:'';}).filter(Boolean).join(' | ');}
export function renderConsequencesEditor(conn){
  const list=$('stat-effects-list');list.innerHTML='';
  const targetChapter=getNode(conn.to)?.chapter;
  const schema=getStatSchemaForChapter(targetChapter);
  // Debounce тяжёлой части (история + layout + пути) при вводе текста/чисел эффектов
  const _effHeavy=()=>scheduleModelCommit('Редактирование эффекта');
  (conn.consequences||[]).forEach((eff,i)=>{
    const row=document.createElement('div');
    row.className='ed-eff-row';
    const catSel=document.createElement('select');
    catSel.className='ed-eff-sel';
    schema.forEach(cat=>{
      const opt=document.createElement('option');opt.value=cat.category;opt.textContent=cat.category;
      if(eff.category===cat.category)opt.selected=true;catSel.appendChild(opt);});
    const statSel=document.createElement('select');
    statSel.className='ed-eff-sel';
    const valWrap=document.createElement('div');valWrap.className='ed-eff-valwrap';
    const textInput=document.createElement('input');textInput.type='text';textInput.placeholder='Текст...';
    textInput.className='ed-eff-text';
    const numInput=document.createElement('input');numInput.type='number';numInput.step='1';numInput.placeholder='Число';
    numInput.className='ed-eff-num';
    const getStatInfo=()=>{const sc=schema.find(s=>s.category===catSel.value),st=sc?.stats.find(s=>statNameOf(s)===statSel.value);return{type:normalizeStatItem(st||'').type};};
    const rebuildOpts=cat=>{
      statSel.innerHTML='';
      const sc=schema.find(s=>s.category===cat);
      (sc?.stats||[]).forEach(s=>{const nm=statNameOf(s),opt=document.createElement('option');opt.value=nm;opt.textContent=nm;if(eff.stat===nm)opt.selected=true;statSel.appendChild(opt);});
      updateVC();};
    const updateVC=()=>{
      const{type}=getStatInfo();
      textInput.value=eff.text||'';
      numInput.value=Number.isFinite(Number(eff.value??''))?String(eff.value??''):'';
      if(type==='text'){textInput.style.display='';numInput.style.display='none';}
      else if(type==='number'||type==='flag'){textInput.style.display='none';numInput.style.display='';}
      else{textInput.style.display='';numInput.style.display='';}
      valWrap.classList.toggle('ed-single-num',type==='number'||type==='flag');};
    const updEff=()=>{
      const{type}=getStatInfo(),rt=textInput.value.trim(),rn=numInput.value.trim(),pn=rn===''?NaN:Number(rn);
      conn.consequences[i]={category:catSel.value,stat:statSel.value,varId:varIdOf(schema,catSel.value,statSel.value),value:(type==='text'||!Number.isFinite(pn))?0:pn,text:(type==='number'||type==='flag')?'':rt};
      conn.label2=buildLabel2FromConsequences(conn.consequences);
      _effHeavy();};
    catSel.onchange=()=>{rebuildOpts(catSel.value);updEff();};
    statSel.onchange=()=>{updateVC();updEff();};
    textInput.oninput=updEff;numInput.oninput=updEff;
    rebuildOpts(eff.category||schema[0]?.category);
    valWrap.appendChild(textInput);valWrap.appendChild(numInput);
    const delBtn=document.createElement('button');
    delBtn.textContent='✕';delBtn.className='ed-del-sm';
    delBtn.onclick=()=>{conn.consequences.splice(i,1);conn.label2=buildLabel2FromConsequences(conn.consequences);renderConsequencesEditor(conn);emitModelChange();commitHistory('Удалить эффект');};
    row.appendChild(catSel);row.appendChild(statSel);row.appendChild(valWrap);row.appendChild(delBtn);list.appendChild(row);
    const pn=numInput.value.trim()===''?NaN:Number(numInput.value.trim());
    conn.consequences[i].value=(getStatInfo().type==='text'||!Number.isFinite(pn))?0:pn;});}
export function positionConnEditor(){
  if(nodeEditor.style.display==='none'){connEditor.style.top='80px';return;}
  connEditor.style.top=Math.min(nodeEditor.getBoundingClientRect().bottom+12,window.innerHeight-200)+'px';}
export function renderReqEditor(entity,listId){
  const list=$(listId);list.innerHTML='';
  // Узел данных отличаем от связи по наличию chapter (класс Node — src/model/entities.js)
  const tc=entity.chapter!==undefined?entity.chapter:(getNode(entity.to)?.chapter);
  const schema=getStatSchemaForChapter(tc);
  if(!entity.requirements)entity.requirements=[];
  // Debounce тяжёлой части при вводе значений требований
  const _reqHeavy=()=>scheduleModelCommit('Редактирование требования');
  entity.requirements.forEach((req,i)=>{
    const row=document.createElement('div');row.className='ed-req-row';
    const joinSel=document.createElement('select');
    joinSel.className='ed-req-sel ed-req-join';
    [{val:'and',text:'И'},{val:'or',text:'ИЛИ'}].forEach(op=>{
      const opt=document.createElement('option');opt.value=op.val;opt.textContent=op.text;
      if((req.joinOp||'and')===op.val)opt.selected=true;joinSel.appendChild(opt);});
    if(i===0){joinSel.disabled=true;joinSel.style.opacity='0.4';joinSel.title='Первое требование — без связки';}
    const catSel=document.createElement('select');catSel.className='ed-req-sel';
    schema.forEach(cat=>{const opt=document.createElement('option');opt.value=cat.category;opt.textContent=cat.category;if(req.category===cat.category)opt.selected=true;catSel.appendChild(opt);});
    const statSel=document.createElement('select');statSel.className='ed-req-sel';
    const opSel=document.createElement('select');opSel.className='ed-req-sel ed-req-op';
    [{val:'>=',text:'≥'},{val:'<=',text:'≤'},{val:'>',text:'>'},{val:'<',text:'<'},{val:'=',text:'='},{val:'!=',text:'≠'}].forEach(op=>{
      const opt=document.createElement('option');opt.value=op.val;opt.textContent=op.text;if(reqNumOp(req)===op.val)opt.selected=true;opSel.appendChild(opt);});
    // Проблемы8: у текста только «=»/«≠» — отдельный селект
    const txtOpSel=document.createElement('select');txtOpSel.className='ed-req-sel ed-req-op ed-req-txtop';
    [{val:'==',text:'='},{val:'!=',text:'≠'}].forEach(op=>{
      const opt=document.createElement('option');opt.value=op.val;opt.textContent=op.text;const cur=reqTextOp(req);if(cur===op.val||(op.val==='=='&&cur==='=')||(op.val==='!='&&cur==='≠'))opt.selected=true;txtOpSel.appendChild(opt);});
    // Внутренняя связка между числовой и текстовой частью (тип «текст и число»)
    const txtJoinSel=document.createElement('select');txtJoinSel.className='ed-req-sel ed-req-txtjoin';
    [{val:'and',text:'И'},{val:'or',text:'ИЛИ'}].forEach(op=>{
      const opt=document.createElement('option');opt.value=op.val;opt.textContent=op.text;if(reqTextJoin(req)===op.val)opt.selected=true;txtJoinSel.appendChild(opt);});
    const valWrap=document.createElement('div');valWrap.className='ed-req-valwrap';
    const numInp=document.createElement('input');numInp.type='number';numInp.step='1';numInp.className='ed-req-num';numInp.placeholder='—';
    // П7: пустое значение допустимо и означает «число не учитывается»
    numInp.value=(req.value!==undefined&&req.value!==null&&req.value!=='')?req.value:'';
    const textInp=document.createElement('input');textInp.type='text';textInp.placeholder='Текст...';
    textInp.className='ed-req-text';
    textInp.value=req.text||'';
    // П1: подсказки по существующим второстепенным эффектам, но со свободным вводом
    const dl=document.createElement('datalist');
    dl.id='req-eff-dl-'+(++_effTextSeq);
    textInp.setAttribute('list',dl.id);
    const refreshDatalist=()=>{
      dl.innerHTML='';
      collectEffectTexts(catSel.value,statSel.value).forEach(txt=>{
        const opt=document.createElement('option');opt.value=txt;dl.appendChild(opt);});};
    const updateVis=()=>{
      const type=getStatTypeFromSchema(catSel.value,statSel.value,schema);
      const isNum=type==='number'||type==='flag',isTxt=type==='text',isBoth=!isNum&&!isTxt;
      numInp.style.display=isNum||isBoth?'':'none';
      opSel.style.display=isNum||isBoth?'':'none';
      textInp.style.display=isTxt||isBoth?'':'none';
      txtOpSel.style.display=isTxt||isBoth?'':'none';
      txtJoinSel.style.display=isBoth?'':'none';
      valWrap.classList.toggle('ed-single-num',isNum);
      valWrap.classList.toggle('ed-single-txt',isTxt);};
    const rebuildS=()=>{
      statSel.innerHTML='';
      (schema.find(s=>s.category===catSel.value)?.stats||[]).forEach(s=>{const sn=statNameOf(s),opt=document.createElement('option');opt.value=sn;opt.textContent=sn;if(req.stat===sn)opt.selected=true;statSel.appendChild(opt);});
      updateVis();refreshDatalist();};
    const upReq=()=>{
      const type=getStatTypeFromSchema(catSel.value,statSel.value,schema);
      // П7: пустой ввод числа сохраняется как '' — компилятор его игнорирует
      const numVal=numInp.value.trim()===''?'':Number(numInp.value);
      entity.requirements[i]={category:catSel.value,stat:statSel.value,varId:varIdOf(schema,catSel.value,statSel.value),type,joinOp:joinSel.value,operator:opSel.value,textOp:txtOpSel.value,textJoin:txtJoinSel.value,value:type==='text'?'':numVal,text:(type==='number'||type==='flag')?'':textInp.value||''};
      _reqHeavy();};
    catSel.onchange=()=>{rebuildS();upReq();};statSel.onchange=()=>{updateVis();upReq();};opSel.onchange=upReq;txtOpSel.onchange=upReq;txtJoinSel.onchange=upReq;numInp.oninput=upReq;textInp.oninput=upReq;joinSel.onchange=upReq;
    rebuildS();
    const delBtn=document.createElement('button');delBtn.textContent='✕';delBtn.className='ed-del-sm';
    delBtn.onclick=()=>{entity.requirements.splice(i,1);renderReqEditor(entity,listId);emitModelChange();commitHistory('Удалить требование');};
    valWrap.appendChild(numInp);valWrap.appendChild(txtJoinSel);valWrap.appendChild(txtOpSel);valWrap.appendChild(textInp);valWrap.appendChild(dl);
    row.appendChild(joinSel);row.appendChild(catSel);row.appendChild(statSel);row.appendChild(opSel);row.appendChild(valWrap);row.appendChild(delBtn);list.appendChild(row);});}
$('add-node-req').onclick=()=>{
  if(!S.currentEditingNode)return;
  if(!S.currentEditingNode.requirements)S.currentEditingNode.requirements=[];
  const schema=getStatSchemaForChapter(S.currentEditingNode.chapter);
  const fc=schema[0],fs=fc?.stats?.[0];
  S.currentEditingNode.requirements.push({category:fc?.category||'',stat:statNameOf(fs||''),type:'both',joinOp:'and',value:'',operator:'>=',textOp:'==',textJoin:'and',text:''});
  renderReqEditor(S.currentEditingNode,'node-req-list');emitModelChange();
  commitHistory('Добавить требование');};
$('add-conn-req').onclick=()=>{
  if(!S.currentEditingConn)return;
  if(!S.currentEditingConn.requirements)S.currentEditingConn.requirements=[];
  const schema=getStatSchemaForChapter(getNode(S.currentEditingConn.to)?.chapter);
  const fc=schema[0],fs=fc?.stats?.[0];
  S.currentEditingConn.requirements.push({category:fc?.category||'',stat:statNameOf(fs||''),type:'both',joinOp:'and',value:'',operator:'>=',textOp:'==',textJoin:'and',text:''});
  renderReqEditor(S.currentEditingConn,'conn-req-list');emitModelChange();
  commitHistory('Добавить требование');};
$('delete-node').onclick=()=>{if(S.currentEditingNode)deleteNodeConfirm(S.currentEditingNode);};
$('delete-conn').onclick=async()=>{
  if(!S.currentEditingConn||!await showConfirm(t('confirmDeleteConn'),{okText:t('deleteWord'),danger:true}))return;
  if(!S.currentEditingConn)return; // диалог мог пережить смену выбора
  S.connections=S.connections.filter(c=>c.id!==S.currentEditingConn.id);
  S.currentEditingConn=null;
  connEditor.style.display='none';emitModelChange();
  commitHistory('Удалить связь');};
$('close-editor').onclick=()=>{nodeEditor.style.display='none';connEditor.style.display='none';clearHighlight();};
$('close-conn').onclick=()=>{connEditor.style.display='none';};
$('add-stat-effect').onclick=()=>{
  if(!S.currentEditingConn)return;
  if(!S.currentEditingConn.consequences)S.currentEditingConn.consequences=[];
  const fc=getStatSchemaForChapter(getNode(S.currentEditingConn.to)?.chapter).find(c=>c.stats.length);
  if(!fc)return alert(t('noSchemaAlert'));
  const fstat=fc.stats[0]?normalizeStatItem(fc.stats[0]):null;
  const iv=fstat&&fstat.initial?fstat.initial:{value:0,text:''};
  S.currentEditingConn.consequences.push({category:fc.category,stat:statNameOf(fstat||{name:''}),value:iv.value||0,text:iv.text||''});
  renderConsequencesEditor(S.currentEditingConn);emitModelChange();
  commitHistory('Добавить эффект');};
/* ===== Оптимизация ввода: во время печати меняется только модель + текст в SVG.
   Тяжёлое (снимок истории + layout + пересчёт путей) выполняется после паузы ввода
   единым debounce-планировщиком scheduleModelCommit (src/ui/history.js) или по blur. ===== */
function softUpdateNodeText(node){
  // Мгновенный отклик: обновляем строки заголовка в существующем SVG без layout;
  // полный autoLayout выполнится после debounce-паузы
  const g=viewport.querySelector(`g.node-group[data-node-id="${node.id}"]`);
  if(!g)return;
  const titleEls=g.querySelectorAll('text[font-size="15.5"]');
  if(!titleEls.length)return;
  const lines=getWrappedLines(node.title,28);
  for(let i=0;i<titleEls.length;i++)titleEls[i].textContent=lines[i]||'';}
function softUpdateConnLabel(conn){
  const g=viewport.querySelector(`.conn-ui-group[data-conn-id="${CSS.escape(String(conn.id))}"]`);
  if(!g)return;
  const t=g.querySelector('text[font-weight="bold"][font-size="13"]');
  if(t)t.textContent=conn.label1;}
function autoSaveNode(){
  if(!S.currentEditingNode)return;
  S.currentEditingNode.title=$('node-title').value;
  S.currentEditingNode.description=$('node-desc').value;
  S.currentEditingNode.chapter=$('node-chapter').value;
  S.currentEditingNode.sp=$('node-sp').checked;
  softUpdateNodeText(S.currentEditingNode);
  scheduleModelCommit('Редактирование блока');}
function autoSaveSp(){
  if(!S.currentEditingNode)return;
  S.currentEditingNode.sp=$('node-sp').checked;
  commitHistory('Второстепенное событие',{coalesce:false});
  S._suppressNavReset=true;emitModelChange();S._suppressNavReset=false;}
function autoSaveConn(){
  if(!S.currentEditingConn)return;
  S.currentEditingConn.label1=$('conn-label1').value;
  softUpdateConnLabel(S.currentEditingConn);
  scheduleModelCommit('Редактирование связи');}
$('node-title').addEventListener('input',autoSaveNode);$('node-desc').addEventListener('input',autoSaveNode);
$('node-chapter').addEventListener('input',autoSaveNode);$('conn-label1').addEventListener('input',autoSaveConn);
$('node-title').addEventListener('blur',flushPendingSaves);$('node-desc').addEventListener('blur',flushPendingSaves);
$('node-chapter').addEventListener('blur',flushPendingSaves);$('conn-label1').addEventListener('blur',flushPendingSaves);
$('node-sp').addEventListener('change',autoSaveSp);
export function moveFocusNext(){
  const editors=[nodeEditor,connEditor].filter(p=>p.style.display!=='none');
  const fields=[];
  editors.forEach(p=>p.querySelectorAll('input,textarea,select').forEach(f=>fields.push(f)));
  if(!fields.length)return;
  const i=fields.indexOf(document.activeElement);
  const next=fields[(i+1)%fields.length];
  if(next)next.focus();}
