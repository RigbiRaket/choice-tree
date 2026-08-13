// @ts-check
// src/model/pathfilters.js — чистая фильтрация и выбор путей по итоговым эффектам.
// UI «Раскрытие эффектов» использует тот же контракт Requirement/checkRequirements,
// поэтому операторы числа и текста не расходятся с редактором требований.
import {checkRequirements,statKey,legacyStatKey} from './stats.js';
import {getRootNodes} from './graph.js';
/** @import {Path, Requirement, Stats, TreeNode, TreeConnection} from './types.js' */

/**
 * @typedef {Object} EffectPathRef
 * @property {string} category
 * @property {string} stat
 * @property {string} [varId]
 * @property {'text'|'number'|'both'|'flag'} type
 */

/** @param {Stats|undefined|null} stats @param {EffectPathRef} ref */
export function getEffectPathValue(stats,ref){
  const source=stats||{};
  const key=statKey(ref),legacy=legacyStatKey(ref);
  const rawNum=source[key]??source[legacy]??0;
  const rawText=source[key+'_txt']??source[legacy+'_txt']??'';
  return {number:Number(rawNum)||0,text:String(rawText??'').trim()};
}

/**
 * Единый tie-break: доступный путь, затем более короткий, затем исходный порядок.
 * @param {{path:Path,index:number}} a
 * @param {{path:Path,index:number}} b
 */
export function compareStablePathRank(a,b){
  const av=!!a.path.isFullyValid,bv=!!b.path.isFullyValid;
  if(av!==bv)return av?-1:1;
  const al=a.path.steps?.length||0,bl=b.path.steps?.length||0;
  if(al!==bl)return al-bl;
  return a.index-b.index;
}


/**
 * @typedef {Object} PathKeyEvent
 * @property {'node'|'conn'} type
 * @property {number|string} id
 * @property {string} [label]
 */

/** @param {number|string|null|undefined} a @param {number|string|null|undefined} b */
function sameNodeId(a,b){
  const an=Number(a),bn=Number(b);
  if(Number.isFinite(an)&&Number.isFinite(bn))return an===bn;
  return String(a)===String(b);
}

/**
 * Возвращает позиции события в линейном контракте Path.steps.
 * Каждый step описывает исходный блок ПЕРЕД своей связью:
 *   node(step i) = i*2, conn(step i) = i*2+1,
 * а целевой блок находится после последней связи: steps.length*2.
 * Полушаговая шкала исключает смешение nodeId, connId и индекса шага и
 * корректно различает последовательности «блок → его связь» и
 * «связь → блок назначения».
 * @param {Path} path
 * @param {number|string|null|undefined} targetNodeId
 * @param {PathKeyEvent} event
 * @returns {number[]}
 */
export function getPathKeyEventPositions(path,targetNodeId,event){
  const steps=Array.isArray(path?.steps)?path.steps:[];
  const positions=[];
  if(event?.type==='node'){
    const isTarget=targetNodeId!==null&&targetNodeId!==undefined&&sameNodeId(targetNodeId,event.id);
    // Выбранный целевой блок всегда означает конец пути. Даже если граф с циклом
    // содержит тот же id раньше среди исходных блоков steps, эту промежуточную
    // позицию нельзя использовать для продолжения цепочки после цели.
    if(!isTarget)for(let i=0;i<steps.length;i++)if(sameNodeId(steps[i].nodeId,event.id))positions.push(i*2);
    if(isTarget)positions.push(steps.length*2);
    return positions;}
  if(event?.type==='conn'){
    const wanted=String(event.id);
    for(let i=0;i<steps.length;i++)if(String(steps[i].connId)===wanted)positions.push(i*2+1);
    return positions;}
  return positions;
}

/**
 * Строго сопоставляет цепочку ключевых блоков/связей в пользовательском порядке.
 * Целевой блок может совпасть только с терминальной позицией пути; если после него
 * выбрано ещё одно событие, сопоставление закономерно завершается false.
 * @param {Path} path
 * @param {number|string|null|undefined} targetNodeId
 * @param {PathKeyEvent[]} events
 * @returns {boolean}
 */
export function matchPathKeyEvents(path,targetNodeId,events){
  if(!Array.isArray(events)||!events.length)return true;
  let cursor=-1;
  for(const event of events){
    const next=getPathKeyEventPositions(path,targetNodeId,event).find(position=>position>cursor);
    if(next===undefined)return false;
    cursor=next;}
  return true;
}

/**
 * Чистая фильтрация списка путей по цепочке ключевых событий.
 * @param {Path[]} paths
 * @param {number|string|null|undefined} targetNodeId
 * @param {PathKeyEvent[]} events
 * @returns {Path[]}
 */
export function filterPathsByKeyEvents(paths,targetNodeId,events){
  if(!Array.isArray(paths))return [];
  if(!Array.isArray(events)||!events.length)return paths.slice();
  return paths.filter(path=>matchPathKeyEvents(path,targetNodeId,events));
}

/**
 * Структурная проверка цепочки ключевых событий без перечисления всех путей.
 * Нужна поисковым подсказкам панели: обычный список Path ограничен лимитом и на
 * больших проектах может не содержать существующую раннюю связь. Здесь
 * требования/эффекты намеренно не вычисляются — проверяется только наличие
 * маршрута от корня к выбранной цели с событиями в заданном порядке.
 *
 * @param {TreeNode[]} nodes
 * @param {Map<number|string,TreeConnection[]>} outConnsMap
 * @param {Map<number|string,TreeConnection[]>} inConnsMap
 * @param {number|string|null|undefined} targetNodeId
 * @param {number|string|null|undefined} targetConnId
 * @param {PathKeyEvent[]} events
 * @returns {boolean}
 */
export function canGraphMatchKeyEvents(nodes,outConnsMap,inConnsMap,targetNodeId,targetConnId,events){
  const chain=Array.isArray(events)?events:[];
  const targetConnKey=targetConnId===null||targetConnId===undefined?null:String(targetConnId);
  const roots=getRootNodes(nodes||[],inConnsMap||new Map());
  const seen=new Set();
  const consumeNode=(pos,nodeId)=>{
    const event=chain[pos];
    return event?.type==='node'&&sameNodeId(event.id,nodeId)?pos+1:pos;};
  const consumeConn=(pos,connId)=>{
    const event=chain[pos];
    return event?.type==='conn'&&String(event.id)===String(connId)?pos+1:pos;};
  const walk=(nodeId,pos)=>{
    const atNode=consumeNode(pos,nodeId);
    const state=String(nodeId)+'|'+atNode;
    if(seen.has(state))return false;
    seen.add(state);
    if(targetConnKey===null&&sameNodeId(nodeId,targetNodeId))return atNode===chain.length;
    const out=outConnsMap?.get(nodeId)||[];
    for(const conn of out){
      const afterConn=consumeConn(atNode,conn.id);
      if(targetConnKey!==null&&String(conn.id)===targetConnKey){
        const terminal=consumeNode(afterConn,conn.to);
        if(terminal===chain.length)return true;
        continue;}
      if(walk(conn.to,afterConn))return true;}
    return false;};
  return roots.some(root=>walk(root.id,0));
}

/**
 * Выбрать путь с максимальным/минимальным числовым итогом эффекта.
 * @param {Path[]} paths
 * @param {EffectPathRef} ref
 * @param {'max'|'min'} direction
 * @param {{textOp?:string,textValue?:string}|null} [textConstraint] optional text state locked while optimizing the number
 * @returns {Path|null}
 */
export function chooseExtremeEffectPath(paths,ref,direction,textConstraint=null){
  if(!Array.isArray(paths)||!paths.length)return null;
  let candidates=paths;
  const wanted=String(textConstraint?.textValue??'').trim();
  if(wanted&&(ref.type==='both'||ref.type==='text')){
    const expected=wanted.toLocaleLowerCase('ru-RU');
    const op=textConstraint?.textOp==='!='?'!=':'==';
    candidates=paths.filter(path=>{
      const actual=getEffectPathValue(path.finalStats,ref).text.toLocaleLowerCase('ru-RU');
      return op==='!='?actual!==expected:actual===expected;});}
  if(!candidates.length)return null;
  const ranked=candidates.map((path,index)=>({path,index,value:getEffectPathValue(path.finalStats,ref).number}));
  ranked.sort((a,b)=>{
    const diff=direction==='min'?a.value-b.value:b.value-a.value;
    return diff||compareStablePathRank(a,b);});
  return ranked[0]?.path||null;
}

/**
 * Создать Requirement для общего checkRequirements. Пустые части игнорируются,
 * а у типа both заполненные число и текст соединяются через И.
 * @param {EffectPathRef} ref
 * @param {{numberOp?:string,numberValue?:number|string,textOp?:string,textValue?:string}} query
 * @returns {Requirement|null}
 */
export function buildEffectPathRequirement(ref,query){
  const numRaw=query?.numberValue;
  const hasNumber=numRaw!==undefined&&numRaw!==null&&String(numRaw).trim()!=='';
  const textValue=String(query?.textValue??'').trim();
  const hasText=textValue!=='';
  if(!hasNumber&&!hasText)return null;
  return /** @type {Requirement} */ ({
    category:ref.category,stat:ref.stat,varId:ref.varId,type:ref.type,
    operator:query?.numberOp||'=',value:hasNumber?Number(numRaw):'',
    textOp:query?.textOp||'==',text:hasText?textValue:'',textJoin:'and',joinOp:'and'});
}

/**
 * Выбрать первый путь, удовлетворяющий условию, с тем же tie-break, что Max/Min.
 * @param {Path[]} paths
 * @param {EffectPathRef} ref
 * @param {{numberOp?:string,numberValue?:number|string,textOp?:string,textValue?:string}} query
 * @returns {Path|null}
 */
export function chooseMatchingEffectPath(paths,ref,query){
  const requirement=buildEffectPathRequirement(ref,query);
  if(!requirement)return null;
  const matches=paths.map((path,index)=>({path,index}))
    .filter(item=>checkRequirements([requirement],item.path.finalStats||{}));
  matches.sort(compareStablePathRank);
  return matches[0]?.path||null;
}

/**
 * Текстовые подсказки берутся из реальных итогов путей до выбранного блока.
 * @param {Path[]} paths
 * @param {EffectPathRef} ref
 * @returns {string[]}
 */
export function collectEffectTextSuggestions(paths,ref){
  const values=new Map();
  (paths||[]).forEach(path=>{
    const text=getEffectPathValue(path.finalStats,ref).text;
    if(!text)return;
    const normalized=text.toLocaleLowerCase('ru-RU');
    if(!values.has(normalized))values.set(normalized,text);});
  return [...values.values()].sort((a,b)=>a.localeCompare(b,'ru-RU'));
}
