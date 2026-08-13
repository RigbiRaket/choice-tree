// @ts-check
// src/model/livegraph.js — живые O(1)-индексы, кэш путей, пересчёт статов
import {buildIndexes,graphSig} from './graph.js';
import {collectPaths} from './pathfinder.js';
import {collectPathsAsync} from './pathfinder-async.js';
import {getStatSchemaForChapter} from './schema.js';
import {compileDerived,applyDerivedStats,statKey,legacyStatKey,effectNumber} from './stats.js';
import {S} from '../state.js';
/** @import {TreeNode, TreeConnection, Stats, PathList} from './types.js' */

export function rebuildIndexes(){
  const idx=buildIndexes(S.nodes,S.connections);
  S.nodeById=idx.nodeById;S.connById=idx.connById;
  S.outConnsMap=idx.outConnsMap;S.inConnsMap=idx.inConnsMap;S.treeChildrenMap=idx.treeChildrenMap;
  // Кэш путей сбрасываем только если изменилось то, от чего пути зависят:
  // структура связей, требования, эффекты, initialStats. Правка заголовка/описания
  // кэш не трогает — повторный showPathVariants после ввода текста мгновенный.
  const sig=graphSig(S.nodes,S.connections,S.initialStats,S.chapterSettings);
  if(sig!==S._pathStructSig){
    S._pathStructSig=sig;
    _pathCacheGeneration++;
    _pathsCache.clear();_pathsInflight.clear();}}

/** @param {number|string} id @returns {TreeNode|undefined} */
export const getNode=id=>S.nodeById.get(id);
/** @param {number|string} id @returns {TreeConnection[]} */
export const getOutConns=id=>S.outConnsMap.get(id)||[];
/** @param {number|string} id @returns {TreeConnection[]} */
export const getInConns=id=>S.inConnsMap.get(id)||[];

// Стабильный порядок входящих связей для UI (Проблемы9 задача 3):
// сначала по явному полю order, при его отсутствии/равенстве — по порядку добавления
// в S.connections. Отдельно от getInConns намеренно: тот работает в горячем пути
// пересчёта статов, сортировка там не нужна.
/** @param {number|string} id @returns {TreeConnection[]} */
export function getInConnsOrdered(id){
  const list=getInConns(id);
  if(list.length<2)return list.slice();
  const pos=new Map();
  for(let i=0;i<list.length;i++)pos.set(list[i],i);
  return list.slice().sort((a,b)=>{
    const ao=typeof a.order==='number'?a.order:null;
    const bo=typeof b.order==='number'?b.order:null;
    if(ao!==null&&bo!==null&&ao!==bo)return ao-bo;
    if(ao!==null&&bo===null)return -1;
    if(ao===null&&bo!==null)return 1;
    return pos.get(a)-pos.get(b);});}

// Задача 11.3: тот же стабильный пользовательский порядок для исходящих
// связей. Он нужен горячей клавише, когда у выбранного блока несколько целей.
/** @param {number|string} id @returns {TreeConnection[]} */
export function getOutConnsOrdered(id){
  const list=getOutConns(id);
  if(list.length<2)return list.slice();
  const pos=new Map();
  for(let i=0;i<list.length;i++)pos.set(list[i],i);
  return list.slice().sort((a,b)=>{
    const ao=typeof a.order==='number'?a.order:null;
    const bo=typeof b.order==='number'?b.order:null;
    if(ao!==null&&bo!==null&&ao!==bo)return ao-bo;
    if(ao!==null&&bo===null)return -1;
    if(ao===null&&bo!==null)return 1;
    return pos.get(a)-pos.get(b);});}

/* ===== Оптимизация: кэш результатов getPathsToNode/getPathsToConn ===== */
/** @type {Map<string, PathList>} */
const _pathsCache=new Map();
/** @type {Map<string, Promise<PathList>>} */
const _pathsInflight=new Map();
let _pathCacheGeneration=0;
/** Не запускает одинаковый worker-поиск параллельно для нескольких достижений.
 * @param {string} key
 * @param {()=>Promise<PathList>} load
 * @returns {Promise<PathList>}
 */
function _cachedPathsAsync(key,load){
  const cached=_pathsCache.get(key);if(cached)return Promise.resolve(cached);
  const active=_pathsInflight.get(key);if(active)return active;
  const generation=_pathCacheGeneration;
  const pending=Promise.resolve().then(load).then(result=>{
    if(generation===_pathCacheGeneration)_pathsCache.set(key,result);
    return result;
  }).finally(()=>{if(_pathsInflight.get(key)===pending)_pathsInflight.delete(key);});
  _pathsInflight.set(key,pending);return pending;}


const _pathCtx=()=>({nodes:S.nodes,connections:S.connections,initialStats:S.initialStats,nodeById:S.nodeById,outConnsMap:S.outConnsMap,inConnsMap:S.inConnsMap,chapterSettings:S.chapterSettings});

/** @param {number|string} targetId @returns {PathList} */
export function getPathsToNode(targetId){
  const ck='n'+targetId;
  let r=_pathsCache.get(ck);
  if(!r){r=collectPaths(_pathCtx(),targetId,null);_pathsCache.set(ck,r);}
  return r;}

/** @param {number|string} targetConnId @returns {PathList} */
export function getPathsToConn(targetConnId){
  const ck='c'+String(targetConnId);
  let r=_pathsCache.get(ck);
  if(!r){
    if(!S.connById.get(String(targetConnId)))return [];
    r=collectPaths(_pathCtx(),null,String(targetConnId));
    _pathsCache.set(ck,r);}
  return r;}

/**
 * Приоритетный поиск путей для фильтра эффектов. Общий список намеренно
 * ограничен сотнями маршрутов; на больших проектах максимум/минимум может
 * находиться за его пределами. Повторный DFS сохраняет те же требования и
 * расчёт производных статов, но сначала обходит связи, влияющие на показатель.
 * @param {number|string} targetConnId
 * @param {{stat?:string,direction?:'max'|'min'}} preference
 * @returns {PathList}
 */
function _getPathsPrioritized(targetNodeId,targetConnId,preference={}){
  const stat=String(preference.stat||'').trim();
  const direction=preference.direction==='min'?'min':'max';
  if(!stat)return targetConnId!==null?getPathsToConn(targetConnId):getPathsToNode(targetNodeId);
  const targetKey=targetConnId!==null?'c'+String(targetConnId):'n'+String(targetNodeId);
  const ck='cp:'+targetKey+':'+direction+':'+stat;
  let r=_pathsCache.get(ck);
  if(!r){
    if(targetConnId!==null&&!S.connById.get(String(targetConnId)))return [];
    if(targetConnId===null&&!S.nodeById.get(targetNodeId))return [];
    // Специализированный клик Max/Min выполняется заметно реже обычного показа
    // списка путей, поэтому ему допустим более широкий, но всё ещё ограниченный
    // бюджет. Это важно для реальных проектов, где первые 800 маршрутов могут
    // не содержать истинный экстремум даже при правильной математике эффектов.
    r=collectPaths({..._pathCtx(),pathPreferStats:[stat],pathPreferDirection:direction,
      pathValidCap:1600,pathTotalCap:3200,pathTimeBudget:180,pathOpBudget:5000000},
      targetConnId===null?targetNodeId:null,targetConnId===null?null:String(targetConnId));
    _pathsCache.set(ck,r);}
  return r;}

export function getPathsToConnPrioritized(targetConnId,preference={}){
  return _getPathsPrioritized(null,targetConnId,preference);}

/**
 * Приоритетный поиск по всем входящим маршрутам блока. В отличие от версии для
 * конкретной связи используется контролами «Макс/Мин» в «Итоге в блоке»:
 * лучший путь может завершаться другой входящей связью, чем открытая сейчас.
 * @param {number|string} targetNodeId
 * @param {{stat?:string,direction?:'max'|'min'}} preference
 * @returns {PathList}
 */
export function getPathsToNodePrioritized(targetNodeId,preference={}){
  return _getPathsPrioritized(targetNodeId,null,preference);}

/* ===== Асинхронные версии (worker, этап 6.3) ===== */
/** @param {number|string} targetId @returns {Promise<PathList>} */
export async function getPathsToNodeAsync(targetId){
  const ck='n'+targetId;
  return _cachedPathsAsync(ck,()=>collectPathsAsync(_pathCtx(),targetId,null));}

// Панель «Проблемы» не нуждается в сотнях вариантов для каждого блока: ей
// достаточно первого доступного пути либо первого недоступного пути для причины.
// Отдельный cache key не загрязняет обычный список путей усечённым результатом.
const _diagnosticPathCtx=()=>({..._pathCtx(),pathValidCap:1,pathTotalCap:1});
/** @param {number|string} targetId @returns {PathList} */
export function getDiagnosticPathsToNode(targetId){
  const ck='dn'+targetId;
  let r=_pathsCache.get(ck);
  if(!r){r=collectPaths(_diagnosticPathCtx(),targetId,null);_pathsCache.set(ck,r);}
  return r;}
/** @param {number|string} targetId @returns {Promise<PathList>} */
export async function getDiagnosticPathsToNodeAsync(targetId){
  const ck='dn'+targetId;
  return _cachedPathsAsync(ck,()=>collectPathsAsync(_diagnosticPathCtx(),targetId,null));}

/** @param {number|string} targetConnId @returns {Promise<PathList>} */
export async function getPathsToConnAsync(targetConnId){
  const ck='c'+String(targetConnId);
  if(!S.connById.get(String(targetConnId)))return [];
  return _cachedPathsAsync(ck,()=>collectPathsAsync(_pathCtx(),null,String(targetConnId)));}

/**
 * Повторный поиск с обязательной цепочкой ключевых событий. Обычный список
 * ограничен PATH_TOTAL_CAP и не может быть источником истины для фильтра:
 * существующая ранняя связь на большом графе способна оказаться за пределами
 * первых перечисленных комбинаций.
 * @param {number|string} targetNodeId
 * @param {{type:'node'|'conn',id:number|string}[]} events
 * @returns {Promise<PathList>}
 */
export async function getPathsToNodeByKeyEventsAsync(targetNodeId,events){
  const normalized=(events||[]).map(event=>({type:event.type,id:event.id}));
  if(!normalized.length)return getPathsToNodeAsync(targetNodeId);
  const eventKey=normalized.map(event=>event.type[0]+':'+String(event.id)).join('|');
  const ck='nk:'+String(targetNodeId)+':'+eventKey;
  return _cachedPathsAsync(ck,()=>collectPathsAsync({..._pathCtx(),requiredKeyEvents:normalized,
    pathTimeBudget:120,pathOpBudget:4000000},targetNodeId,null));}

/**
 * Расширенный поиск для достижения: обязательная цепочка событий плюс
 * приоритет показателя требования. Нужен на больших графах, где подходящий
 * маршрут может находиться за пределами первых 800 комбинаций.
 * @param {number|string} targetNodeId
 * @param {{type:'node'|'conn',id:number|string}[]} events
 * @param {{stat?:string,direction?:'max'|'min'}} preference
 * @returns {Promise<PathList>}
 */
export async function getPathsToNodeByKeyEventsPrioritizedAsync(targetNodeId,events,preference={}){
  const normalized=(events||[]).map(event=>({type:event.type,id:event.id}));
  const stat=String(preference.stat||'').trim(),direction=preference.direction==='min'?'min':'max';
  if(!stat)return getPathsToNodeByKeyEventsAsync(targetNodeId,normalized);
  const eventKey=normalized.map(event=>event.type[0]+':'+String(event.id)).join('|');
  const ck='nkp:'+String(targetNodeId)+':'+direction+':'+stat+':'+eventKey;
  return _cachedPathsAsync(ck,()=>collectPathsAsync({..._pathCtx(),requiredKeyEvents:normalized,pathPreferStats:[stat],pathPreferDirection:direction,
    pathValidCap:1600,pathTotalCap:3200,pathTimeBudget:180,pathOpBudget:5000000},targetNodeId,null));}

/** @param {number|string} targetConnId @param {{type:'node'|'conn',id:number|string}[]} events @returns {Promise<PathList>} */
export async function getPathsToConnByKeyEventsAsync(targetConnId,events){
  const normalized=(events||[]).map(event=>({type:event.type,id:event.id}));
  if(!normalized.length)return getPathsToConnAsync(targetConnId);
  if(!S.connById.get(String(targetConnId)))return [];
  const eventKey=normalized.map(event=>event.type[0]+':'+String(event.id)).join('|');
  const ck='ck:'+String(targetConnId)+':'+eventKey;
  return _cachedPathsAsync(ck,()=>collectPathsAsync({..._pathCtx(),requiredKeyEvents:normalized,
    pathTimeBudget:120,pathOpBudget:4000000},null,String(targetConnId)));}


/** @param {{steps: {connId: number|string}[]}} p @returns {string} */
export function getPathHash(p){return p.steps.map(s=>String(s.connId)).join(',');}

// Пересчёт статов от корня DFS
export function recalcAllStats(){
  // Индексы вместо nodes.find/connections.filter внутри DFS
  let root=null;
  for(let i=0;i<S.nodes.length;i++){
    const inn=getInConns(S.nodes[i].id);
    let hasTreeIn=false;
    for(let j=0;j<inn.length;j++)if(!inn[j].isCustomLink){hasTreeIn=true;break;}
    if(!hasTreeIn){root=S.nodes[i];break;}}
  if(!root)root=S.nodes[0];
  if (!root)return;
  const derived=compileDerived(S.chapterSettings||{});
  const schemaCache=new Map();
  const getSchema=ch=>{
    let s=schemaCache.get(ch);
    if(s===undefined){s=getStatSchemaForChapter(ch);schemaCache.set(ch,s);}
    return s;};
  function dfs(nodeId,acc){
    const node=getNode(nodeId);if(!node)return;
    node.computedStats={...acc};
    const out=getOutConns(nodeId);
    for(let i=0;i<out.length;i++){
      const conn=out[i];
      if(conn.isCustomLink)continue;
      const cs={},schema=getSchema(node.chapter),onceOffIds=new Set();
      schema.forEach(cat=>{if(cat.onceOff)(cat.stats||[]).forEach(st=>{if(st&&typeof st==='object'&&st.id)onceOffIds.add('@'+st.id);});});
      const keys=Object.keys(acc);
      for(let k=0;k<keys.length;k++){
        const key=keys[k];
        if(key[0]==='@'&&onceOffIds.has(key.replace(/_txt$/,'')))continue;
        const si=key.indexOf('/');
        if(si!==-1){
          const catName=key.slice(0,si);let onceOff=false;
          for(let si2=0;si2<schema.length;si2++)if(schema[si2].category===catName){onceOff=!!schema[si2].onceOff;break;}
          if(onceOff)continue;}
        cs[key]=acc[key];}
      const cons=conn.consequences||[];
      for(let e=0;e<cons.length;e++){
        const eff=cons[e],key=statKey(eff),legacy=legacyStatKey(eff);
        const effectKeys=legacy&&legacy!==key?[key,legacy]:[key];
        effectKeys.forEach(k=>{
          if(cs[k]===undefined)cs[k]=0;
          if(eff.text)cs[k+'_txt']=eff.text;
          const delta=effectNumber(eff.value);
          if(delta)cs[k]=(cs[k]||0)+delta;});}
      // Производные статы (Проблемы9 задача 1): та же логика, что в getNextStats и DFS pathfinder
      if(derived.length)applyDerivedStats(cs,derived);
      dfs(conn.to,cs);}}
  dfs(root.id,{...S.initialStats});}
