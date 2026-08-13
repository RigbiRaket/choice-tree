// @ts-check
// Общая логика достижений: нормализация маршрута, требования и вычисление
// момента получения на обычном пути и в режиме прохождения.
import {applyDerivedStats,checkRequirements,compileDerived,getNextStats} from './stats.js';
import {matchPathKeyEvents} from './pathfilters.js';
/** @import {Achievement,Path,Stats,TreeConnection} from './types.js' */

/** @param {unknown} a @param {unknown} b */
const sameId=(a,b)=>{
  const an=Number(a),bn=Number(b);
  return Number.isFinite(an)&&Number.isFinite(bn)?an===bn:String(a)===String(b);};

/**
 * Миграционно-совместимая цепочка событий достижения.
 * Старые pathType/pathId становятся единственным событием.
 * @param {Achievement|any} ach
 * @returns {{type:'node'|'conn',id:number|string,label?:string}[]}
 */
export function getAchievementPathEvents(ach){
  if(Array.isArray(ach?.pathEvents))return ach.pathEvents
    .filter(e=>e&&(e.type==='node'||e.type==='conn')&&e.id!==undefined&&e.id!==null&&String(e.id)!=='')
    .map(e=>({type:e.type,id:e.id,...(e.label?{label:String(e.label)}:{})}));
  if((ach?.pathType==='node'||ach?.pathType==='conn')&&ach.pathId!==undefined&&ach.pathId!==null&&String(ach.pathId)!=='')
    return [{type:ach.pathType,id:ach.pathId}];
  return [];
}

/** @param {Achievement|any} ach @returns {Achievement} */
export function normalizeAchievement(ach){
  const src=ach&&typeof ach==='object'?ach:{};
  const events=getAchievementPathEvents(src);
  return /** @type {Achievement} */ ({
    ...src,
    text:String(src.text||''),imgUrl:String(src.imgUrl||''),steamDesc:String(src.steamDesc||''),howToGet:String(src.howToGet||''),
    requirements:Array.isArray(src.requirements)?src.requirements:[],
    pathEvents:events,
    // Legacy-поля сохраняются для старых интеграций, но источником истины является pathEvents.
    pathType:events.length===1?events[0].type:(events.length?'events':null),
    pathId:events.length===1?events[0].id:null,
  });
}

/** @param {any[]|undefined|null} list @returns {Achievement[]} */
export const normalizeAchievements=list=>(Array.isArray(list)?list:[]).map(normalizeAchievement);

/**
 * Префикс пути до блока, где находится достижение.
 * @param {Path} path
 * @param {number|string} overallTargetNodeId
 * @param {number|string} achievementNodeId
 * @returns {{steps:any[],targetNodeId:number|string}|null}
 */
export function getPathPrefixToNode(path,overallTargetNodeId,achievementNodeId){
  const steps=Array.isArray(path?.steps)?path.steps:[];
  const prefix=[];
  for(const step of steps){
    if(sameId(step.nodeId,achievementNodeId))return {steps:prefix,targetNodeId:achievementNodeId};
    prefix.push(step);
  }
  if(sameId(overallTargetNodeId,achievementNodeId))return {steps:prefix,targetNodeId:achievementNodeId};
  return null;
}

/**
 * Статы в момент входа в конкретный блок пути (до исходящего выбора из него).
 * @param {Path} path
 * @param {number|string} overallTargetNodeId
 * @param {number|string} nodeId
 * @param {{initialStats:Stats,connections:TreeConnection[],chapterSettings?:Object,connById?:Map<string,TreeConnection>}} ctx
 * @returns {Stats|null}
 */
export function getStatsAtPathNode(path,overallTargetNodeId,nodeId,ctx){
  const prefix=getPathPrefixToNode(path,overallTargetNodeId,nodeId);
  if(!prefix)return null;
  const derived=compileDerived(ctx.chapterSettings||{});
  let stats={...(ctx.initialStats||{})};
  if(derived.length)applyDerivedStats(stats,derived);
  const byId=ctx.connById||new Map((ctx.connections||[]).map(c=>[String(c.id),c]));
  for(const step of prefix.steps){
    const conn=byId.get(String(step.connId));
    if(conn)stats=getNextStats(stats,conn.consequences||[],derived);
  }
  return stats;
}

/**
 * Получается ли конкретное достижение на пути. Требования проверяются именно
 * в блоке достижения и не влияют на доступность самого пути/переходов.
 * @param {Path} path
 * @param {number|string} overallTargetNodeId
 * @param {{node:{id:number|string},ach:Achievement}} entry
 * @param {{initialStats:Stats,connections:TreeConnection[],chapterSettings?:Object,connById?:Map<string,TreeConnection>}} ctx
 */
export function achievementEarnedOnPath(path,overallTargetNodeId,entry,ctx){
  const prefix=getPathPrefixToNode(path,overallTargetNodeId,entry.node.id);
  if(!prefix)return false;
  const ach=normalizeAchievement(entry.ach);
  const events=getAchievementPathEvents(ach);
  if(events.length&&!matchPathKeyEvents({steps:prefix.steps,valid:true,isFullyValid:true,finalStats:{}},entry.node.id,events))return false;
  const stats=getStatsAtPathNode(path,overallTargetNodeId,entry.node.id,ctx);
  return !!stats&&checkRequirements(ach.requirements||[],stats);
}

/**
 * Подготовить неизменяемые данные достижений для пакетного scoring. Это
 * выполняется один раз перед перебором кандидатов «Максимум достижений».
 * @param {{node:{id:number|string},ach:Achievement}[]} entries
 * @returns {{nodeId:number|string,nodeKey:string,requirements:any[],events:{type:'node'|'conn',id:number|string,label?:string}[]}[]}
 */
export function prepareAchievementPathEntries(entries){
  const out=[];
  for(const entry of Array.isArray(entries)?entries:[]){
    if(!entry?.node)continue;const ach=normalizeAchievement(entry.ach);
    out.push({nodeId:entry.node.id,nodeKey:String(entry.node.id),requirements:ach.requirements||[],events:getAchievementPathEvents(ach)});}
  return out;
}

/**
 * Быстрый пакетный подсчёт достижений на одном пути. В отличие от многократного
 * achievementEarnedOnPath() статистики маршрута проигрываются ровно один раз,
 * поэтому режим «Максимум достижений» не умножает replay пути на число
 * достижений. Семантика остаётся той же: первое посещение блока, ordered path
 * events и requirements проверяются в точке входа в блок достижения.
 * @param {Path} path
 * @param {number|string} overallTargetNodeId
 * @param {{nodeId:number|string,nodeKey:string,requirements:any[],events:{type:'node'|'conn',id:number|string,label?:string}[]}[]} preparedEntries
 * @param {{initialStats:Stats,connections:TreeConnection[],chapterSettings?:Object,connById?:Map<string,TreeConnection>}} ctx
 * @returns {number}
 */
export function countPreparedAchievementsEarnedOnPath(path,overallTargetNodeId,preparedEntries,ctx){
  if(!Array.isArray(preparedEntries)||!preparedEntries.length)return 0;
  const preparedByNode=new Map();
  for(const prepared of preparedEntries){const list=preparedByNode.get(prepared.nodeKey);if(list)list.push(prepared);else preparedByNode.set(prepared.nodeKey,[prepared]);}
  const derived=compileDerived(ctx.chapterSettings||{});
  let stats={...(ctx.initialStats||{})};if(derived.length)applyDerivedStats(stats,derived);
  const byId=ctx.connById||new Map((ctx.connections||[]).map(c=>[String(c.id),c]));
  const prefix=[],seenNodes=new Set();let count=0;
  const evaluate=nodeId=>{
    const key=String(nodeId);if(seenNodes.has(key))return;seenNodes.add(key);
    const list=preparedByNode.get(key);if(!list?.length)return;
    const prefixPath={steps:prefix,valid:true,isFullyValid:true,finalStats:{}};
    for(const prepared of list){
      if(prepared.events.length&&!matchPathKeyEvents(prefixPath,prepared.nodeId,prepared.events))continue;
      if(checkRequirements(prepared.requirements,stats))count++;}};
  for(const step of Array.isArray(path?.steps)?path.steps:[]){
    evaluate(step.nodeId);
    const conn=byId.get(String(step.connId));if(conn)stats=getNextStats(stats,conn.consequences||[],derived);
    prefix.push(step);}
  evaluate(overallTargetNodeId);
  return count;
}

/** Convenience wrapper kept for callers/tests that do not precompile entries. */
export function countAchievementsEarnedOnPath(path,overallTargetNodeId,entries,ctx){
  return countPreparedAchievementsEarnedOnPath(path,overallTargetNodeId,prepareAchievementPathEntries(entries),ctx);
}

/**
 * Путь из истории walkthrough до текущего блока.
 * @param {{steps:{nodeId:number|string,connId:string|null,stats:Stats}[],currentStep:number}} state
 */
export function walkthroughPath(state){
  const visible=(state?.steps||[]).slice(0,(state?.currentStep??-1)+1);
  const steps=[];
  for(let i=0;i+1<visible.length;i++)if(visible[i+1].connId!==null)
    steps.push({nodeId:visible[i].nodeId,connId:visible[i+1].connId,connValid:true,nodeValid:true});
  return {steps,targetNodeId:visible.at(-1)?.nodeId,valid:true,isFullyValid:true,finalStats:visible.at(-1)?.stats||{}};
}

/** @param {Achievement} ach @param {number|string} nodeId @param {any} state */
export function achievementEarnedInWalkthrough(ach,nodeId,state){
  const current=state?.steps?.[state.currentStep];
  if(!current||!sameId(current.nodeId,nodeId))return false;
  const normalized=normalizeAchievement(ach),wt=walkthroughPath(state);
  const events=getAchievementPathEvents(normalized);
  return (!events.length||matchPathKeyEvents(wt,nodeId,events))
    &&checkRequirements(normalized.requirements||[],current.stats||{});
}
