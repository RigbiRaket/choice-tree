// src/ui/settings.js — редактор схемы статов по главам (этап 1.3)
import {S,getChapterList} from '../state.js';
import {t} from '../i18n/ru.js';
import {normalizeStatItem,getStatSchemaForChapter,rebuildInitialStats,ensureVarIds,applyVariableRenames} from '../model/schema.js';
import {emitModelChange} from '../model/events.js';
import {$,settingsEditor} from './dom.js';
import {commitHistory} from './history.js';

import {showDialog} from '../core/ui.js';

export function openSettingsEditor(){renderSettingsEditor();settingsEditor.style.display='block';}
export function closeSettingsEditor(){settingsEditor.style.display='none';}
// DOM-строители подняты на уровень модуля, чтобы picker существующих эффектов (П2)
// мог дозаполнять живой редактор без разрушающего перерендера.
// Все переменные всех глав для операндов формул (Проблемы9 задача 1):
// пункт = «Категория · Имя», value = varId. Собственная строка исключается по varId.
function collectAllVariables(){
  const out=[];
  Object.values(S.chapterSettings||{}).forEach(cs=>(cs.categories||[]).forEach(cat=>{
    const cn=(cat.category||'').trim();
    if(!cn)return;
    (cat.stats||[]).map(normalizeStatItem).forEach(st=>{
      const nm=(st.name||'').trim();
      if(!nm||!st.id)return;
      out.push({varId:st.id,category:cn,stat:nm});});}));
  return out;}
function addStatRow(catWrap,stat={name:'',type:'both'}){
    const row=document.createElement('div');
    row.className='st-stat-row';
    if(stat.id)row.dataset.varId=stat.id; // id переменной (5.2) переживает пересборку DOM
    const nameInput=document.createElement('input');
    nameInput.type='text';nameInput.placeholder=t('statPlaceholder');
    nameInput.value=stat.name||'';
    nameInput.className='st-inp st-inp-name';
    const _init=(stat.initial&&typeof stat.initial==='object')?stat.initial:{value:0,text:''};
    const modeSelect=document.createElement('select');
    // [v,txt] — не [v,t]: не затенять словарную функцию t()
    modeSelect.innerHTML=[['text',t('typeText')],['number',t('typeNumber')],['both',t('typeBoth')],['flag',t('typeFlag')]].map(([v,txt])=>`<option value="${v}">${txt}</option>`).join('');
    modeSelect.value=stat.type||'both';
    modeSelect.className='st-sel';
    const initGroup=document.createElement('div');
    initGroup.className='st-init-group';
    const initLabel=document.createElement('label');
    initLabel.className='st-init-label';
    initLabel.textContent=t('initialValue');
    const initText=document.createElement('input');
    initText.type='text';initText.placeholder=t('typeText');
    initText.value=_init.text||'';
    initText.className='st-inp st-init-text';
    const initNum=document.createElement('input');
    initNum.type='number';initNum.step='1';initNum.placeholder=t('typeNumber');
    initNum.value=(_init.value!==undefined&&_init.value!=='')?String(_init.value):'0';
    initNum.className='st-inp st-init-num';
    const initFlag=document.createElement('input');
    initFlag.type='checkbox';initFlag.className='st-init-flag';
    initFlag.checked=Number(_init.value)===1;
    // Производное значение (Проблемы9 задача 1): режим «Ручное / Продолжение / Формула»
    const _derived=(stat.derived&&typeof stat.derived==='object')?stat.derived:null;
    const modeInit=document.createElement('select');
    modeInit.className='st-sel st-init-mode';
    modeInit.title=t('initModeTitle');
    modeInit.innerHTML=[['manual',t('initModeManual')],['continue',t('initModeContinue')],['formula',t('initModeFormula')]].map(([v,txt])=>`<option value="${v}">${txt}</option>`).join('');
    modeInit.value=_derived?(_derived.op==='continue'?'continue':'formula'):'manual';
    const drvGroup=document.createElement('div');
    drvGroup.className='st-drv-group';
    const opSelect=document.createElement('select');
    opSelect.className='st-sel st-drv-op';
    opSelect.innerHTML=[['sum',t('opSum')],['sub',t('opSub')],['mul',t('opMul')],['div',t('opDiv')]].map(([v,txt])=>`<option value="${v}">${txt}</option>`).join('');
    opSelect.value=_derived&&_derived.op!=='continue'?_derived.op:'sum';
    const opHost=document.createElement('div');
    opHost.className='st-drv-operands';
    const addOperandSel=sel=>{
      const vars=collectAllVariables().filter(v=>v.varId!==row.dataset.varId);
      const s=document.createElement('select');
      s.className='st-sel st-drv-operand';
      s.innerHTML=`<option value="">${t('operandPlaceholder')}</option>`+vars.map(v=>`<option value="${v.varId}">${v.category} · ${v.stat}</option>`).join('');
      if(sel&&sel.varId)s.value=sel.varId;
      opHost.appendChild(s);
      return s;};
    const addOpBtn=document.createElement('button');
    addOpBtn.textContent=t('addOperand');
    addOpBtn.className='st-add-stat st-drv-add';
    addOpBtn.onclick=()=>addOperandSel();
    (_derived?.operands||[]).forEach(o=>addOperandSel(o));
    drvGroup.appendChild(opSelect);drvGroup.appendChild(opHost);drvGroup.appendChild(addOpBtn);
    const updateInitVis=()=>{
      const m=modeSelect.value,im=modeInit.value;
      const manual=im==='manual';
      initText.style.display=manual&&(m==='text'||m==='both')?'':'none';
      initNum.style.display=manual&&(m==='number'||m==='both')?'':'none';
      initFlag.style.display=manual&&m==='flag'?'':'none';
      drvGroup.style.display=manual?'none':'flex';
      opSelect.style.display=im==='formula'?'':'none';
      addOpBtn.style.display=im==='formula'?'':'none';
      // Продолжение — один операнд: лишние прячем, недостающий добавляем
      if(im==='continue'){
        if(!opHost.children.length)addOperandSel();
        [...opHost.children].forEach((el,i)=>{el.style.display=i===0?'':'none';});}
      else if(im==='formula'){
        if(!opHost.children.length){addOperandSel();addOperandSel();}
        [...opHost.children].forEach(el=>{el.style.display='';});}};
    modeSelect.onchange=updateInitVis;
    modeInit.onchange=updateInitVis;
    updateInitVis();
    const delBtn=document.createElement('button');
    delBtn.textContent='✕';delBtn.className='st-del-btn';
    delBtn.onclick=()=>row.remove();
    initGroup.appendChild(initLabel);initGroup.appendChild(modeInit);initGroup.appendChild(initText);initGroup.appendChild(initNum);initGroup.appendChild(initFlag);initGroup.appendChild(drvGroup);
    row.appendChild(nameInput);row.appendChild(modeSelect);row.appendChild(initGroup);row.appendChild(delBtn);
    catWrap.appendChild(row);
    return row;}
// Найти живой блок категории в редакторе по имени; null если нет.
function findCategoryWrap(name){
  for(const w of document.querySelectorAll('#settings-schema-list .st-cat-wrap')){
    if((w.querySelector('.st-cat-input')?.value.trim()||'')===name)return w;}
  return null;}
function addCategoryBlock(cat={category:'',stats:[]}){
    const list=$('settings-schema-list');
    const wrap=document.createElement('div');
    wrap.className='st-cat-wrap';
    const head=document.createElement('div');
    head.className='st-cat-head';
    const catInput=document.createElement('input');
    catInput.type='text';catInput.placeholder=t('catPlaceholder');
    catInput.value=cat.category||'';
    catInput.className='st-inp st-cat-input';
    const addStatBtn=document.createElement('button');
    addStatBtn.textContent=t('addSecondaryEffect');
    addStatBtn.className='st-add-stat';
    const delCatBtn=document.createElement('button');
    delCatBtn.textContent=t('deleteWord');delCatBtn.className='st-del-cat';
    const statsHost=document.createElement('div');statsHost.className='st-stats-host';
    addStatBtn.onclick=()=>addStatRow(statsHost);delCatBtn.onclick=()=>wrap.remove();
    const onceOffLabel=document.createElement('label');
    onceOffLabel.className='st-onceoff';
    const onceOffCheck=document.createElement('input');onceOffCheck.type='checkbox';onceOffCheck.className='cat-once-off';onceOffCheck.checked=cat.onceOff||false;
    onceOffLabel.appendChild(onceOffCheck);onceOffLabel.appendChild(document.createTextNode(t('onceOff')));
    head.appendChild(catInput);head.appendChild(onceOffLabel);head.appendChild(addStatBtn);head.appendChild(delCatBtn);
    wrap.appendChild(head);wrap.appendChild(statsHost);
    (cat.stats||[]).map(normalizeStatItem).forEach(s=>addStatRow(statsHost,s));
    list.appendChild(wrap);
    return wrap;}
export function renderSettingsEditor(){
  const chSel=$('settings-chapter'),list=$('settings-schema-list');
  const chapters=getChapterList(),current=chSel.value||chapters[0];
  chSel.innerHTML=chapters.map(ch=>`<option value="${ch}">${ch}</option>`).join('');
  chSel.value=chapters.includes(current)?current:(chapters[0]);
  const sel=chSel.value,customSchema=getStatSchemaForChapter(sel),toShow=customSchema.length?customSchema:[];
  list.innerHTML='';
  toShow.forEach(cat=>addCategoryBlock(cat));
  chSel.onchange=renderSettingsEditor;
  $('add-settings-category').onclick=()=>addCategoryBlock();
  $('settings-pick-effects').onclick=openPickEffects;
  $('save-settings').onclick=saveSettingsEditor;}
// П2: все существующие «основные эффекты» (категории) с их «второстепенными
// эффектами» (статами) из всех глав — источник для выбора. Одноимённые категории
// из разных глав объединяются, статы дедуплицируются по имени.
function collectExistingEffects(){
  const byCat=new Map();
  Object.values(S.chapterSettings||{}).forEach(cs=>(cs.categories||[]).forEach(cat=>{
    const cn=(cat.category||'').trim();
    if(!cn)return;
    if(!byCat.has(cn))byCat.set(cn,{category:cn,onceOff:!!cat.onceOff,stats:[],_seen:new Set()});
    const rec=byCat.get(cn);
    (cat.stats||[]).map(normalizeStatItem).forEach(st=>{
      const nm=(st.name||'').trim();
      const key=nm||'∅';
      if(rec._seen.has(key))return;
      rec._seen.add(key);rec.stats.push(st);});}));
  return [...byCat.values()];}
function openPickEffects(){
  const cats=collectExistingEffects();
  const content=document.createElement('div');
  content.className='pick-eff-list';
  if(!cats.length){
    const m=document.createElement('div');m.textContent=t('pickEffNone');m.style.cssText='font-size:13px;color:#666';
    content.appendChild(m);}
  const checks=[];
  cats.forEach((c,i)=>{
    const row=document.createElement('label');
    row.className='pick-eff-row';
    const cb=document.createElement('input');cb.type='checkbox';cb.dataset.idx=String(i);
    const span=document.createElement('span');
    span.textContent=c.category+' — '+c.stats.map(s=>s.name||'∅').join(', ');
    row.appendChild(cb);row.appendChild(span);
    content.appendChild(row);checks.push(cb);});
  showDialog({
    title:t('pickEffTitle'),
    content,
    buttons:[
      {text:t('cancelWord'),value:false,cancel:true},
      {text:t('pickEffAdd'),value:true,kind:'primary',onClick:()=>{
        checks.filter(cb=>cb.checked).forEach(cb=>{
          const c=cats[Number(cb.dataset.idx)];
          const existing=findCategoryWrap(c.category);
          if(existing){
            // Одноимённая категория — доклеиваем недостающие второстепенные эффекты
            const host=existing.querySelector('.st-stats-host');
            const have=new Set([...host.querySelectorAll('.st-inp-name')].map(n=>n.value.trim()));
            c.stats.forEach(st=>{if(!have.has((st.name||'').trim()))addStatRow(host,st);});}
          else {
            // Новая категория с теми же второстепенными эффектами и значениями
            addCategoryBlock({category:c.category,onceOff:c.onceOff,stats:c.stats});}});
        return true;}},
    ]});}
export function saveSettingsEditor(){
  const chapter=$('settings-chapter').value;
  const oldCats=getStatSchemaForChapter(chapter); // до правки — для applyVariableRenames
  const schema=[...document.querySelectorAll('#settings-schema-list >div')].map(block=>{
    const inputs=[...block.querySelectorAll('input')];
    const category=inputs[0]?.value.trim()||'';
    const onceOff=block.querySelector('.cat-once-off')?.checked||false;
    const statsHost=block.querySelector('.st-stats-host');
    const stats=[];
    if (statsHost)     statsHost.querySelectorAll('div.st-stat-row').forEach(row=>{
      const ri=[...row.querySelectorAll('input')],rs=[...row.querySelectorAll('select')];
      if (!rs.length)return;
      const type=rs[0]?.value||'number';
      const rawText=(ri[1]?.value||'').trim();
      const rawNum=(ri[2]?.value||'').trim();
      const flagOn=row.querySelector('.st-init-flag')?.checked||false;
      let iv=0;if(rawNum!==''&&!isNaN(Number(rawNum)))iv=Number(rawNum);
      const initial=type==='text'?{value:0,text:rawText}
        :type==='flag'?{value:flagOn?1:0,text:''}
        :{value:iv,text:type==='number'?'':rawText};
      const st={name:(ri[0]?.value||'').trim()||'',type,initial};
      if(row.dataset.varId)st.id=row.dataset.varId;
      // Производное значение (Проблемы9 задача 1): continue — один операнд,
      // формула — все выбранные; операнды с varId + денормализованными category/stat
      const initMode=row.querySelector('.st-init-mode')?.value||'manual';
      if(initMode!=='manual'){
        const allVars=collectAllVariables();
        const sels=[...row.querySelectorAll('.st-drv-operand')];
        const chosen=(initMode==='continue'?sels.slice(0,1):sels)
          .map(s=>allVars.find(v=>v.varId===s.value))
          .filter(Boolean)
          .map(v=>({varId:v.varId,category:v.category,stat:v.stat}));
        if(chosen.length)st.derived={
          op:initMode==='continue'?'continue':(row.querySelector('.st-drv-op')?.value||'sum'),
          operands:chosen};}
      stats.push(st);});
    return {category,onceOff,stats};}).filter(c=>c.category);
  ensureVarIds(schema); // новые переменные получают стабильные id (5.2)
  if (schema.length)S.chapterSettings[chapter]={categories:schema};
  else delete S.chapterSettings[chapter];
  // Переименованные переменные тянут за собой все ссылки требований/эффектов
  applyVariableRenames(oldCats,schema);
  rebuildInitialStats();
  emitModelChange();
  commitHistory('Настройки критериев');
  closeSettingsEditor();}
$('open-settings').onclick=openSettingsEditor;
$('close-settings').onclick=closeSettingsEditor;
$('settings-chapter').onchange=renderSettingsEditor;
