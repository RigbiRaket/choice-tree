// @ts-check
// Поиск путей по дереву. Чистый модуль: контекст графа приходит аргументом.
// При сильно связанных графах (много custom-связей) число путей растёт экспоненциально
// (в реальных проектах — сотни тысяч), перечислять все — зависание на каждый клик.
// Поиск идёт в две фазы:
//   Фаза 1 — только ДОСТУПНЫЕ пути: DFS идёт исключительно по шагам, где требования
//     выполнены с учётом накопленных эффектов. Гарантирует, что доступные пути
//     будут найдены, если они существуют (не вытесняются лимитом).
//   Фаза 2 — любые пути (для показа недоступных), с дедупликацией против фазы 1.
// Оба прохода ограничены лимитом путей, бюджетом операций и бюджетом времени.
// Требования/эффекты прекомпилируются один раз на вызов (парсинг значений, ключи
// статов) — внутри DFS остаются только сравнения чисел и сложения.
import { getRootNodes } from './graph.js';
import { reqNumOp, reqTextOp, reqTextJoin, compileDerived, applyDerivedStats, statKey, legacyStatKey, effectNumber } from './stats.js';
/** @import {TreeNode, TreeConnection, Requirement, Consequence, Stats, Path, PathStep, PathList, CompiledDerived} from './types.js' */

export const PATH_VALID_CAP = 400;
export const PATH_TOTAL_CAP = 800;
export const PATH_TIME_BUDGET = 50;    // мс реального времени на фазу; клик = максимум ~2 бюджета
export const PATH_OP_BUDGET = 2000000;

/**
 * Компилирует требования в предикат от статов; null — «всегда доступно».
 * @param {Requirement[]|undefined|null} reqs
 * @returns {((s: Stats) => boolean) | null}
 */
export function compileReqs(reqs) {
  if (!reqs || !Array.isArray(reqs) || !reqs.length) return null;
  const TRUE = () => true;
  const parts = reqs.map(r => {
    const j = (r && r.joinOp) || 'and';
    if (!r || !r.category || !r.stat) return { j, f: TRUE };
    const k = statKey(r);
    const kt = k + '_txt';
    const txt = (r.text !== undefined && r.text !== null && String(r.text).trim() !== '') ? String(r.text).trim().toLowerCase() : null;
    const rv = typeof r.value === 'number' ? r.value : parseInt(String(r.value || '').replace(/[^\d\-]/g, ''), 10);
    // Проблемы8: раздельные операторы — числовой (operator) и текстовый (textOp: только =/≠)
    const op = reqNumOp(r), top = reqTextOp(r);
    const num = op === '>' ? s => (s[k] || 0) > rv : op === '<' ? s => (s[k] || 0) < rv : (op === '<=' || op === '≤') ? s => (s[k] || 0) <= rv : (op === '=' || op === '==') ? s => (s[k] || 0) === rv : (op === '!=' || op === '≠') ? s => (s[k] || 0) !== rv : s => (s[k] || 0) >= rv;
    const text = txt === null ? null
      : (top === '!=' || top === '≠') ? s => String(s[kt] || '').trim().toLowerCase() !== txt
      : s => String(s[kt] || '').trim().toLowerCase() === txt;
    // Пустое число (value==='') → isNaN(rv) → условие про число не учитывается
    // (Проблемы7 п.7). «Текст и число»: обе части соединяются связкой textJoin (Проблемы8).
    let f;
    if (r.type === 'text') f = text || TRUE;
    else if (r.type === 'number' || r.type === 'flag') f = isNaN(rv) ? TRUE : num; // flag (5.2) — числовой 0/1
    else if (text && !isNaN(rv)) f = reqTextJoin(r) === 'or' ? s => num(s) || text(s) : s => num(s) && text(s);
    else if (text) f = text;
    else if (!isNaN(rv)) f = num;
    else f = TRUE;
    return { j, f };
  });
  if (parts.length === 1) return parts[0].f;
  return s => {
    let res = parts[0].f(s);
    for (let i = 1; i < parts.length; i++)
      res = parts[i].j === 'or' ? res || parts[i].f(s) : res && parts[i].f(s);
    return res;
  };
}

/**
 * Компилирует эффекты: числовые дельты [ключ, дельта] и текстовые установки
 * [ключ_txt, текст] (Проблемы7 п.5/6: раньше текст эффектов вдоль пути не
 * накапливался, и текстовые требования всегда проваливались). null — эффектов нет.
 * @param {Consequence[]|undefined|null} consequences
 * @returns {{nums:[string, number][], txts:[string, string][]} | null}
 */
export function compileEffs(consequences) {
  if (!consequences || !consequences.length) return null;
  /** @type {[string, number][]} */
  const nums = [];
  /** @type {[string, string][]} */
  const txts = [];
  for (let i = 0; i < consequences.length; i++) {
    const e = consequences[i];
    if (!e || !e.category || !e.stat) continue;
    const key = statKey(e), legacy = legacyStatKey(e);
    const keys = legacy && legacy !== key ? [key, legacy] : [key];
    const v = effectNumber(e.value);
    keys.forEach(k => {
      if (v !== 0) nums.push([k, v]);
      if (e.text !== undefined && e.text !== null && String(e.text).trim() !== '') txts.push([k + '_txt', String(e.text).trim()]);
    });
  }
  return (nums.length || txts.length) ? { nums, txts } : null;
}

/**
 * @typedef {Object} PathCtx Контекст графа для поиска путей
 * @property {TreeNode[]} nodes
 * @property {TreeConnection[]} connections
 * @property {Stats} initialStats
 * @property {Map<number|string, TreeNode>} nodeById
 * @property {Map<number|string, TreeConnection[]>} outConnsMap
 * @property {Map<number|string, TreeConnection[]>} inConnsMap
 * @property {Object<string, any>} [chapterSettings] схема статов — для производных (Проблемы9 задача 1)
 * @property {number} [pathTimeBudget] диагностический бюджет времени
 * @property {number} [pathOpBudget] диагностический бюджет операций
 * @property {number} [pathValidCap] диагностический лимит допустимых путей
 * @property {number} [pathTotalCap] диагностический общий лимит путей
 * @property {(number|string)[]} [requiredConnIds] обязательная цепочка связей для диагностики
 * @property {{type:'node'|'conn',id:number|string}[]} [requiredKeyEvents] обязательная смешанная цепочка ключевых событий
 * @property {string[]} [pathPreferStats] показатели для приоритетного диагностического обхода
 * @property {'max'|'min'} [pathPreferDirection] направление приоритета эффектов
 */

/**
 * Двухфазный поиск путей до узла (targetNodeId) или связи (targetConnKey).
 * @param {PathCtx} ctx
 * @param {number|string|null} targetNodeId
 * @param {string|null} targetConnKey
 * @returns {PathList}
 */
export function collectPaths(ctx, targetNodeId, targetConnKey) {
  const { nodes, connections, initialStats, nodeById, outConnsMap, inConnsMap } = ctx;
  const timeBudget=Number(ctx.pathTimeBudget)||PATH_TIME_BUDGET;
  const opBudget=Number(ctx.pathOpBudget)||PATH_OP_BUDGET;
  const starts = getRootNodes(nodes, inConnsMap);
  /** @type {PathList} */
  const all = /** @type {PathList} */ ([]);
  const seenHash = new Set();
  const steps = [];
  const visited = new Set();
  // Прекомпиляция проверок и эффектов; отсутствие в Map = «всегда true»/«нет эффектов»
  const nodeReq = new Map(), connReq = new Map(), connEff = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const rq = compileReqs(nodes[i].requirements);
    if (rq) nodeReq.set(nodes[i].id, rq);
  }
  for (let i = 0; i < connections.length; i++) {
    const c = connections[i];
    const rq = compileReqs(c.requirements); if (rq) connReq.set(c.id, rq);
    const ef = compileEffs(c.consequences); if (ef) connEff.set(c.id, ef);
  }
  // Один мутируемый объект статов + откат при возврате из ветки вместо клона
  // на каждом шаге DFS; копия делается только при записи готового пути.
  /** @type {Object<string, number>} */
  const stats = /** @type {any} */ ({ ...initialStats });
  // Производные статы (Проблемы9 задача 1): компилируются один раз на вызов,
  // пересчитываются после эффектов каждого шага. Их обычно единицы — дешёво.
  const derived = compileDerived(ctx.chapterSettings || {});
  if (derived.length) applyDerivedStats(/** @type {any} */(stats), derived);
  // Обратная достижимость (Проблемы7 п.5/6/9): узлы, из которых цель вообще
  // достижима. Без этого DFS выжигал бюджет на посторонних поддеревьях и
  // «не находил» существующие пути к дальним целям (недетерминизм на бюджете).
  const targetAnchor = targetConnKey != null
    ? connections.find(c => String(c.id) === targetConnKey)?.from
    : targetNodeId;
  const canReach = new Set();
  if (targetAnchor !== undefined && targetAnchor !== null) {
    canReach.add(targetAnchor);
    const queue = [targetAnchor];
    while (queue.length) {
      const n = queue.pop();
      const inn = inConnsMap.get(n) || [];
      for (let i = 0; i < inn.length; i++)
        if (!canReach.has(inn[i].from)) { canReach.add(inn[i].from); queue.push(inn[i].from); }
    }
  }
  let t0 = performance.now();
  const sameNodeId=(a,b)=>{
    const an=Number(a),bn=Number(b);
    return Number.isFinite(an)&&Number.isFinite(bn)?an===bn:String(a)===String(b);};
  const legacyRequired=(ctx.requiredConnIds||[]).map(id=>({type:'conn',id}));
  const requiredEvents=(Array.isArray(ctx.requiredKeyEvents)&&ctx.requiredKeyEvents.length
    ?ctx.requiredKeyEvents:legacyRequired)
    .filter(event=>event&&(event.type==='node'||event.type==='conn'))
    .map(event=>({type:event.type,id:event.id}));
  const connByKey=new Map(connections.map(conn=>[String(conn.id),conn]));
  const requiredConnSet=new Set(requiredEvents.filter(event=>event.type==='conn').map(event=>String(event.id)));
  // Для каждого ещё не выбранного события заранее знаем, из каких блоков оно
  // структурно достижимо. Это направляет DFS к ранней связи даже тогда, когда
  // обычный список путей был усечён до первых 800 комбинаций.
  const requiredReach=requiredEvents.map(event=>{
    const anchor=event.type==='conn'?connByKey.get(String(event.id))?.from:event.id;
    const reach=new Set();
    if(anchor===undefined||anchor===null)return reach;
    reach.add(anchor);
    const queue=[anchor];
    while(queue.length){
      const current=queue.pop();
      const incoming=inConnsMap.get(current)||[];
      for(let i=0;i<incoming.length;i++)if(!reach.has(incoming[i].from)){
        reach.add(incoming[i].from);queue.push(incoming[i].from);}}
    return reach;});
  const preferStats=new Set(ctx.pathPreferStats||[]);
  const preferDirection=ctx.pathPreferDirection==='min'?'min':'max';
  // Целевой эвристический порядок не меняет семантику DFS, но ставит первыми ветви,
  // влияющие на требуемый показатель (включая операнды формулы/продолжения).
  const targetEntity=targetConnKey!=null?connections.find(c=>String(c.id)===targetConnKey):nodeById.get(targetNodeId);
  const preferredKeys=new Set((targetEntity?.requirements||[]).map(statKey));
  for(let pass=0;pass<derived.length;pass++)for(const item of derived)if(preferredKeys.has(item.key))for(const key of item.operandKeys)preferredKeys.add(key);
  const preferredNames=new Set(preferStats);
  Object.values(ctx.chapterSettings||{}).forEach(cs=>(cs.categories||[]).forEach(cat=>(cat.stats||[]).forEach(st=>{if(st?.id&&preferredKeys.has('@'+st.id))preferredNames.add(st.name);})));
  const connScore=c=>(c.consequences||[]).reduce((sum,e)=>{
    const preferred=preferredNames.has(e.stat)||preferredKeys.has(statKey(e));
    return sum+(preferred?effectNumber(e.value)+(e.text?5:0):0);},0);
  const comparePreferred=(a,b)=>preferDirection==='min'?connScore(a)-connScore(b):connScore(b)-connScore(a);
  const validCap=Number.isFinite(ctx.pathValidCap)?Math.max(1,ctx.pathValidCap):PATH_VALID_CAP;
  const totalCap=Number.isFinite(ctx.pathTotalCap)?Math.max(validCap,ctx.pathTotalCap):PATH_TOTAL_CAP;
  let ops = 0, truncated = false, cap = validCap;
  const pushPath = valid => {
    let h = '';
    for (let i = 0; i < steps.length; i++) h += String(steps[i].connId) + ',';
    if (seenHash.has(h)) return;
    seenHash.add(h);
    all.push({ steps: steps.slice(), valid, finalStats: { ...stats } });
  };
  function dfs(nodeId, depth, validOnly, requiredPos) {
    if (++ops > opBudget || ((ops & 511) === 0 && performance.now() - t0 > timeBudget)) { truncated = true; return; }
    if (depth > 200 || visited.has(nodeId)) return;
    if (canReach.size && !canReach.has(nodeId)) return; // отсечение: цель отсюда недостижима
    const node = nodeById.get(nodeId); if (!node) return;
    let eventPos=requiredPos;
    const nodeEvent=requiredEvents[eventPos];
    if(nodeEvent?.type==='node'&&sameNodeId(nodeEvent.id,nodeId))eventPos++;
    const nextReach=requiredReach[eventPos];
    if(nextReach&&nextReach.size&&!nextReach.has(nodeId))return;
    const nrq = nodeReq.get(nodeId);
    const nv = nrq ? nrq(stats) : true;
    if (validOnly && !nv) return;
    if (targetConnKey == null && sameNodeId(nodeId,targetNodeId)) {
      if(eventPos===requiredEvents.length)pushPath(nv);
      return; }
    const rawOut = outConnsMap.get(nodeId) || []; if (!rawOut.length) return;
    const out=preferredNames.size?[...rawOut].sort(comparePreferred):rawOut;
    visited.add(nodeId);
    for (let i = 0; i < out.length; i++) {
      const conn = out[i],nextEvent=requiredEvents[eventPos];
      const expectedConn=nextEvent?.type==='conn'?connByKey.get(String(nextEvent.id)):null;
      // Достигнув исходного блока обязательной связи, не расходуем бюджет на
      // соседние варианты. Выбранную связь также нельзя пройти раньше своей
      // позиции в пользовательской цепочке.
      if(expectedConn&&sameNodeId(nodeId,expectedConn.from)&&String(conn.id)!==String(nextEvent.id))continue;
      if(requiredConnSet.has(String(conn.id))&&!(nextEvent?.type==='conn'&&String(conn.id)===String(nextEvent.id)))continue;
      const nextRequiredPos=nextEvent?.type==='conn'&&String(conn.id)===String(nextEvent.id)?eventPos+1:eventPos;
      const crq = connReq.get(conn.id);
      const cv = crq ? crq(stats) : true;
      if (validOnly && !cv) continue;
      steps.push({ nodeId, connId: conn.id, connValid: cv, nodeValid: nv });
      const eff = connEff.get(conn.id);
      let savedTxt = null, savedDrv = null;
      if (eff) {
        for (let e = 0; e < eff.nums.length; e++) stats[eff.nums[e][0]] = (stats[eff.nums[e][0]] || 0) + eff.nums[e][1];
        // Текстовые эффекты перезаписывают значение — запоминаем прежнее для отката
        if (eff.txts.length) {
          savedTxt = [];
          for (let e = 0; e < eff.txts.length; e++) {
            savedTxt.push(stats[eff.txts[e][0]]);
            stats[eff.txts[e][0]] = /** @type {any} */ (eff.txts[e][1]);
          }
        }
        // Производные (Проблемы9 задача 1): пересчёт из новых значений операндов;
        // прежние значения запоминаем для отката при возврате из ветки
        if (derived.length) {
          savedDrv = [];
          for (let d = 0; d < derived.length; d++) {
            const item=derived[d],restoreLegacy=!!item.legacyKey&&!item.operandKeys.includes(item.legacyKey);
            savedDrv.push([stats[item.key],restoreLegacy?stats[item.legacyKey]:undefined,restoreLegacy,stats[item.key+'_txt'],restoreLegacy?stats[item.legacyKey+'_txt']:undefined]);}
          applyDerivedStats(/** @type {any} */(stats), derived);
        }
      }
      if (targetConnKey != null && String(conn.id) === targetConnKey) {
        let terminalPos=nextRequiredPos;
        const terminalEvent=requiredEvents[terminalPos];
        if(terminalEvent?.type==='node'&&sameNodeId(terminalEvent.id,conn.to))terminalPos++;
        if(terminalPos===requiredEvents.length)pushPath(nv); }
      else dfs(conn.to, depth + 1, validOnly, nextRequiredPos);
      if (eff) {
        for (let e = 0; e < eff.nums.length; e++) stats[eff.nums[e][0]] -= eff.nums[e][1];
        if (savedTxt) for (let e = 0; e < eff.txts.length; e++) {
          if (savedTxt[e] === undefined) delete stats[eff.txts[e][0]];
          else stats[eff.txts[e][0]] = savedTxt[e];
        }
        if (savedDrv) for (let d = 0; d < derived.length; d++) {
          const item=derived[d],saved=savedDrv[d];
          stats[item.key] = saved[0];
          if (saved[2] && item.legacyKey) stats[item.legacyKey] = saved[1];
          if(saved[3]===undefined)delete stats[item.key+'_txt'];else stats[item.key+'_txt']=saved[3];
          if(saved[2]&&item.legacyKey){if(saved[4]===undefined)delete stats[item.legacyKey+'_txt'];else stats[item.legacyKey+'_txt']=saved[4];}
        }
      }
      steps.pop();
      if (all.length >= cap) truncated = true;
      if (truncated) break;
    }
    visited.delete(nodeId);
  }
  for (let r = 0; r < starts.length && all.length < validCap && !truncated; r++)
    dfs(starts[r].id, 0, true, 0);
  // Фаза 2 — полное перечисление (дубликаты отсеет seenHash); если она уложится
  // в бюджеты, результат полный — сбрасываем флаг усечения фазы 1
  const validPhaseTruncated=truncated;
  ops = 0; cap = totalCap; truncated = false; t0 = performance.now(); let totalPhaseRan=false;
  for (let r = 0; r < starts.length && all.length < totalCap && !truncated; r++){
    totalPhaseRan=true;dfs(starts[r].id, 0, false, 0);}
  if(validPhaseTruncated&&!totalPhaseRan)truncated=true;
  const connOrder=new Map(connections.map((c,i)=>[String(c.id),i]));
  all.sort((a,b)=>{const n=Math.min(a.steps.length,b.steps.length);for(let i=0;i<n;i++){const d=(connOrder.get(String(a.steps[i].connId))??0)-(connOrder.get(String(b.steps[i].connId))??0);if(d)return d;}return a.steps.length-b.steps.length;});
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    let fv = p.valid;
    if (fv) for (let s = 0; s < p.steps.length; s++) {
      const st = p.steps[s];
      if (!st.connValid || !st.nodeValid) { fv = false; break; }
    }
    p.isFullyValid = fv;
  }
  all.truncated = truncated;
  return all;
}
