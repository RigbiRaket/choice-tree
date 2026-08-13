// @ts-check
// Диагностическая трассировка конкретного пути/цели: состояние до каждого
// требования, результат проверки и первая блокировка. Чистый модуль без DOM.
import {collectPaths,compileReqs} from './pathfinder.js';
import {getRootNodes} from './graph.js';
import {compileDerived,applyDerivedStats,getNextStats,statKey,legacyStatKey,formatRequirement} from './stats.js';
/** @import {Path, Stats, Requirement, TreeNode, TreeConnection} from './types.js' */

/** @param {Requirement[]} reqs @param {Stats} stats */
function inspectRequirements(reqs,stats){
  const items=(reqs||[]).map(req=>{
    const key=statKey(req),legacy=legacyStatKey(req);
    const actualNum=stats[key]??stats[legacy]??0;
    const actualText=stats[key+'_txt']??stats[legacy+'_txt']??'';
    const check=compileReqs([req]);
    return{requirement:formatRequirement(req),key,legacyKey:legacy,actualNum,actualText,passed:check?check(stats):true};});
  const combined=compileReqs(reqs);
  return{passed:combined?combined(stats):true,items};}

/**
 * @param {{initialStats:Stats,chapterSettings?:Object<string,any>,nodeById:Map<any,TreeNode>,connById:Map<string,TreeConnection>}} ctx
 * @param {Path} path
 */
export function tracePath(ctx,path){
  const derived=compileDerived(ctx.chapterSettings||{});
  let stats={...(ctx.initialStats||{})};
  if(derived.length)applyDerivedStats(stats,derived);
  const steps=[],route=[],firstFailure={value:null};
  for(let i=0;i<(path.steps||[]).length;i++){
    const step=path.steps[i],node=ctx.nodeById.get(step.nodeId),conn=ctx.connById.get(String(step.connId));
    if(!node||!conn)continue;
    const nodeCheck=inspectRequirements(node.requirements||[],stats);
    const connCheck=inspectRequirements(conn.requirements||[],stats);
    const before={...stats};
    if(!firstFailure.value&&!nodeCheck.passed)firstFailure.value={stepIndex:i,kind:'node',entityId:node.id,title:node.title||'',check:nodeCheck};
    if(!firstFailure.value&&!connCheck.passed)firstFailure.value={stepIndex:i,kind:'connection',entityId:conn.id,title:conn.label1||'',from:conn.from,to:conn.to,check:connCheck};
    stats=getNextStats(stats,conn.consequences,derived);
    route.push({nodeId:node.id,connId:conn.id,label:conn.label1||'',to:conn.to});
    steps.push({index:i,nodeId:node.id,connId:conn.id,label:conn.label1||'',nodeCheck,connCheck,before,after:{...stats}});}
  return{isFullyValid:!!path.isFullyValid,route,firstFailure:firstFailure.value,finalStats:{...stats},steps};}

/**
 * @param {{nodes:TreeNode[],connections:TreeConnection[],initialStats:Stats,chapterSettings?:Object<string,any>,nodeById:Map<any,TreeNode>,connById:Map<string,TreeConnection>,outConnsMap:Map<any,TreeConnection[]>,inConnsMap:Map<any,TreeConnection[]>}} ctx
 * @param {{nodeId?:number|string,connId?:number|string,maxTraces?:number,statsKeys?:string[],validOnly?:boolean}} target
 */
export function traceTarget(ctx,target){
  const connId=target.connId===undefined?null:String(target.connId);
  const paths=collectPaths(ctx,target.nodeId??null,connId);
  const validPaths=paths.filter(p=>p.isFullyValid),tracePaths=target.validOnly?validPaths:paths;
  const traces=tracePaths.slice(0,target.maxTraces||tracePaths.length).map(path=>tracePath(ctx,path));
  const statValues={};
  for(const key of target.statsKeys||[]){
    const values=validPaths.map(p=>p.finalStats[key]).filter(v=>v!==undefined);
    const nums=values.filter(v=>typeof v==='number'&&Number.isFinite(v)).map(Number);
    statValues[key]={values:[...new Set(values.map(String))],min:nums.length?Math.min(...nums):null,max:nums.length?Math.max(...nums):null};}
  return{target:{nodeId:target.nodeId??null,connId},total:paths.length,valid:validPaths.length,truncated:!!paths.truncated,statValues,traces};}
/**
 * Построить кратчайший структурный путь через заданную последовательность связей
 * и трассировать реальные требования/эффекты на нём. Требования не влияют на BFS:
 * их первая блокировка будет явно показана в результате.
 * @param {any} ctx
 * @param {(number|string)[]} orderedConnIds
 */
export function traceConnectionChain(ctx,orderedConnIds){
  const mandatory=orderedConnIds.map(id=>ctx.connById.get(String(id)));
  if(mandatory.some(c=>!c))return null;
  const findSegment=(starts,goal)=>{
    const queue=starts.map(id=>({id,edges:[]})),seen=new Set(starts);
    for(let qi=0;qi<queue.length;qi++){
      const cur=queue[qi];if(cur.id===goal)return cur.edges;
      for(const conn of ctx.outConnsMap.get(cur.id)||[]){
        if(seen.has(conn.to))continue;seen.add(conn.to);queue.push({id:conn.to,edges:[...cur.edges,conn]});}}
    return null;};
  let starts=getRootNodes(ctx.nodes,ctx.inConnsMap).map(n=>n.id),edges=[];
  for(const conn of mandatory){
    const segment=findSegment(starts,conn.from);if(!segment)return null;
    edges.push(...segment,conn);starts=[conn.to];}
  const path={steps:edges.map(conn=>({nodeId:conn.from,connId:conn.id,connValid:true,nodeValid:true})),valid:false,isFullyValid:false,finalStats:{}};
  const traced=tracePath(ctx,path);
  traced.isFullyValid=!traced.firstFailure;
  return traced;}
