// @ts-check
// Граф дерева: индексы по nodes/connections, сигнатура структуры, корни.
// Модуль чистый: никакого состояния, всё приходит аргументами.
/** @import {TreeNode, TreeConnection, Stats} from './types.js' */

/**
 * @typedef {Object} GraphIndexes
 * @property {Map<number|string, TreeNode>} nodeById
 * @property {Map<string, TreeConnection>} connById
 * @property {Map<number|string, TreeConnection[]>} outConnsMap
 * @property {Map<number|string, TreeConnection[]>} inConnsMap
 * @property {Map<number|string, (number|string)[]>} treeChildrenMap
 */

/**
 * @param {TreeNode[]} nodes
 * @param {TreeConnection[]} connections
 * @returns {GraphIndexes}
 */
export function buildIndexes(nodes, connections) {
  const nodeById = new Map();          // id -> Node
  const connById = new Map();          // String(id) -> Connection
  const outConnsMap = new Map();       // fromId -> Connection[]  (все связи)
  const inConnsMap = new Map();        // toId -> Connection[]    (все связи)
  const treeChildrenMap = new Map();   // fromId -> [toId] (без customLink, уникальные)
  for (let i = 0; i < nodes.length; i++) nodeById.set(nodes[i].id, nodes[i]);
  for (let i = 0; i < connections.length; i++) {
    const c = connections[i];
    connById.set(String(c.id), c);
    let o = outConnsMap.get(c.from); if (!o) { o = []; outConnsMap.set(c.from, o); } o.push(c);
    let inn = inConnsMap.get(c.to); if (!inn) { inn = []; inConnsMap.set(c.to, inn); } inn.push(c);
    if (!c.isCustomLink) {
      let t = treeChildrenMap.get(c.from); if (!t) { t = []; treeChildrenMap.set(c.from, t); }
      if (t.indexOf(c.to) === -1) t.push(c.to);
    }
  }
  return { nodeById, connById, outConnsMap, inConnsMap, treeChildrenMap };
}

// Сигнатура того, от чего зависят пути: структура связей, требования, эффекты,
// initialStats, формулы производных статов (Проблемы9 задача 1 — динамические
// формулы не видны через initialStats, без них правка формулы не сбросит кэш).
/**
 * @param {TreeNode[]} nodes
 * @param {TreeConnection[]} connections
 * @param {Stats} initialStats
 * @param {Object<string, any>} [chapterSettings]
 * @returns {string}
 */
export function graphSig(nodes, connections, initialStats, chapterSettings) {
  let sig = '';
  for (let i = 0; i < connections.length; i++) {
    const c = connections[i];
    sig += c.from + '>' + c.to;
    if (c.requirements && c.requirements.length) sig += 'r' + JSON.stringify(c.requirements);
    if (c.consequences && c.consequences.length) sig += 'e' + JSON.stringify(c.consequences);
    sig += '|';
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.requirements && n.requirements.length) sig += 'n' + n.id + ':' + JSON.stringify(n.requirements) + '|';
  }
  sig += JSON.stringify(initialStats);
  if (chapterSettings) {
    Object.entries(chapterSettings).forEach(([ch, cs]) => {
      (cs.categories || []).forEach(cat => {
        (cat.stats || []).forEach(st => {
          if (st && typeof st === 'object' && st.derived)
            sig += 'd' + ch + '/' + (cat.category || '') + '/' + (st.name || '') + ':' + JSON.stringify(st.derived) + '|';
        });
      });
    });
  }
  return sig;
}

// Корни: узлы без входящих tree-связей (custom-связи не считаются).
/**
 * @param {TreeNode[]} nodes
 * @param {Map<number|string, TreeConnection[]>} inConnsMap
 * @returns {TreeNode[]}
 */
export function getRootNodes(nodes, inConnsMap) {
  const roots = [];
  for (let i = 0; i < nodes.length; i++) {
    const inn = inConnsMap.get(nodes[i].id) || [];
    let hasTreeIn = false;
    for (let j = 0; j < inn.length; j++) if (!inn[j].isCustomLink) { hasTreeIn = true; break; }
    if (!hasTreeIn) roots.push(nodes[i]);
  }
  return roots.length ? roots : (nodes.length ? [nodes[0]] : []);
}
