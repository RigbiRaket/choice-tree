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
import { reqNumOp, reqTextOp, reqTextJoin, compileDerived, applyDerivedStats } from './stats.js';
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
    const k = String(r.category).trim() + '/' + String(r.stat).trim();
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
    const key = String(e.category).trim() + '/' + String(e.stat).trim();
    const v = typeof e.value === 'number' ? e.value : parseInt(String(e.value || '').replace(/[^\d\-]/g, ''), 10);
    if (!isNaN(v) && v !== 0) nums.push([key, v]);
    if (e.text !== undefined && e.text !== null && String(e.text).trim() !== '') txts.push([key + '_txt', String(e.text).trim()]);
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
  let ops = 0, truncated = false, cap = PATH_VALID_CAP;
  const pushPath = valid => {
    let h = '';
    for (let i = 0; i < steps.length; i++) h += String(steps[i].connId) + ',';
    if (seenHash.has(h)) return;
    seenHash.add(h);
    all.push({ steps: steps.slice(), valid, finalStats: { ...stats } });
  };
  function dfs(nodeId, depth, validOnly) {
    if (++ops > PATH_OP_BUDGET || ((ops & 511) === 0 && performance.now() - t0 > PATH_TIME_BUDGET)) { truncated = true; return; }
    if (depth > 200 || visited.has(nodeId)) return;
    if (canReach.size && !canReach.has(nodeId)) return; // отсечение: цель отсюда недостижима
    const node = nodeById.get(nodeId); if (!node) return;
    const nrq = nodeReq.get(nodeId);
    const nv = nrq ? nrq(stats) : true;
    if (validOnly && !nv) return;
    if (targetConnKey == null && nodeId === targetNodeId) { pushPath(nv); return; }
    const out = outConnsMap.get(nodeId) || []; if (!out.length) return;
    visited.add(nodeId);
    for (let i = 0; i < out.length; i++) {
      const conn = out[i];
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
          for (let d = 0; d < derived.length; d++) savedDrv.push(stats[derived[d].key]);
          applyDerivedStats(/** @type {any} */(stats), derived);
        }
      }
      if (targetConnKey != null && String(conn.id) === targetConnKey) { pushPath(nv); }
      else dfs(conn.to, depth + 1, validOnly);
      if (eff) {
        for (let e = 0; e < eff.nums.length; e++) stats[eff.nums[e][0]] -= eff.nums[e][1];
        if (savedTxt) for (let e = 0; e < eff.txts.length; e++) {
          if (savedTxt[e] === undefined) delete stats[eff.txts[e][0]];
          else stats[eff.txts[e][0]] = savedTxt[e];
        }
        if (savedDrv) for (let d = 0; d < derived.length; d++) stats[derived[d].key] = savedDrv[d];
      }
      steps.pop();
      if (all.length >= cap) truncated = true;
      if (truncated) break;
    }
    visited.delete(nodeId);
  }
  for (let r = 0; r < starts.length && all.length < PATH_VALID_CAP && !truncated; r++)
    dfs(starts[r].id, 0, true);
  // Фаза 2 — полное перечисление (дубликаты отсеет seenHash); если она уложится
  // в бюджеты, результат полный — сбрасываем флаг усечения фазы 1
  ops = 0; cap = PATH_TOTAL_CAP; truncated = false; t0 = performance.now();
  for (let r = 0; r < starts.length && all.length < PATH_TOTAL_CAP && !truncated; r++)
    dfs(starts[r].id, 0, false);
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
