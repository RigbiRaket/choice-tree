// @ts-check
// src/model/diagnostics.js — диагностика дерева: недостижимые блоки, тупики,
// анализ блокирующих требований (этап 6.1).
// Чистый модуль: использует pathfinder и livegraph, не знает о UI.

import {getPathsToNode,getDiagnosticPathsToNode,getDiagnosticPathsToNodeAsync} from './livegraph.js';
import {compileReqs} from './pathfinder.js';
import {formatRequirement} from './stats.js';
/** @import {TreeNode, TreeConnection, Stats, PathStep, Path} from './types.js' */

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
 * Асинхронный вариант для UI панели «Проблемы». Поиск путей выполняется через
 * существующий worker, а в fallback-режиме периодически отдаёт управление
 * event loop, поэтому большой проект не блокирует вкладку на несколько секунд.
 * @param {TreeNode[]} nodes
 * @param {TreeConnection[]} connections
 * @param {Map<number|string, TreeConnection[]>} outConnsMap
 * @param {(progress:{unreachable: TreeNode[], deadends: TreeNode[], blockedPathByNodeId: Map<number|string, Path>, processed:number, total:number})=>void} [onProgress]
 * @returns {Promise<{unreachable: TreeNode[], deadends: TreeNode[], blockedPathByNodeId: Map<number|string, Path>}>}
 */
export async function analyzeDiagnosticsAsync(nodes, connections, outConnsMap, onProgress) {
  const unreachable=[];
  const deadends=[];
  /** @type {Map<number|string, Path>} */
  const blockedPathByNodeId=new Map();
  let preferAsync=true;
  for(let i=0;i<nodes.length;i++){
    // Отдельный macrotask перед каждым узлом гарантирует отрисовку панели даже
    // если Worker недоступен и collectPathsAsync временно использует sync fallback.
    await new Promise(resolve=>setTimeout(resolve,0));
    const node=nodes[i];
    let paths;
    if(preferAsync){
      let timeoutId;
      try{
        paths=await Promise.race([
          getDiagnosticPathsToNodeAsync(node.id),
          new Promise((_,reject)=>{timeoutId=setTimeout(()=>reject(new Error('diagnostics worker timeout')),1500);})
        ]);
      }catch(err){
        // Если worker упал или завис на конкретном проекте, не оставляем панель
        // навечно на «Анализ проблем…». После первого сбоя весь текущий запуск
        // продолжает sync-fallback с отдачей event loop между узлами.
        preferAsync=false;
        await new Promise(resolve=>setTimeout(resolve,0));
        paths=getDiagnosticPathsToNode(node.id);
      }finally{if(timeoutId)clearTimeout(timeoutId);}
    }else paths=getDiagnosticPathsToNode(node.id);
    const hasValidPath=paths.some(p=>p.isFullyValid);
    if(!hasValidPath&&paths.length>0){
      unreachable.push(node);
      // Сохраняем уже найденный невалидный путь для UI. Панель не должна
      // запускать второй worker-запрос для той же вершины после завершения
      // общего анализа: именно этот повторный запрос мог зависнуть при первом
      // открытии «Проблем» и требовал закрыть/открыть панель заново.
      const blocked=paths.find(p=>!p.isFullyValid)||paths[0];
      if(blocked)blockedPathByNodeId.set(node.id,blocked);
    }
    const out=outConnsMap.get(node.id)||[];
    const hasTreeOut=out.some(c=>!c.isCustomLink);
    if(!hasTreeOut&&hasValidPath)deadends.push(node);
    if(onProgress){
      onProgress({
        unreachable:unreachable.slice(),
        deadends:deadends.slice(),
        blockedPathByNodeId:new Map(blockedPathByNodeId),
        processed:i+1,total:nodes.length
      });
    }
  }
  return {unreachable,deadends,blockedPathByNodeId};
}

/**
 * Для недоступного пути: находит первый провалившийся чек (шаг и причину).
 * @param {{steps: PathStep[], valid: boolean, finalStats: Stats}} path
 * @param {Map<number|string, TreeNode>} nodeById
 * @param {Map<number|string, TreeConnection>} connById
 * @returns {{stepIndex: number, reason: string, details: string} | null}
 */
export function findFirstFailedCheck(path, nodeById, connById, targetNode=null) {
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

  // Требования целевого блока проверяются pathfinder после последней связи и
  // отражаются в path.valid, но отдельного PathStep для самой цели нет. Поэтому
  // такую причину нужно проверить явно после всех шагов пути.
  if (!path.valid && targetNode && targetNode.requirements && targetNode.requirements.length > 0) {
    return {
      stepIndex: path.steps.length,
      reason: 'node',
      details: formatRequirements(targetNode.requirements)
    };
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
