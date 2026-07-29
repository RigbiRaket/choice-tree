// @ts-check
// Этап 6.2: режим прохождения (walkthrough) — интерактивная симуляция игрока.
// Использует логику требований/эффектов из stats.js и pathfinder.js.
import {getNextStats,checkRequirements} from './stats.js';

/** @typedef {import('./types.js').Stats} Stats */
/** @typedef {import('./types.js').TreeNode} TreeNode */
/** @typedef {import('./types.js').TreeConnection} TreeConnection */
/** @typedef {{nodeId:number, connId:string|null, stats:Stats}} WalkthroughStep */
/** @typedef {{steps:WalkthroughStep[], currentStep:number}} WalkthroughState */

/**
 * Инициализирует новую сессию прохождения от заданного узла с начальными статами.
 * @param {number} startNodeId
 * @param {Stats} initialStats
 * @returns {WalkthroughState}
 */
export function initWalkthrough(startNodeId, initialStats) {
  return {
    steps: [{nodeId: startNodeId, connId: null, stats: {...initialStats}}],
    currentStep: 0,
  };
}

/**
 * Возвращает текущий узел, на котором находится игрок.
 * @param {WalkthroughState} state
 * @returns {number}
 */
export function getCurrentNode(state) {
  return state.steps[state.currentStep].nodeId;
}

/**
 * Возвращает текущие статы игрока.
 * @param {WalkthroughState} state
 * @returns {Stats}
 */
export function getCurrentStats(state) {
  return state.steps[state.currentStep].stats;
}

/**
 * Возвращает доступные связи из текущего узла с пометками доступности.
 * @param {WalkthroughState} state
 * @param {TreeNode[]} nodes
 * @param {TreeConnection[]} connections
 * @param {(chapter: string) => any} getStatSchemaForChapter
 * @returns {{conn:TreeConnection, available:boolean, failedReq?:any}[]}
 */
export function getAvailableChoices(state, nodes, connections, getStatSchemaForChapter) {
  const currentNodeId = getCurrentNode(state);
  const currentStats = getCurrentStats(state);
  const currentNode = nodes.find(n => n.id === currentNodeId);
  if (!currentNode) return [];

  const outgoing = connections.filter(c => c.from === currentNodeId);

  return outgoing.map(conn => {
    if (!conn.requirements || !conn.requirements.length) {
      return {conn, available: true};
    }

    // Доступность — той же логикой, что и поиск путей (учитывает or/text/flag)
    const available = checkRequirements(conn.requirements, currentStats);
    if (available) return {conn, available: true};

    // Ищем первое провалившееся требование для подсказки игроку
    for (const req of conn.requirements) {
      if (!req || !req.category || !req.stat) continue;
      if (checkRequirements([req], currentStats)) continue;
      return {conn, available: false, failedReq: req};
    }

    return {conn, available: false, failedReq: conn.requirements[0]};
  });
}

/**
 * Совершает шаг по связи: применяет эффекты, добавляет новый шаг в историю.
 * @param {WalkthroughState} state
 * @param {TreeConnection} conn
 * @param {TreeNode[]} nodes
 * @param {(chapter: string) => any} getStatSchemaForChapter
 * @param {import('./types.js').CompiledDerived[]} [derivedList] производные статы (Проблемы9 задача 1)
 * @returns {WalkthroughState} новое состояние (не мутирует исходное)
 */
export function makeChoice(state, conn, nodes, getStatSchemaForChapter, derivedList) {
  const currentStats = getCurrentStats(state);
  const targetNode = nodes.find(n => n.id === conn.to);
  if (!targetNode) return state;

  const nextStats = getNextStats(currentStats, conn.consequences, derivedList);

  const newSteps = state.steps.slice(0, state.currentStep + 1);
  newSteps.push({
    nodeId: typeof conn.to === 'number' ? conn.to : parseInt(String(conn.to), 10),
    connId: String(conn.id),
    stats: nextStats
  });

  return {
    steps: newSteps,
    currentStep: newSteps.length - 1,
  };
}

/**
 * Откатывает на N шагов назад (отмена выбора).
 * @param {WalkthroughState} state
 * @param {number} stepsBack
 * @returns {WalkthroughState}
 */
export function stepBack(state, stepsBack = 1) {
  const newStep = Math.max(0, state.currentStep - stepsBack);
  return {...state, currentStep: newStep};
}

/**
 * Перепрыгивает на конкретный шаг в истории.
 * @param {WalkthroughState} state
 * @param {number} stepIndex
 * @returns {WalkthroughState}
 */
export function jumpToStep(state, stepIndex) {
  const idx = Math.max(0, Math.min(stepIndex, state.steps.length - 1));
  return {...state, currentStep: idx};
}

/**
 * Возвращает историю шагов (для отображения).
 * @param {WalkthroughState} state
 * @returns {WalkthroughStep[]}
 */
export function getHistory(state) {
  return state.steps.slice(0, state.currentStep + 1);
}
