// @ts-check
// src/model/livegraph.js — живые O(1)-индексы, кэш путей, пересчёт статов
import {buildIndexes,graphSig} from './graph.js';
import {collectPaths} from './pathfinder.js';
import {collectPathsAsync} from './pathfinder-async.js';
import {getStatSchemaForChapter} from './schema.js';
import {compileDerived,applyDerivedStats} from './stats.js';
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
    _pathsCache.clear();}}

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

/* ===== Оптимизация: кэш результатов getPathsToNode/getPathsToConn ===== */
/** @type {Map<string, PathList>} */
const _pathsCache=new Map();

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

/* ===== Асинхронные версии (worker, этап 6.3) ===== */
/** @param {number|string} targetId @returns {Promise<PathList>} */
export async function getPathsToNodeAsync(targetId){
  const ck='n'+targetId;
  let r=_pathsCache.get(ck);
  if(!r){r=await collectPathsAsync(_pathCtx(),targetId,null);_pathsCache.set(ck,r);}
  return r;}

/** @param {number|string} targetConnId @returns {Promise<PathList>} */
export async function getPathsToConnAsync(targetConnId){
  const ck='c'+String(targetConnId);
  let r=_pathsCache.get(ck);
  if(!r){
    if(!S.connById.get(String(targetConnId)))return [];
    r=await collectPathsAsync(_pathCtx(),null,String(targetConnId));
    _pathsCache.set(ck,r);}
  return r;}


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
      const cs={},schema=getSchema(node.chapter);
      const keys=Object.keys(acc);
      for(let k=0;k<keys.length;k++){
        const key=keys[k];
        const si=key.indexOf('/');
        if(si!==-1){
          const catName=key.slice(0,si);
          let onceOff=false;
          for(let s=0;s<schema.length;s++)if(schema[s].category===catName){onceOff=!!schema[s].onceOff;break;}
          if(onceOff)continue;}
        cs[key]=acc[key];}
      const cons=conn.consequences||[];
      for(let e=0;e<cons.length;e++){
        const eff=cons[e];
        const key=`${eff.category}/${eff.stat}`;
        if(cs[key]===undefined)cs[key]=0;
        if(eff.text)cs[key+'_txt']=eff.text;
        if(eff.value)cs[key]=(cs[key]||0)+eff.value;}
      // Производные статы (Проблемы9 задача 1): та же логика, что в getNextStats и DFS pathfinder
      if(derived.length)applyDerivedStats(cs,derived);
      dfs(conn.to,cs);}}
  dfs(root.id,{...S.initialStats});}
