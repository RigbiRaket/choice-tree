// @ts-check
// Избранные пути (задача 5.5): чистая модель хранения и восстановления маршрута.
// Источник истины — последовательность стабильных id связей. Названия блоков и
// вариантов используются только для отображения и никогда не восстанавливают путь.
import {buildIndexes,getRootNodes} from './graph.js';
import {applyDerivedStats,checkRequirements,compileDerived,getNextStats} from './stats.js';
/** @import {TreeNode,TreeConnection,Stats,Path,FavoritePath} from './types.js' */

const sameId=(a,b)=>String(a)===String(b);

/** @param {any} rec @param {number} [index] @returns {FavoritePath} */
export function normalizeFavoritePath(rec,index=0){
  const r=rec&&typeof rec==='object'?rec:{};
  return{
    id:String(r.id||`favorite-${index+1}`),
    name:String(r.name||'').trim()||`Избранный путь ${index+1}`,
    targetNodeId:r.targetNodeId??r.target??null,
    connectionIds:Array.isArray(r.connectionIds)?r.connectionIds.map(id=>String(id)):
      (Array.isArray(r.connections)?r.connections.map(id=>String(id)):[]),
  };}

/** @param {any} list @returns {FavoritePath[]} */
export function normalizeFavoritePaths(list){
  if(!Array.isArray(list))return[];
  const used=new Set();
  return list.map((rec,index)=>{
    const out=normalizeFavoritePath(rec,index);
    let id=out.id,suffix=2;
    while(used.has(id))id=out.id+'-'+suffix++;
    out.id=id;used.add(id);return out;});}

/** @param {FavoritePath} rec @param {number|string} targetNodeId @param {(number|string)[]} connectionIds */
export function isSameFavoriteRoute(rec,targetNodeId,connectionIds){
  const ids=(connectionIds||[]).map(String);
  return sameId(rec.targetNodeId,targetNodeId)
    &&rec.connectionIds.length===ids.length
    &&rec.connectionIds.every((id,index)=>id===ids[index]);}

/** @param {FavoritePath[]} list @param {number|string} targetNodeId @param {(number|string)[]} connectionIds */
export function findFavoriteRouteDuplicate(list,targetNodeId,connectionIds){
  return(list||[]).find(rec=>isSameFavoriteRoute(rec,targetNodeId,connectionIds))||null;}

/**
 * Проверить запись и, если она цела, построить актуальный Path с требованиями и
 * эффектами текущего проекта. Битые ссылки не исправляются по названиям.
 * @param {FavoritePath|any} raw
 * @param {TreeNode[]} nodes
 * @param {TreeConnection[]} connections
 * @param {Stats} [initialStats]
 * @param {Object<string,any>} [chapterSettings]
 * @returns {{valid:boolean,reason:string,path:Path|null,targetNode:TreeNode|null,connections:TreeConnection[]}}
 */
export function resolveFavoritePath(raw,nodes,connections,initialStats={},chapterSettings={}){
  const rec=normalizeFavoritePath(raw);
  const idx=buildIndexes(nodes||[],connections||[]);
  const target=[...(nodes||[])].find(node=>sameId(node.id,rec.targetNodeId))||null;
  if(!target)return{valid:false,reason:'Целевой блок удалён',path:null,targetNode:null,connections:[]};
  const route=[];
  for(let i=0;i<rec.connectionIds.length;i++){
    const conn=idx.connById.get(String(rec.connectionIds[i]));
    if(!conn)return{valid:false,reason:`Связь маршрута №${i+1} удалена`,path:null,targetNode:target,connections:route};
    if(!idx.nodeById.has(conn.from)||!idx.nodeById.has(conn.to))
      return{valid:false,reason:`Связь маршрута №${i+1} ведёт к удалённому блоку`,path:null,targetNode:target,connections:route};
    route.push(conn);}
  if(!route.length){
    const roots=getRootNodes(nodes||[],idx.inConnsMap);
    if(!roots.some(node=>sameId(node.id,target.id)))
      return{valid:false,reason:'Пустой маршрут допустим только для корневого блока',path:null,targetNode:target,connections:[]};
  }else{
    const roots=getRootNodes(nodes||[],idx.inConnsMap);
    if(!roots.some(node=>sameId(node.id,route[0].from)))
      return{valid:false,reason:'Первый блок маршрута больше не является корневым',path:null,targetNode:target,connections:route};
    for(let i=1;i<route.length;i++)if(!sameId(route[i-1].to,route[i].from))
      return{valid:false,reason:`Связи №${i} и №${i+1} больше не образуют непрерывную цепочку`,path:null,targetNode:target,connections:route};
    if(!sameId(route[route.length-1].to,target.id))
      return{valid:false,reason:'Последняя связь больше не ведёт в целевой блок',path:null,targetNode:target,connections:route};
  }
  const derived=compileDerived(chapterSettings||{});
  let stats={...(initialStats||{})};
  if(derived.length)applyDerivedStats(stats,derived);
  const steps=[];
  let allValid=true;
  for(const conn of route){
    const node=idx.nodeById.get(conn.from);
    const nodeValid=checkRequirements(node?.requirements||[],stats);
    const connValid=checkRequirements(conn.requirements||[],stats);
    if(!nodeValid||!connValid)allValid=false;
    steps.push({nodeId:conn.from,connId:conn.id,nodeValid,connValid});
    stats=getNextStats(stats,conn.consequences||[],derived);}
  const targetValid=checkRequirements(target.requirements||[],stats);
  const path={steps,valid:targetValid,finalStats:stats,isFullyValid:allValid&&targetValid};
  return{valid:true,reason:'',path,targetNode:target,connections:route};}

/** @param {FavoritePath|any} raw @param {TreeNode[]} nodes @param {TreeConnection[]} connections */
export function describeFavoritePath(raw,nodes,connections){
  const rec=normalizeFavoritePath(raw);
  const target=(nodes||[]).find(node=>sameId(node.id,rec.targetNodeId));
  const byId=new Map((connections||[]).map(conn=>[String(conn.id),conn]));
  const labels=rec.connectionIds.map(id=>byId.get(String(id))?.label1||`[${id}]`);
  return{targetTitle:target?.title||`ID ${rec.targetNodeId}`,routeLabel:labels.join(' → ')||'Корневой блок'};}
