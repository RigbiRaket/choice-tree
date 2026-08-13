// src/ui/editors.js — редакторы блока и связи: достижения, эффекты, требования, автосохранение (этап 1.3)
import {S} from '../state.js';
import {showConfirm} from '../core/ui.js';
import {t,term} from '../i18n/ru.js';
import {getNode,getInConnsOrdered,getPathsToNode,getPathsToNodePrioritized,getPathHash} from '../model/livegraph.js';
import {normalizeStatItem,getStatSchemaForChapter,statNameOf,getStatTypeFromSchema,renameChapter} from '../model/schema.js';
import {reqNumOp,reqTextOp,reqTextJoin,getNextStats,compileDerived,statKey,legacyStatKey} from '../model/stats.js';
import {chooseExtremeEffectPath,chooseMatchingEffectPath,collectEffectTextSuggestions,getEffectPathValue} from '../model/pathfilters.js';
import {emitModelChange} from '../model/events.js';
import {$,nodeEditor,connEditor,viewport,getWrappedLines} from './dom.js';
import {commitHistory,beginModelCommit,scheduleModelCommit,flushPendingSaves} from './history.js';
import {clearHighlight,showPathVariants,activateSpecificPath} from './pathpanel.js';
import {buildFieldEditors} from './nodefields.js';
import {deleteNodeConfirm} from './nodeops.js';
import {createIcon,setIconText,setIconTooltip} from './icons.js';
import {requestPanelLayout,setInspectorIntent,setInspectorActive} from './panellayout.js';

let _nodeEffectsExpanded=false;
let _nodeEffectsNodeId=null;
let _nodeEffectsContext='';
let _nodeEffectsBeforeExpanded=false;
let _nodeEffectsFinalExpanded=true;
const _nodeEffectQueries=new Map();
const _nodeEffectCategoryTones=new Map();
function resetNodeEffectQueries(){_nodeEffectsContext='';_nodeEffectQueries.clear();_nodeEffectsBeforeExpanded=false;_nodeEffectsFinalExpanded=true;}
function resetNodeEffectCategoryTones(){_nodeEffectCategoryTones.clear();}
function effectCategoryTone(category){
  const key=String(category||'—').trim()||'—';
  if(!_nodeEffectCategoryTones.has(key))_nodeEffectCategoryTones.set(key,_nodeEffectCategoryTones.size%4+1);
  return _nodeEffectCategoryTones.get(key);}
function groupEffectsByCategory(items){
  const groups=[],byCategory=new Map();
  (items||[]).forEach(item=>{
    const category=String(item?.category||item?.ref?.category||'—').trim()||'—';
    if(!byCategory.has(category)){const group={category,items:[]};byCategory.set(category,group);groups.push(group);}
    byCategory.get(category).items.push(item);});
  return groups;}
function createEffectCategoryGroup(category){
  const tone=effectCategoryTone(category);
  const group=document.createElement('div');group.className=`node-effects-category node-effects-category-tone-${tone}`;group.dataset.category=category;group.dataset.categoryTone=String(tone);
  const title=document.createElement('h6');title.className='node-effects-category-title';title.textContent=category;
  const body=document.createElement('div');body.className='node-effects-category-body';
  group.appendChild(title);group.appendChild(body);
  return {group,body};}
function selectedIncomingForNode(node){
  const incoming=getInConnsOrdered(node.id);
  if(S.currentEditingConn&&S.currentEditingConn.to===node.id){
    const live=incoming.find(c=>c.id===S.currentEditingConn.id);
    if(live)return live;}
  return incoming[S._currentConnIdx]||incoming[0]||null;}
function effectModeLabel(st){
  const op=st.derived?.op;
  if(op==='follow')return t('nodeEffectsModeFollow');
  if(op==='continue')return t('nodeEffectsModeContinue');
  if(op)return t('nodeEffectsModeFormula');
  return t('nodeEffectsModeManual');}
function effectRef(chapter,category,raw){
  const st=normalizeStatItem(raw);
  return {chapter,category,stat:st.name,varId:st.id,type:st.type,derived:st.derived};}
function schemaRefsForChapter(chapter){
  const refs=[];
  getStatSchemaForChapter(chapter).forEach(cat=>(cat.stats||[]).forEach(raw=>refs.push(effectRef(chapter,cat.category,raw))));
  return refs;}
function pathChapterOrder(path,targetNode){
  const out=[],seen=new Set();
  const add=chapter=>{const ch=String(chapter||'').trim();if(ch&&!seen.has(ch)){seen.add(ch);out.push(ch);}};
  (path.steps||[]).forEach(step=>add(getNode(step.nodeId)?.chapter));
  add(targetNode?.chapter);
  return out;}
function formatEffectValue(ref,stats){
  const value=getEffectPathValue(stats,ref);
  if(ref.type==='text')return value.text||'—';
  if(ref.type==='flag')return value.number?t('nodeEffectsYes'):t('nodeEffectsNo');
  if(ref.type==='both')return value.text?`${value.text} · ${value.number}`:String(value.number);
  return String(value.number);}
function makeValueRow(ref,stats){
  return {ref,category:ref.category,name:ref.stat,fullName:`${ref.category} — ${ref.stat}`,value:formatEffectValue(ref,stats),mode:effectModeLabel(ref)};}
function appendInfoRow(host,row){
  const el=document.createElement('div');el.className='node-effects-row';
  const name=document.createElement('span');name.className='node-effects-name';name.textContent=row.name;name.dataset.tooltip=row.fullName||row.name;
  if(row.mode){const mode=document.createElement('small');mode.className='node-effects-mode';mode.textContent=row.mode;name.appendChild(mode);}
  const value=document.createElement('span');value.className='node-effects-value';value.textContent=row.value;value.dataset.tooltip=row.value;
  el.appendChild(name);el.appendChild(value);host.appendChild(el);}
function appendEffectsSection(panel,title,rows,{className=''}={}){
  const section=document.createElement('section');section.className='node-effects-section '+className;
  const heading=document.createElement('h4');heading.className='node-effects-heading';heading.textContent=title;section.appendChild(heading);
  if(!rows.length){const empty=document.createElement('div');empty.className='node-effects-empty';empty.textContent=t('nodeEffectsEmpty');section.appendChild(empty);}
  groupEffectsByCategory(rows).forEach(({category,items})=>{
    const {group,body}=createEffectCategoryGroup(category);
    items.forEach(row=>appendInfoRow(body,row));section.appendChild(group);});
  panel.appendChild(section);return section;}
function appendChapterRows(host,chapter,stats){
  const group=document.createElement('div');group.className='node-effects-chapter';
  const title=document.createElement('h5');title.className='node-effects-chapter-title';title.textContent=chapter;group.appendChild(title);
  const refs=schemaRefsForChapter(chapter);
  if(!refs.length){const empty=document.createElement('div');empty.className='node-effects-empty';empty.textContent=t('nodeEffectsEmpty');group.appendChild(empty);}
  groupEffectsByCategory(refs).forEach(({category,items})=>{
    const {group:categoryGroup,body}=createEffectCategoryGroup(category);
    items.forEach(ref=>appendInfoRow(body,makeValueRow(ref,stats)));group.appendChild(categoryGroup);});
  host.appendChild(group);}
function appendBeforeSection(panel,timeline){
  const section=document.createElement('section');section.className='node-effects-section node-effects-before';
  const toggle=document.createElement('button');toggle.type='button';toggle.className='node-effects-disclosure';
  setIconText(toggle,'effect',t('nodeEffectsBefore'));toggle.appendChild(createIcon(_nodeEffectsBeforeExpanded?'expand':'collapse','ui-icon node-effects-chevron'));toggle.setAttribute('aria-expanded',String(_nodeEffectsBeforeExpanded));
  const content=document.createElement('div');content.className='node-effects-before-content';content.hidden=!_nodeEffectsBeforeExpanded;
  if(!timeline.length){const empty=document.createElement('div');empty.className='node-effects-empty';empty.textContent=t('nodeEffectsEmpty');content.appendChild(empty);}
  timeline.forEach(item=>appendChapterRows(content,item.chapter,item.stats));
  toggle.onclick=()=>{_nodeEffectsBeforeExpanded=!_nodeEffectsBeforeExpanded;renderNodeEffectsPanel();};
  section.appendChild(toggle);section.appendChild(content);panel.appendChild(section);}
function selectedEffectRows(conn,node){
  const schema=getStatSchemaForChapter(node.chapter);
  return (conn.consequences||[]).map(e=>{
    const ref={chapter:node.chapter,category:e.category,stat:e.stat,varId:e.varId,type:getStatTypeFromSchema(e.category,e.stat,schema)};
    const parts=[];
    if(e.text!==undefined&&e.text!==null&&String(e.text).trim())parts.push(String(e.text).trim());
    if(ref.type!=='text'){
      const raw=e.value===undefined||e.value===null?'':String(e.value).trim();
      parts.push(String(raw===''?0:(Number.isFinite(Number(raw))?Number(raw):0)));}
    return{category:e.category,name:e.stat,fullName:`${e.category} — ${e.stat}`,value:parts.join(' · ')||'0'};});}
function replayBeforeTimeline(path,derived){
  let stats={...(S.initialStats||{})};
  const timeline=[],byChapter=new Map();
  const put=chapter=>{
    const ch=String(chapter||'').trim();if(!ch)return;
    const entry={chapter:ch,stats:{...stats}};
    if(byChapter.has(ch))timeline[byChapter.get(ch)]=entry;
    else{byChapter.set(ch,timeline.length);timeline.push(entry);}};
  const steps=path.steps||[];
  put(getNode(steps[0]?.nodeId)?.chapter);
  for(let i=0;i<Math.max(0,steps.length-1);i++){
    const prior=S.connById?.get(String(steps[i].connId))||S.connections.find(c=>String(c.id)===String(steps[i].connId));
    if(!prior)continue;
    stats=getNextStats(stats,prior.consequences,derived);
    put(getNode(prior.to)?.chapter);}
  return {stats,timeline};}
function makeNumberOperator(value='='){
  const select=document.createElement('select');select.className='node-effects-op';select.setAttribute('aria-label',t('nodeEffectsNumberOperator'));
  [{v:'>=',l:'≥'},{v:'<=',l:'≤'},{v:'>',l:'>'},{v:'<',l:'<'},{v:'=',l:'='},{v:'!=',l:'≠'}].forEach(o=>{const opt=document.createElement('option');opt.value=o.v;opt.textContent=o.l;if(o.v===value)opt.selected=true;select.appendChild(opt);});
  return select;}
function makeTextOperator(value='=='){
  const select=document.createElement('select');select.className='node-effects-op node-effects-text-op';select.setAttribute('aria-label',t('nodeEffectsTextOperator'));
  [{v:'==',l:'='},{v:'!=',l:'≠'}].forEach(o=>{const opt=document.createElement('option');opt.value=o.v;opt.textContent=o.l;if(o.v===value)opt.selected=true;select.appendChild(opt);});
  return select;}
function queryKey(ref){return ref.varId||`${ref.chapter}/${ref.category}/${ref.stat}`;}
function queryFor(ref){
  const key=queryKey(ref);
  if(!_nodeEffectQueries.has(key))_nodeEffectQueries.set(key,{numberOp:'=',numberValue:'',textOp:'==',textValue:'',status:''});
  return _nodeEffectQueries.get(key);}

function captureEffectInteractionView(source){
  const scroller=nodeEditor.querySelector('.inspector-body'),row=source?.closest?.('.node-effects-filter-row');
  if(!scroller)return null;
  const scrollerRect=scroller.getBoundingClientRect(),rowRect=row?.getBoundingClientRect();
  return{scrollTop:scroller.scrollTop,rowKey:row?.dataset.effectKey||row?.dataset.varId||'',rowOffset:rowRect?rowRect.top-scrollerRect.top:null,control:source?.dataset?.effectControl||source?.dataset?.effectAction||'',selectionStart:typeof source?.selectionStart==='number'?source.selectionStart:null,selectionEnd:typeof source?.selectionEnd==='number'?source.selectionEnd:null};
}
function restoreEffectInteractionView(view){
  if(!view)return;
  const restore=()=>{
    const scroller=nodeEditor.querySelector('.inspector-body');if(!scroller)return;
    let row=null;if(view.rowKey){try{row=nodeEditor.querySelector(`.node-effects-filter-row[data-effect-key="${CSS.escape(view.rowKey)}"],.node-effects-filter-row[data-var-id="${CSS.escape(view.rowKey)}"]`);}catch{}}
    if(row&&view.rowOffset!==null){const now=row.getBoundingClientRect().top-scroller.getBoundingClientRect().top;scroller.scrollTop+=now-view.rowOffset;}else scroller.scrollTop=view.scrollTop;
    if(row&&view.control){const target=row.querySelector(`[data-effect-control="${view.control}"],[data-effect-action="${view.control}"]`);if(target){try{target.focus({preventScroll:true})}catch{target.focus()}if(typeof target.setSelectionRange==='function'&&view.selectionStart!==null){try{target.setSelectionRange(view.selectionStart,view.selectionEnd)}catch{}}}}
  };
  requestPanelLayout('effects-interaction-restore').then(()=>requestAnimationFrame(()=>requestAnimationFrame(restore)));
}
function mergeEffectPathLists(...lists){
  const out=[],seen=new Set();
  lists.forEach(list=>(list||[]).forEach(path=>{const hash=getPathHash(path);if(!seen.has(hash)){seen.add(hash);out.push(path);}}));
  return out;}
function effectSearchDirections(ref,query){
  if(ref.type==='text')return ['max'];
  const op=query.numberOp||'=';
  if(op==='>'||op==='>=')return ['max'];
  if(op==='<'||op==='<=')return ['min'];
  return ['max','min'];}
function incomingConnForPath(path,node){
  const last=path?.steps?.[path.steps.length-1];
  if(!last)return null;
  const conn=S.connById?.get(String(last.connId))||S.connections.find(c=>String(c.id)===String(last.connId));
  return conn&&conn.to===node.id?conn:null;}
function syncIncomingToEffectPath(path,node){
  const conn=incomingConnForPath(path,node);
  if(!conn||S.currentEditingConn?.id===conn.id)return null;
  const incoming=getInConnsOrdered(node.id),idx=incoming.findIndex(item=>item.id===conn.id);
  if(idx!==-1)S._currentConnIdx=idx;
  S._lastForceConnId=conn.id;
  S._suppressNavReset=true;editConnection(conn,{activate:false});S._suppressNavReset=false;updateConnNav();
  return conn;}
function chooseEffectPath(paths,node,ref,kind,source=null,currentValue=null){
  const view=captureEffectInteractionView(source),query=queryFor(ref);
  let candidates=paths||[];
  // «Итог в блоке» сравнивает все маршруты к блоку, а не только открытую
  // входящую связь. Иначе на new.json первая связь давала максимум 3, хотя
  // маршрут через «Поддержать беседу» корректно достигает 4.
  if(kind==='max'||kind==='min'){
    candidates=mergeEffectPathLists(getPathsToNodePrioritized(node.id,{stat:ref.stat,direction:kind}),candidates);
  }else{
    const prioritized=effectSearchDirections(ref,query).map(direction=>getPathsToNodePrioritized(node.id,{stat:ref.stat,direction}));
    candidates=mergeEffectPathLists(...prioritized,candidates);}
  let extremeTextConstraint=null;
  if((kind==='max'||kind==='min')&&ref.type==='both'){
    const explicitText=String(query.textValue||'').trim();
    const currentText=String(currentValue?.text||'').trim();
    const lockedText=explicitText||currentText;
    if(lockedText)extremeTextConstraint={textOp:explicitText?(query.textOp||'=='):'==',textValue:lockedText};}
  const chosen=kind==='max'||kind==='min'
    ?chooseExtremeEffectPath(candidates,ref,kind,extremeTextConstraint)
    :chooseMatchingEffectPath(candidates,ref,query);
  if(!chosen){query.status=t('nodeEffectsNoMatch');renderNodeEffectsPanel();restoreEffectInteractionView(view);return;}
  query.status='';
  if(kind==='max'||kind==='min'){
    const extreme=getEffectPathValue(chosen.finalStats||{},ref).number;
    if(Number.isFinite(extreme)){
      query.numberOp='=';query.numberValue=String(extreme);
      const row=source?.closest?.('.node-effects-filter-row');
      const op=row?.querySelector('[data-effect-control="number-op"]'),input=row?.querySelector('[data-effect-control="number-value"]');
      if(op)op.value='=';
      if(input){input.value=String(extreme);input.dataset.tooltip=String(extreme);}
    }
  }
  const switchedConn=syncIncomingToEffectPath(chosen,node);
  activateSpecificPath(chosen,node.id,'effects');
  // Переключение пути по эффекту может выбрать другую входящую связь. Панель
  // вариантов обязана сразу перейти на тот же набор путей, но её асинхронная
  // перестройка не должна перетирать уже выбранную синюю подсветку.
  if(switchedConn)void showPathVariants(node.id,switchedConn.id,{preserveHighlight:true});restoreEffectInteractionView(view);}
function makeEffectControls(ref,paths,node,currentValue=null){
  const controls=document.createElement('div');controls.className='node-effects-controls';
  const query=queryFor(ref),hasNumber=ref.type==='number'||ref.type==='both',hasText=ref.type==='text'||ref.type==='both',isFlag=ref.type==='flag',isBoth=ref.type==='both';
  controls.classList.toggle('node-effects-controls-no-extremes',!hasNumber);
  const apply=source=>chooseEffectPath(paths,node,ref,'match',source||document.activeElement);
  if(hasNumber){
    const max=document.createElement('button');max.type='button';max.className='node-effects-extreme';max.textContent=t('nodeEffectsMax');max.dataset.effectAction='max';max.onclick=()=>chooseEffectPath(paths,node,ref,'max',max,currentValue);
    controls.appendChild(max);}
  const fields=document.createElement('div');fields.className='node-effects-query-fields';
  const addPart=(kind,label,...items)=>{const part=document.createElement('div');part.className='node-effects-query-part node-effects-query-'+kind+'-part'+(label?' has-kind':'');if(label){const cap=document.createElement('span');cap.className='node-effects-query-kind';cap.textContent=label;part.appendChild(cap);}items.forEach(item=>part.appendChild(item));fields.appendChild(part);};
  if(hasNumber){
    const op=makeNumberOperator(query.numberOp),inp=document.createElement('input');inp.type='number';inp.step='any';inp.className='node-effects-query-number';inp.value=query.numberValue;inp.placeholder=t('nodeEffectsNumberPlaceholder');inp.setAttribute('aria-label',t('nodeEffectsNumberValue'));inp.dataset.tooltip=String(query.numberValue||'');
    op.dataset.effectControl='number-op';inp.dataset.effectControl='number-value';
    op.onchange=()=>{query.numberOp=op.value;if(String(query.numberValue).trim()!=='')apply(op);};
    inp.oninput=()=>{query.numberValue=inp.value;query.status='';inp.dataset.tooltip=inp.value;};inp.onchange=()=>apply(inp);inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply(inp);}};
    addPart('number',isBoth?t('typeNumber'):'',op,inp);}
  if(isFlag){
    const op=makeTextOperator(query.numberOp==='!='?'!=':'=='),sel=document.createElement('select');sel.className='node-effects-query-flag';sel.setAttribute('aria-label',t('nodeEffectsFlagValue'));
    [{v:'',l:'—'},{v:'1',l:t('nodeEffectsYes')},{v:'0',l:t('nodeEffectsNo')}].forEach(o=>{const opt=document.createElement('option');opt.value=o.v;opt.textContent=o.l;if(String(query.numberValue)===o.v)opt.selected=true;sel.appendChild(opt);});
    op.dataset.effectControl='flag-op';sel.dataset.effectControl='flag-value';
    op.onchange=()=>{query.numberOp=op.value==='!='?'!=':'=';if(String(query.numberValue)!=='')apply(op);};sel.onchange=()=>{query.numberValue=sel.value;apply(sel);};
    addPart('flag','',op,sel);}
  if(hasText){
    const op=makeTextOperator(query.textOp),inp=document.createElement('input');inp.type='text';inp.className='node-effects-query-text';inp.value=query.textValue;inp.placeholder=t('nodeEffectsTextPlaceholder');inp.setAttribute('aria-label',t('nodeEffectsTextValue'));inp.dataset.tooltip=query.textValue||'';
    const dl=document.createElement('datalist');dl.id='node-effect-values-'+String(queryKey(ref)).replace(/[^a-zA-Z0-9_-]/g,'-');
    collectEffectTextSuggestions(paths,ref).forEach(value=>{const option=document.createElement('option');option.value=value;dl.appendChild(option);});inp.setAttribute('list',dl.id);
    op.dataset.effectControl='text-op';inp.dataset.effectControl='text-value';
    op.onchange=()=>{query.textOp=op.value;if(String(query.textValue).trim()!=='')apply(op);};
    inp.oninput=()=>{query.textValue=inp.value;query.status='';inp.dataset.tooltip=inp.value;};inp.onchange=()=>apply(inp);inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply(inp);}};
    addPart('text',isBoth?t('typeText'):'',op,inp,dl);}
  controls.appendChild(fields);
  if(hasNumber){
    const min=document.createElement('button');min.type='button';min.className='node-effects-extreme';min.textContent=t('nodeEffectsMin');min.dataset.effectAction='min';min.onclick=()=>chooseEffectPath(paths,node,ref,'min',min,currentValue);
    controls.appendChild(min);}
  if(query.status){const status=document.createElement('span');status.className='node-effects-query-status';status.setAttribute('role','status');status.textContent=query.status;controls.appendChild(status);}
  return controls;}
function appendFinalSection(panel,chapters,stats,paths,node){
  const section=document.createElement('section');section.className='node-effects-section node-effects-final';
  const toggle=document.createElement('button');toggle.type='button';toggle.className='node-effects-disclosure node-effects-final-toggle';
  const syncToggle=()=>{setIconText(toggle,'effect',t('nodeEffectsAfter'));toggle.appendChild(createIcon(_nodeEffectsFinalExpanded?'expand':'collapse','ui-icon node-effects-chevron'));toggle.setAttribute('aria-expanded',String(_nodeEffectsFinalExpanded));};
  syncToggle();
  const content=document.createElement('div');content.className='node-effects-final-content';content.hidden=!_nodeEffectsFinalExpanded;
  toggle.onclick=()=>{_nodeEffectsFinalExpanded=!_nodeEffectsFinalExpanded;content.hidden=!_nodeEffectsFinalExpanded;syncToggle();requestPanelLayout('effects-final-toggle');};
  section.appendChild(toggle);section.appendChild(content);
  let count=0;
  chapters.forEach(chapter=>{
    const refs=schemaRefsForChapter(chapter);if(!refs.length)return;
    const group=document.createElement('div');group.className='node-effects-chapter';
    const title=document.createElement('h5');title.className='node-effects-chapter-title';title.textContent=chapter;group.appendChild(title);
    const columns=document.createElement('div');columns.className='node-effects-columns';
    [t('nodeEffectsColumnEffect'),t('nodeEffectsColumnPath'),t('nodeEffectsColumnValue')].forEach(label=>{const span=document.createElement('span');span.textContent=label;columns.appendChild(span);});
    group.appendChild(columns);
    groupEffectsByCategory(refs).forEach(({category,items})=>{
      const {group:categoryGroup,body}=createEffectCategoryGroup(category);
      items.forEach(ref=>{
        count++;
        const row=document.createElement('div');row.className='node-effects-row node-effects-filter-row';row.dataset.varId=ref.varId||'';row.dataset.effectKey=queryKey(ref);
        const name=document.createElement('span');name.className='node-effects-name';name.textContent=ref.stat;name.dataset.tooltip=`${ref.category} — ${ref.stat}`;
        const mode=document.createElement('small');mode.className='node-effects-mode';mode.textContent=effectModeLabel(ref);name.appendChild(mode);
        const currentValue=getEffectPathValue(stats,ref),controls=makeEffectControls(ref,paths,node,currentValue);
        const formatted=formatEffectValue(ref,stats);
        const value=document.createElement('span');value.className=`node-effects-value node-effects-value-${ref.type}`;value.textContent=formatted;value.dataset.tooltip=formatted;
        row.classList.add(`node-effects-filter-row-${ref.type}`);
        row.appendChild(name);row.appendChild(controls);row.appendChild(value);body.appendChild(row);});
      group.appendChild(categoryGroup);});
    content.appendChild(group);});
  if(!count){const empty=document.createElement('div');empty.className='node-effects-empty';empty.textContent=t('nodeEffectsEmpty');content.appendChild(empty);}
  panel.appendChild(section);}
function pluralCount(n,one,few,many){const v=Math.abs(Number(n)||0)%100,m=v%10;return v>10&&v<20?many:m===1?one:m>=2&&m<=4?few:many;}
function updateInspectorPairLabels(){
  document.querySelectorAll('[data-inspector-target="node-editor"] .inspector-pair-label').forEach(el=>{el.textContent=term('block');});
  document.querySelectorAll('[data-inspector-target="conn-editor"] .inspector-pair-label').forEach(el=>{el.textContent=term('connection');});
}
function updateNodeInspectorMeta(node){
  const id=$('node-meta-id'),pos=$('node-meta-position'),type=$('node-meta-type');if(id)id.textContent=String(node?.id??'—');
  if(pos)pos.textContent=node?`${Math.round(node.x||0)}, ${Math.round(node.y||0)}`:'—';if(type)type.textContent=node?.sp?t('nodeMetaSecondary'):t('nodeMetaRegular');
}
function updateNodeEffectsSummary(_node){
  // Post-master v40: the compact inspector no longer duplicates counts here.
  // The Effects affordance is intentionally a single explicit workspace action.
}
function updateConnectionInspectorMeta(conn){
  if(!conn)return;const from=getNode(conn.from),to=getNode(conn.to),incoming=getInConnsOrdered(conn.to),idx=incoming.findIndex(x=>String(x.id)===String(conn.id));
  const order=idx>=0?`${idx+1} / ${incoming.length}`:(conn.order===undefined?'—':String(conn.order));const type=conn.isCustomLink?'Произвольная':'Обычная';
  const context=$('conn-editor-context');if(context){const label=`${from?.title||conn.from}  →  ${to?.title||conn.to}`;context.textContent=label;context.dataset.tooltip=label;}
  for(const [id,val] of [['conn-order-display',order],['conn-type-display',type],['conn-meta-id',String(conn.id)],['conn-meta-route',`${from?.title||conn.from} → ${to?.title||conn.to}`],['conn-meta-order',order]]){const el=$(id);if(el)el.textContent=val;}
}
function renderNodeEffectsPanel(){
  const panel=$('node-effects-panel'),toggle=$('node-effects-toggle'),node=S.currentEditingNode;
  if(!panel||!toggle||!node)return;updateNodeEffectsSummary(node);
  const titleEl=$('t-node-editor-title');
  if(titleEl)titleEl.textContent=_nodeEffectsExpanded?t('nodeEffectsWorkspaceTitle'):term('block');
  nodeEditor.dataset.effectsWorkspace=_nodeEffectsExpanded?'open':'closed';
  setIconText(toggle,'effect',t(_nodeEffectsExpanded?'nodeEffectsCollapse':'nodeEffectsExpand'));toggle.appendChild(createIcon(_nodeEffectsExpanded?'expand':'collapse','ui-icon node-effects-chevron'));
  toggle.setAttribute('aria-expanded',String(_nodeEffectsExpanded));
  panel.hidden=!_nodeEffectsExpanded;panel.innerHTML='';
  nodeEditor.classList.toggle('node-effects-open',_nodeEffectsExpanded);
  requestPanelLayout(_nodeEffectsExpanded?'effects-workspace-open':'effects-workspace-close');
  if(!_nodeEffectsExpanded){requestAnimationFrame(positionConnEditor);return;}
  const conn=selectedIncomingForNode(node);
  if(!conn){panel.textContent=t('nodeEffectsNoIncoming');return;}
  // Final-state filters belong to the edited block, not to one incoming edge.
  // Max/Min may deliberately switch the active incoming connection, so keeping
  // the connection id in this key would wipe the just-entered filter value.
  const context=String(node.id);
  if(_nodeEffectsContext!==context){_nodeEffectsContext=context;_nodeEffectQueries.clear();_nodeEffectsBeforeExpanded=false;_nodeEffectsFinalExpanded=true;}
  const paths=getPathsToNode(node.id);
  const selectedPaths=paths.filter(path=>String(path.steps?.[path.steps.length-1]?.connId)===String(conn.id));
  const snapshot=S.activePathSnapshot&&getPathHash(S.activePathSnapshot)===S.activePathHash?S.activePathSnapshot:null;
  const path=snapshot||selectedPaths.find(p=>getPathHash(p)===S.activePathHash)||selectedPaths.find(p=>p.isFullyValid)||selectedPaths[0]||paths.find(p=>p.isFullyValid)||paths[0];
  if(!path){panel.textContent=t('nodeEffectsNoPath');return;}
  resetNodeEffectCategoryTones();
  const derived=compileDerived(S.chapterSettings||{});
  const before=replayBeforeTimeline(path,derived);
  const after=path.finalStats||getNextStats(before.stats,conn.consequences,derived);
  appendEffectsSection(panel,t('nodeEffectsSelected'),selectedEffectRows(conn,node),{className:'node-effects-selected'});
  appendBeforeSection(panel,before.timeline);
  appendFinalSection(panel,pathChapterOrder(path,node),after,paths,node);
  requestAnimationFrame(positionConnEditor);}
S.fx.renderNodeEffectsPanel=renderNodeEffectsPanel;
export function editNode(node){
  if(_nodeEffectsNodeId!==node.id){_nodeEffectsNodeId=node.id;_nodeEffectsExpanded=false;resetNodeEffectQueries();}
  S.currentEditingNode=node;setInspectorIntent('node-editor',true,{activate:true,request:false});
  $('node-id-display').textContent=node.id;updateInspectorPairLabels();updateNodeInspectorMeta(node);
  $('node-title').value=node.title;
  $('node-desc').value=node.description;
  $('node-chapter').value=node.chapter;
  $('node-chapter').dataset.originalChapter=node.chapter;
  $('node-sp').checked=node.sp||false;
  buildFieldEditors(node); // подключаемые поля узла (этап 5.4)
  $('delete-node').style.display=node.id===S.nodes[0].id?'none':'block';
  nodeEditor.style.display='flex';
  renderReqEditor(node,'node-req-list');
  renderNodeEffectsPanel();requestPanelLayout('edit-node');}
export function editConnection(conn,{activate=true}={}){
  S.currentEditingConn=conn;setInspectorIntent('conn-editor',true,{activate,request:false});
  $('conn-label1').value=conn.label1;
  $('conn-description').value=conn.description||'';
  const toNode=getNode(conn.to);
  $('conn-editor-title').textContent=term('connection');updateInspectorPairLabels();updateConnectionInspectorMeta(conn);
  connEditor.style.display='flex';
  positionConnEditor();
  renderConsequencesEditor(conn);
  renderReqEditor(conn,'conn-req-list');
  if(S.currentEditingNode?.id===conn.to){renderReqEditor(S.currentEditingNode,'node-req-list');renderNodeEffectsPanel();}
  if(!S._suppressNavReset)updateConnNav();requestPanelLayout('edit-connection');}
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
    ctr.textContent='';}
  if(S.currentEditingConn)updateConnectionInspectorMeta(S.currentEditingConn);}
export function _navSwitchConn(delta,{keyboard=false}={}){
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
  S.graphKeyboardFocusConnId=keyboard?conn.id:null;
  S.graphKeyboardFocusNodeId=keyboard?S.selectedNodeId:null;
  showPathVariants(S.selectedNodeId,conn.id);S.fx.syncGraphVisualStates?.();}
$('node-effects-toggle').onclick=()=>{_nodeEffectsExpanded=!_nodeEffectsExpanded;if(_nodeEffectsExpanded)setInspectorActive('node-editor',{request:false});renderNodeEffectsPanel();};
window.addEventListener('resize',()=>{if(nodeEditor.style.display!=='none'&&connEditor.style.display!=='none')positionConnEditor();});
$('conn-prev').onclick=()=>_navSwitchConn(-1);
$('conn-next').onclick=()=>_navSwitchConn(+1);
setIconTooltip($('conn-prev'),t('connPrevious'));
setIconTooltip($('conn-next'),t('connNext'));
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
setIconTooltip($('conn-move-up'),t('connMoveUp'));
setIconTooltip($('conn-move-down'),t('connMoveDown'));
function varIdOf(schema,category,stat){
  const cat=schema.find(c=>c.category===category);
  const st=cat?.stats?.find(x=>statNameOf(x)===stat);
  return (st&&typeof st==='object'&&st.id)?st.id:undefined;}
// Подсказки требований берутся только из реально предшествующих шагов.
// Для блока с несколькими входами используется выбранная входящая связь;
// для требования связи — объединение структурных предшественников её исходного блока. Результат
// кэшируется по сигнатуре графа, поэтому ввод текста не запускает новый поиск.
let _effTextSeq=0,_priorCacheSig='',_priorConnCache=new Map();
function priorConnIds(entity){
  if(_priorCacheSig!==S._pathStructSig){_priorCacheSig=S._pathStructSig;_priorConnCache=new Map();}
  const isNode=entity.chapter!==undefined;
  const selected=isNode?selectedIncomingForNode(entity):null;
  const key=(isNode?'node:':'conn:')+entity.id+':'+(selected?.id??'all');
  if(_priorConnCache.has(key))return _priorConnCache.get(key);
  const anchor=isNode&&selected?selected.from:(isNode?entity.id:entity.from);
  // Потомки якоря помечаются заранее: обратная custom-связь от будущего блока
  // к якорю является циклом, а не источником подсказок «из прошлого».
  const descendants=new Set([anchor]),forward=[anchor];
  while(forward.length){
    const nodeId=forward.pop();
    (S.outConnsMap?.get(nodeId)||[]).forEach(conn=>{
      if(!descendants.has(conn.to)){descendants.add(conn.to);forward.push(conn.to);}});}
  const ids=new Set(),seenNodes=new Set([anchor]),backward=[anchor];
  while(backward.length){
    const nodeId=backward.pop();
    (S.inConnsMap?.get(nodeId)||[]).forEach(conn=>{
      if(descendants.has(conn.from))return;
      ids.add(conn.id);
      if(!seenNodes.has(conn.from)){seenNodes.add(conn.from);backward.push(conn.from);}});}
  if(isNode&&selected)ids.add(selected.id);
  _priorConnCache.set(key,ids);return ids;}
function collectEffectTexts(category,stat,entity){
  const same=new Set(),other=new Set(),allowed=priorConnIds(entity);
  (S.connections||[]).forEach(c=>{
    if(!allowed.has(c.id))return;
    (c.consequences||[]).forEach(e=>{
      const txt=e&&e.text&&String(e.text).trim();
      if(!txt)return;
      if(e.category===category&&e.stat===stat)same.add(txt);else other.add(txt);});});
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
      numInput.value=(eff.value===undefined||eff.value===null)?'':String(eff.value);
      if(type==='text'){textInput.style.display='';numInput.style.display='none';}
      else if(type==='number'||type==='flag'){textInput.style.display='none';numInput.style.display='';}
      else{textInput.style.display='';numInput.style.display='';}
      valWrap.classList.toggle('ed-single-num',type==='number'||type==='flag');};
    const updEff=()=>{
      const{type}=getStatInfo(),rt=textInput.value.trim(),rn=numInput.value.trim(),pn=rn===''?NaN:Number(rn);
      conn.consequences[i]={category:catSel.value,stat:statSel.value,varId:varIdOf(schema,catSel.value,statSel.value),value:type==='text'?0:(rn===''?'':(Number.isFinite(pn)?pn:'')),text:(type==='number'||type==='flag')?'':rt};
      conn.label2=buildLabel2FromConsequences(conn.consequences);
      _effHeavy();};
    catSel.onchange=()=>{rebuildOpts(catSel.value);updEff();};
    statSel.onchange=()=>{updateVC();updEff();};
    textInput.oninput=updEff;numInput.oninput=updEff;
    rebuildOpts(eff.category||schema[0]?.category);
    valWrap.appendChild(textInput);valWrap.appendChild(numInput);
    const delBtn=document.createElement('button');
    delBtn.appendChild(createIcon('delete'));delBtn.className='ed-del-sm icon-only';setIconTooltip(delBtn,t('deleteWord'));
    delBtn.onclick=()=>{conn.consequences.splice(i,1);conn.label2=buildLabel2FromConsequences(conn.consequences);renderConsequencesEditor(conn);emitModelChange();commitHistory('Удалить эффект');};
    row.appendChild(catSel);row.appendChild(statSel);row.appendChild(valWrap);row.appendChild(delBtn);list.appendChild(row);
});}
export function positionConnEditor(){
  // Phase 5 compatibility API: geometry is owned by PanelLayoutManager.
  requestPanelLayout('connection-editor');
}
export function renderReqEditor(entity,listId,chapterOverride,contextEntity){
  const list=$(listId);if(!list)return;list.innerHTML='';
  // Достижение использует тот же полноценный редактор требований через chapterOverride.
  const tc=chapterOverride!==undefined?chapterOverride:(entity.chapter!==undefined?entity.chapter:(getNode(entity.to)?.chapter));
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
    if(i===0){joinSel.disabled=true;joinSel.style.opacity='0.4';joinSel.dataset.tooltip='Первое требование — без связки';}
    const catSel=document.createElement('select');catSel.className='ed-req-sel ed-req-cat';
    schema.forEach(cat=>{const opt=document.createElement('option');opt.value=cat.category;opt.textContent=cat.category;if(req.category===cat.category)opt.selected=true;catSel.appendChild(opt);});
    const statSel=document.createElement('select');statSel.className='ed-req-sel ed-req-stat';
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
      collectEffectTexts(catSel.value,statSel.value,contextEntity||entity).forEach(txt=>{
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
      if(entity===S.currentEditingNode)updateNodeEffectsSummary(entity);
      _reqHeavy();};
    catSel.onchange=()=>{rebuildS();upReq();};statSel.onchange=()=>{updateVis();upReq();};opSel.onchange=upReq;txtOpSel.onchange=upReq;txtJoinSel.onchange=upReq;numInp.oninput=upReq;textInp.oninput=upReq;joinSel.onchange=upReq;
    rebuildS();
    const delBtn=document.createElement('button');delBtn.className='ed-del-sm icon-only';delBtn.appendChild(createIcon('delete'));setIconTooltip(delBtn,t('deleteWord'));
    delBtn.onclick=()=>{entity.requirements.splice(i,1);renderReqEditor(entity,listId,chapterOverride,contextEntity);if(entity===S.currentEditingNode)updateNodeEffectsSummary(entity);emitModelChange();commitHistory('Удалить требование');};
    valWrap.appendChild(numInp);valWrap.appendChild(txtJoinSel);valWrap.appendChild(txtOpSel);valWrap.appendChild(textInp);valWrap.appendChild(dl);
    row.appendChild(joinSel);row.appendChild(catSel);row.appendChild(statSel);row.appendChild(opSel);row.appendChild(valWrap);row.appendChild(delBtn);list.appendChild(row);});}
export function addRequirementToEntity(entity,listId,chapterOverride,historyLabel='Добавить требование',contextEntity){
  if(!entity)return;
  if(!entity.requirements)entity.requirements=[];
  const chapter=chapterOverride!==undefined?chapterOverride:(entity.chapter!==undefined?entity.chapter:getNode(entity.to)?.chapter);
  const schema=getStatSchemaForChapter(chapter);
  const fc=schema[0],fs=fc?.stats?.[0];
  entity.requirements.push({category:fc?.category||'',stat:statNameOf(fs||''),varId:varIdOf(schema,fc?.category||'',statNameOf(fs||'')),type:(fs&&typeof fs==='object'&&fs.type)||'both',joinOp:'and',value:'',operator:'>=',textOp:'==',textJoin:'and',text:''});
  renderReqEditor(entity,listId,chapterOverride,contextEntity);if(entity===S.currentEditingNode)updateNodeEffectsSummary(entity);emitModelChange();
  commitHistory(historyLabel);
}
$('add-node-req').onclick=()=>addRequirementToEntity(S.currentEditingNode,'node-req-list',S.currentEditingNode?.chapter,'Добавить требование');
$('add-conn-req').onclick=()=>addRequirementToEntity(S.currentEditingConn,'conn-req-list',getNode(S.currentEditingConn?.to)?.chapter,'Добавить требование');
$('delete-node').onclick=()=>{if(S.currentEditingNode)deleteNodeConfirm(S.currentEditingNode);};
$('delete-conn').onclick=async()=>{
  if(!S.currentEditingConn||!await showConfirm(t('confirmDeleteConn'),{okText:t('deleteWord'),danger:true}))return;
  if(!S.currentEditingConn)return; // диалог мог пережить смену выбора
  S.connections=S.connections.filter(c=>c.id!==S.currentEditingConn.id);
  S.currentEditingConn=null;setInspectorIntent('conn-editor',false,{request:false});
  connEditor.style.display='none';requestPanelLayout('delete-connection');emitModelChange();
  commitHistory('Удалить связь');};
$('close-editor').onclick=()=>{_nodeEffectsExpanded=false;nodeEditor.classList.remove('node-effects-open');nodeEditor.dataset.effectsWorkspace='closed';const titleEl=$('t-node-editor-title');if(titleEl)titleEl.textContent=term('block');setInspectorIntent('node-editor',false,{request:false});setInspectorIntent('conn-editor',false,{request:false});nodeEditor.style.display='none';connEditor.style.display='none';resetNodeEffectQueries();clearHighlight();requestPanelLayout('close-node-inspector');};
$('close-conn').onclick=()=>{setInspectorIntent('conn-editor',false,{request:false});connEditor.style.display='none';requestPanelLayout('close-connection-inspector');};
$('add-stat-effect').onclick=()=>{
  if(!S.currentEditingConn)return;
  if(!S.currentEditingConn.consequences)S.currentEditingConn.consequences=[];
  const fc=getStatSchemaForChapter(getNode(S.currentEditingConn.to)?.chapter).find(c=>c.stats.length);
  if(!fc)return alert(t('noSchemaAlert'));
  const fstat=fc.stats[0]?normalizeStatItem(fc.stats[0]):null;
  const isText=fstat?.type==='text';
  S.currentEditingConn.consequences.push({category:fc.category,stat:statNameOf(fstat||{name:''}),varId:fstat?.id,value:isText?0:'',text:isText?(fstat?.initial?.text||''):''});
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
  S.currentEditingNode.sp=$('node-sp').checked;
  softUpdateNodeText(S.currentEditingNode);
  scheduleModelCommit('Редактирование блока');}
function autoSaveSp(){
  if(!S.currentEditingNode)return;
  S.currentEditingNode.sp=$('node-sp').checked;updateNodeInspectorMeta(S.currentEditingNode);
  commitHistory('Второстепенное событие',{coalesce:false});
  S._suppressNavReset=true;emitModelChange();S._suppressNavReset=false;}
function autoSaveConn(){
  if(!S.currentEditingConn)return;
  S.currentEditingConn.label1=$('conn-label1').value;
  S.currentEditingConn.description=$('conn-description').value;
  softUpdateConnLabel(S.currentEditingConn);
  scheduleModelCommit('Редактирование связи');}
$('node-title').addEventListener('input',autoSaveNode);$('node-desc').addEventListener('input',autoSaveNode);
$('node-chapter').addEventListener('input',()=>{
  if(!S.currentEditingNode)return;
  beginModelCommit('Переименование главы');
  S.currentEditingNode.chapter=$('node-chapter').value;
});
$('conn-label1').addEventListener('input',autoSaveConn);
$('conn-description').addEventListener('input',autoSaveConn);
$('node-title').addEventListener('blur',flushPendingSaves);$('node-desc').addEventListener('blur',flushPendingSaves);
$('node-chapter').addEventListener('blur',()=>{
  if(!S.currentEditingNode)return;
  const input=$('node-chapter'),oldName=input.dataset.originalChapter||'',newName=input.value.trim()||oldName;
  S.currentEditingNode.chapter=newName;input.value=newName;
  if(oldName!==newName&&!S.nodes.some(n=>n.id!==S.currentEditingNode.id&&n.chapter===oldName))renameChapter(oldName,newName,{moveNodes:false});
  input.dataset.originalChapter=newName;scheduleModelCommit(oldName!==newName?'Переименование главы':'Редактирование блока');flushPendingSaves();});$('conn-label1').addEventListener('blur',flushPendingSaves);$('conn-description').addEventListener('blur',flushPendingSaves);
$('node-sp').addEventListener('change',autoSaveSp);
export function moveFocusNext(direction=1){
  const settingsEditor=$('settings-editor');
  const scope=S.uiEditorPanelsModal?[nodeEditor,connEditor]:[nodeEditor,connEditor,settingsEditor];
  const editors=scope.filter(p=>p&&p.style.display!=='none'&&getComputedStyle(p).display!=='none');
  const fields=[];
  editors.forEach(p=>p.querySelectorAll('input,textarea,select,button:not([disabled])').forEach(f=>{
    if(f.disabled||f.hidden||getComputedStyle(f).display==='none'||getComputedStyle(f).visibility==='hidden'||!f.getClientRects().length)return;
    fields.push(f);}));
  if(!fields.length)return;
  const i=fields.indexOf(document.activeElement),step=direction<0?-1:1;
  const next=fields[(i<0?0:(i+step+fields.length)%fields.length)];
  if(next)next.focus();}

S.fx.positionConnEditor=positionConnEditor;
