// @ts-check
// src/model/diagnostics.js — диагностика дерева: недостижимые блоки, тупики,
// анализ блокирующих требований (этап 6.1).
// Чистый модуль: использует pathfinder и livegraph, не знает о UI.

import {getPathsToNode} from './livegraph.js';
import {compileReqs} from './pathfinder.js';
import {formatRequirement} from './stats.js';
/** @import {TreeNode, TreeConnection, Stats, PathStep} from './types.js' */

/**
 * Диагностирует дерево: находит недостижимые блоки, тупики.
 * @param {TreeNode[]} nodes
 * @param {TreeConnection[]} connections
 * @param {Map<number|string, TreeConnection[]>} outConnsMap
 * @returns {{unreachable: TreeNode[], deadends: TreeNode[]}}
 */
export function analyzeDiagnostics(nodes, connections, outConnsMap) {
  const unreachable = [];
  const deadends = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const paths = getPathsToNode(node.id);

    // Недостижимый блок: нет ни одного доступного пути
    const hasValidPath = paths.some(p => p.isFullyValid);
    if (!hasValidPath && paths.length > 0) {
      unreachable.push(node);
    }

    // Тупик: нет исходящих связей (не считая custom)
    const out = outConnsMap.get(node.id) || [];
    const hasTreeOut = out.some(c => !c.isCustomLink);
    if (!hasTreeOut && hasValidPath) {
      deadends.push(node);
    }
  }

  return {unreachable, deadends};
}

/**
 * Для недоступного пути: находит первый провалившийся чек (шаг и причину).
 * @param {{steps: PathStep[], valid: boolean, finalStats: Stats}} path
 * @param {Map<number|string, TreeNode>} nodeById
 * @param {Map<number|string, TreeConnection>} connById
 * @returns {{stepIndex: number, reason: string, details: string} | null}
 */
export function findFirstFailedCheck(path, nodeById, connById) {
  if (path.valid) return null;

  for (let i = 0; i < path.steps.length; i++) {
    const step = path.steps[i];

    // Проверяем требования узла
    if (!step.nodeValid) {
      const node = nodeById.get(step.nodeId);
      if (node && node.requirements && node.requirements.length > 0) {
        return {
          stepIndex: i,
          reason: 'node',
          details: formatRequirements(node.requirements)
        };
      }
    }

    // Проверяем требования связи
    if (!step.connValid) {
      const conn = connById.get(step.connId);
      if (conn && conn.requirements && conn.requirements.length > 0) {
        return {
          stepIndex: i,
          reason: 'connection',
          details: formatRequirements(conn.requirements)
        };
      }
    }
  }

  return null;
}

/**
 * Форматирует требования в читаемую строку.
 * @param {import('./types.js').Requirement[]} reqs
 * @returns {string}
 */
function formatRequirements(reqs) {
  if (!reqs || !reqs.length) return '';
  const parts = [];
  for (let i = 0; i < reqs.length; i++) {
    const r = reqs[i];
    if (!r.category || !r.stat) continue;
    const join = i > 0 ? (r.joinOp === 'or' ? ' ИЛИ ' : ' И ') : '';
    // Общий формат (Проблемы8: раздельные операторы текста/числа)
    parts.push(`${join}${r.category}/${formatRequirement(r)}`);
  }
  return parts.join('');
}
