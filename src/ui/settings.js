// src/ui/settings.js — редактор схемы статов по главам (этап 1.3)
import {S,getChapterList} from '../state.js';
import {t} from '../i18n/ru.js';
import {normalizeStatItem,getStatSchemaForChapter,rebuildInitialStats,ensureVarIds,applyVariableRenames} from '../model/schema.js';
import {emitModelChange} from '../model/events.js';
import {$,settingsEditor} from './dom.js';
import {commitHistory} from './history.js';
import {getChapterColorsByIndex} from './palette.js';

import {showDialog} from '../core/ui.js';
import {createIcon,setIconText,setIconTooltip} from './icons.js';
import {setUtilityPanelOpen} from './panellayout.js';

export function openSettingsEditor(){renderSettingsEditor();return setUtilityPanelOpen('settings-editor',true);}
export function closeSettingsEditor(){return setUtilityPanelOpen('settings-editor',false);}
// DOM-строители подняты на уровень модуля, чтобы picker существующих эффектов (П2)
// мог дозаполнять живой редактор без разрушающего перерендера.
// Все переменные всех глав для операндов формул (Проблемы9 задача 1):
// пункт = «Категория · Имя», value = varId. Собственная строка исключается по varId.
function reachableSourceChapters(chapter){
  const nodeById=new Map(S.nodes.map(n=>[n.id,n])),incoming=new Map();
  S.connections.forEach(c=>{if(!incoming.has(c.to))incoming.set(c.to,[]);incoming.get(c.to).push(c.from);});
  const queue=S.nodes.filter(n=>n.chapter===chapter).map(n=>n.id),seen=new Set(queue),out=new Set();
  while(queue.length){const id=queue.shift();for(const from of incoming.get(id)||[]){if(seen.has(from))continue;seen.add(from);queue.push(from);const ch=nodeById.get(from)?.chapter;if(ch&&ch!==chapter)out.add(ch);}}
  return out;}
function canFollowName(chapter,category,stat){
  if(!category||!stat)return false;const allowed=reachableSourceChapters(chapter);
  for(const [ch,cs] of Object.entries(S.chapterSettings||{}))if(allowed.has(ch))for(const cat of cs.categories||[]){
    if((cat.category||'').trim()!==category)continue;
    if((cat.stats||[]).map(normalizeStatItem).some(st=>(st.name||'').trim()===stat))return true;}
  return false;}
function collectAllVariables(){
  const out=[];
  Object.entries(S.chapterSettings||{}).forEach(([chapter,cs])=>(cs.categories||[]).forEach(cat=>{
    const cn=(cat.category||'').trim();
    if(!cn)return;
    (cat.stats||[]).map(normalizeStatItem).forEach(st=>{
      const nm=(st.name||'').trim();
      if(!nm||!st.id)return;
      out.push({chapter,varId:st.id,category:cn,stat:nm});});}));
  return out;}
function getDerivedChapterList(){return [...new Set([...getChapterList(),...Object.keys(S.chapterSettings||{})])];}
function applyDerivedOptionColor(el,chapter,allCh=getDerivedChapterList()){
  if(!el||!chapter)return;
  const clr=getChapterColorsByIndex(chapter,allCh);
  el.dataset.chapter=chapter;
  // Нативный select Chromium/Edge сохраняет background/color у option/optgroup
  // в раскрытом списке: глава различима цветом ещё ДО выбора источника.
  el.style.backgroundColor=clr.bg;
  el.style.color=clr.nodeBorder||clr.border;
  el.style.fontWeight='700';}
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
    modeSelect.className='st-sel st-type-select';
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
    const initValues=document.createElement('div');
    initValues.className='st-init-values';
    initValues.appendChild(initText);initValues.appendChild(initNum);initValues.appendChild(initFlag);
    // Производное значение: каждый операнд сохраняет главу и стабильный varId.
    // Операторы формулы стоят МЕЖДУ операндами; legacy-op применяется ко всем промежуткам.
    const _derived=(stat.derived&&typeof stat.derived==='object')?stat.derived:null;
    const modeInit=document.createElement('select');
    modeInit.className='st-sel st-init-mode';
    modeInit.dataset.tooltip=t('initModeTitle');
    const currentChapter=$('settings-chapter').value,hasPast=reachableSourceChapters(currentChapter).size>0;
    const modeChoices=[['manual',t('initModeManual')]];
    if(hasPast||_derived)modeChoices.push(['follow',t('initModeFollow')],['continue',t('initModeContinue')],['formula',t('initModeFormula')]);
    modeInit.innerHTML=modeChoices.map(([v,txt])=>`<option value="${v}">${txt}</option>`).join('');
    modeInit.value=_derived?(_derived.op==='follow'?'follow':_derived.op==='continue'?'continue':'formula'):'manual';
    const drvGroup=document.createElement('div');
    drvGroup.className='st-drv-group';
    const opHost=document.createElement('div');
    opHost.className='st-drv-operands';
    const opChoices=[['sum',t('opSum')],['sub',t('opSub')],['mul',t('opMul')],['div',t('opDiv')]];
    const eligibleVars=()=>collectAllVariables().filter(v=>v.varId!==row.dataset.varId&&v.chapter!==$('settings-chapter').value);
    const normalizeOperandTerms=()=>{
      const terms=[...opHost.querySelectorAll('.st-drv-term')];
      terms.forEach((term,i)=>{
        let op=term.querySelector('.st-drv-op');
        if(i===0){op?.remove();}
        else if(!op){
          op=document.createElement('select');op.className='st-sel st-drv-op';
          op.innerHTML=opChoices.map(([v,txt])=>`<option value="${v}">${txt}</option>`).join('');
          term.insertBefore(op,term.firstChild);}
        const remove=term.querySelector('.st-drv-remove');
        if(remove)remove.disabled=modeInit.value==='formula'&&terms.length<=1;});};
    const addOperandSel=(sel,operator)=>{
      const term=document.createElement('span');term.className='st-drv-term';
      if(opHost.children.length){
        const op=document.createElement('select');op.className='st-sel st-drv-op';
        op.innerHTML=opChoices.map(([v,txt])=>`<option value="${v}">${txt}</option>`).join('');
        op.value=operator||(_derived&&_derived.op!=='continue'&&_derived.op!=='formula'?_derived.op:'sum');
        term.appendChild(op);}
      const s=document.createElement('select');s.className='st-sel st-drv-operand';
      const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=t('operandPlaceholder');s.appendChild(placeholder);
      const allDerivedCh=getDerivedChapterList(),byChapter=new Map();
      eligibleVars().forEach(v=>{if(!byChapter.has(v.chapter))byChapter.set(v.chapter,[]);byChapter.get(v.chapter).push(v);});
      byChapter.forEach((vars,chapter)=>{
        const group=document.createElement('optgroup');group.label=chapter;group.dataset.chapter=chapter;applyDerivedOptionColor(group,chapter,allDerivedCh);
        vars.forEach(v=>{const o=document.createElement('option');o.value=v.varId;o.textContent=`${v.chapter} · ${v.category} · ${v.stat}`;applyDerivedOptionColor(o,v.chapter,allDerivedCh);group.appendChild(o);});
        s.appendChild(group);});
      if(sel&&sel.varId)s.value=sel.varId;
      const sourceWrap=document.createElement('span');sourceWrap.className='st-drv-source-wrap';
      const sourceChapter=document.createElement('span');sourceChapter.className='st-drv-chapter';sourceChapter.hidden=true;
      const updateSourceChapterColor=()=>{
        const chapter=s.selectedOptions[0]?.dataset.chapter||'';
        sourceWrap.dataset.chapter=chapter;
        sourceWrap.classList.toggle('has-source',!!chapter);
        sourceChapter.hidden=!chapter;sourceChapter.textContent=chapter;sourceChapter.dataset.tooltip=chapter;
        if(!chapter){['--st-source-border','--st-source-bg','--st-source-accent'].forEach(k=>sourceWrap.style.removeProperty(k));return;}
        const allCh=getDerivedChapterList();
        const clr=getChapterColorsByIndex(chapter,allCh);
        sourceWrap.style.setProperty('--st-source-border',clr.border);
        sourceWrap.style.setProperty('--st-source-bg',clr.bg);
        sourceWrap.style.setProperty('--st-source-accent',clr.nodeBorder||clr.border);};
      s.addEventListener('change',updateSourceChapterColor);
      sourceWrap.appendChild(sourceChapter);sourceWrap.appendChild(s);updateSourceChapterColor();
      const remove=document.createElement('button');
      remove.type='button';remove.className='st-drv-remove icon-only';remove.appendChild(createIcon('delete'));setIconTooltip(remove,t('deleteWord'));
      remove.setAttribute('aria-label',t('deleteWord'));
      remove.onclick=()=>{
        if(modeInit.value==='formula'&&opHost.querySelectorAll('.st-drv-term').length<=1)return;
        term.remove();normalizeOperandTerms();};
      term.appendChild(sourceWrap);term.appendChild(remove);opHost.appendChild(term);normalizeOperandTerms();return s;};
    const addOpBtn=document.createElement('button');
    setIconText(addOpBtn,'formula',t('addOperand'));addOpBtn.className='st-add-stat st-drv-add';
    addOpBtn.onclick=()=>addOperandSel();
    (_derived?.operands||[]).forEach((o,i)=>addOperandSel(o,i?_derived?.operators?.[i-1]:null));
    drvGroup.appendChild(opHost);drvGroup.appendChild(addOpBtn);
    const updateInitVis=()=>{
      const m=modeSelect.value,im=modeInit.value;
      const manual=im==='manual';
      row.dataset.statType=m;
      row.dataset.initMode=im;
      initGroup.dataset.statType=m;
      initGroup.dataset.initMode=im;
      drvGroup.dataset.mode=im;
      initValues.hidden=!manual;
      initText.hidden=!(manual&&(m==='text'||m==='both'));
      initNum.hidden=!(manual&&(m==='number'||m==='both'));
      initFlag.hidden=!(manual&&m==='flag');
      drvGroup.hidden=manual||im==='follow';
      addOpBtn.hidden=im!=='formula';
      // Продолжение визуально показывает только один источник, но остальные
      // DOM-значения остаются до «Сохранить»: возврат в формулу их не теряет.
      if(im==='continue'){
        if(!opHost.children.length)addOperandSel();
        [...opHost.children].forEach((el,i)=>{el.hidden=i!==0;});}
      else if(im==='formula'){
        if(!opHost.children.length)addOperandSel();
        [...opHost.children].forEach(el=>{el.hidden=false;});}
      [...opHost.querySelectorAll('.st-drv-remove')].forEach(btn=>{btn.hidden=im!=='formula';});
      normalizeOperandTerms();};
    modeSelect.onchange=updateInitVis;
    modeInit.onchange=()=>{row.dataset.modeChosen='1';updateInitVis();};
    if(!stat.id&&!stat.name)nameInput.oninput=()=>{
      if(row.dataset.modeChosen)return;
      const category=row.closest('.st-cat-wrap')?.querySelector('.st-cat-input')?.value.trim()||'';
      modeInit.value=canFollowName($('settings-chapter').value,category,nameInput.value.trim())?'follow':'manual';updateInitVis();};
    row._addOperandSel=addOperandSel;row._updateInitVis=updateInitVis;
    updateInitVis();
    const delBtn=document.createElement('button');
    delBtn.appendChild(createIcon('delete'));delBtn.className='st-del-btn icon-only';setIconTooltip(delBtn,t('deleteWord'));
    delBtn.onclick=()=>row.remove();
    initGroup.appendChild(initLabel);initGroup.appendChild(modeInit);initGroup.appendChild(initValues);initGroup.appendChild(drvGroup);
    row.appendChild(nameInput);row.appendChild(modeSelect);row.appendChild(initGroup);row.appendChild(delBtn);
    catWrap.appendChild(row);
    return row;}
function setRowDerived(row,operands){
  const host=row.querySelector('.st-drv-operands');
  if(!host||!row._addOperandSel)return;
  host.innerHTML='';
  operands.forEach((o,i)=>row._addOperandSel(o,i?'sum':null));
  const mode=row.querySelector('.st-init-mode');
  if(mode)mode.value=operands.length>1?'formula':'continue';
  row._updateInitVis?.();}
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
    setIconText(addStatBtn,'effect',t('addSecondaryEffect'));
    addStatBtn.className='st-add-stat';
    const delCatBtn=document.createElement('button');
    setIconText(delCatBtn,'delete',t('deleteWord'));delCatBtn.className='st-del-cat';
    const secondarySection=document.createElement('section');secondarySection.className='st-secondary-section';
    const secondaryHead=document.createElement('div');secondaryHead.className='st-secondary-head';
    const secondaryTitle=document.createElement('h5');secondaryTitle.className='st-secondary-title';secondaryTitle.textContent=t('criteriaSecondaryEffectsSection');
    const statsHost=document.createElement('div');statsHost.className='st-stats-host';
    secondaryHead.appendChild(secondaryTitle);secondaryHead.appendChild(addStatBtn);secondarySection.appendChild(secondaryHead);secondarySection.appendChild(statsHost);
    addStatBtn.onclick=()=>addStatRow(statsHost);delCatBtn.onclick=()=>wrap.remove();
    const onceOffLabel=document.createElement('label');
    onceOffLabel.className='st-onceoff';
    const onceOffCheck=document.createElement('input');onceOffCheck.type='checkbox';onceOffCheck.className='cat-once-off';onceOffCheck.checked=cat.onceOff||false;
    onceOffLabel.appendChild(onceOffCheck);onceOffLabel.appendChild(document.createTextNode(t('onceOff')));
    head.appendChild(catInput);head.appendChild(onceOffLabel);head.appendChild(delCatBtn);
    wrap.appendChild(head);wrap.appendChild(secondarySection);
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
// Выбор существующих эффектов сохраняет происхождение по главам. Одноимённые
// категории и статы не схлопываются до подтверждения выбора: каждый источник
// остаётся отдельным операндом со своим varId.
function collectExistingEffects(){
  const current=$('settings-chapter').value;
  const out=[];
  Object.entries(S.chapterSettings||{}).forEach(([chapter,cs])=>{
    if(chapter===current)return;
    (cs.categories||[]).forEach(cat=>{
      const category=(cat.category||'').trim();if(!category)return;
      const stats=(cat.stats||[]).map(normalizeStatItem).filter(st=>(st.name||'').trim()&&st.id);
      if(stats.length)out.push({chapter,category,onceOff:!!cat.onceOff,stats});});});
  return out;}
function openPickEffects(){
  const cats=collectExistingEffects();
  const content=document.createElement('div');content.className='pick-eff-list';
  if(!cats.length){const m=document.createElement('div');m.textContent=t('pickEffNone');m.style.cssText='font-size:13px;color:#666';content.appendChild(m);}
  const checks=[];
  const allCh=[...new Set([...getChapterList(),...Object.keys(S.chapterSettings||{})])];
  cats.forEach((c,i)=>{
    const row=document.createElement('label');row.className='pick-eff-row';row.dataset.chapter=c.chapter;
    const clr=getChapterColorsByIndex(c.chapter,allCh);
    row.style.setProperty('--pick-eff-chapter-border',clr.border);
    row.style.setProperty('--pick-eff-chapter-bg',clr.bg);
    row.style.setProperty('--pick-eff-chapter-accent',clr.nodeBorder||clr.border);
    const cb=document.createElement('input');cb.type='checkbox';cb.dataset.idx=String(i);
    const chapter=document.createElement('span');chapter.className='pick-eff-chapter';chapter.textContent=c.chapter;
    const details=document.createElement('span');details.className='pick-eff-details';details.textContent=`${c.category} — ${c.stats.map(s=>s.name).join(', ')}`;
    row.appendChild(cb);row.appendChild(chapter);row.appendChild(details);content.appendChild(row);checks.push(cb);});
  showDialog({title:t('pickEffTitle'),content,buttons:[
    {text:t('cancelWord'),value:false,cancel:true},
    {text:t('pickEffAdd'),value:true,kind:'primary',onClick:()=>{
      const selected=checks.filter(cb=>cb.checked).map(cb=>cats[Number(cb.dataset.idx)]);
      const grouped=new Map();
      selected.forEach(c=>c.stats.forEach(st=>{
        const key=c.category+'\u0000'+st.name;
        if(!grouped.has(key))grouped.set(key,{category:c.category,onceOff:c.onceOff,template:st,operands:[]});
        const g=grouped.get(key);g.onceOff=g.onceOff||c.onceOff;
        g.operands.push({chapter:c.chapter,varId:st.id,category:c.category,stat:st.name});}));
      grouped.forEach(g=>{
        let wrap=findCategoryWrap(g.category);
        if(!wrap)wrap=addCategoryBlock({category:g.category,onceOff:g.onceOff,stats:[]});
        const host=wrap.querySelector('.st-stats-host');
        let target=[...host.querySelectorAll('.st-stat-row')].find(r=>(r.querySelector('.st-inp-name')?.value.trim()||'')===g.template.name);
        if(!target){const copy={...g.template,id:undefined,derived:undefined};target=addStatRow(host,copy);}
        setRowDerived(target,g.operands);});
      return true;}}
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
      // Производное значение: источник однозначно задаётся главой и varId;
      // оператор хранится для каждого промежутка между операндами.
      const initMode=row.querySelector('.st-init-mode')?.value||'manual';
      if(initMode==='follow')st.derived={op:'follow',operands:[]};
      else if(initMode!=='manual'){
        const allVars=collectAllVariables();
        const terms=[...row.querySelectorAll('.st-drv-term')];
        const used=initMode==='continue'?terms.slice(0,1):terms;
        const selected=used.map(term=>({v:allVars.find(v=>v.varId===term.querySelector('.st-drv-operand')?.value),operator:term.querySelector('.st-drv-op')?.value||'sum'})).filter(x=>x.v);
        const chosen=selected.map(({v})=>({chapter:v.chapter,varId:v.varId,category:v.category,stat:v.stat}));
        if(chosen.length){
          if(initMode==='continue')st.derived={op:'continue',operands:chosen};
          else st.derived={op:'formula',operators:selected.slice(1).map(x=>x.operator),operands:chosen};}}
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
