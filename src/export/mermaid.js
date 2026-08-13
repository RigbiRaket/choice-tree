// @ts-check
/** Экспорт дерева в Mermaid flowchart */
import { formatRequirements } from '../model/stats.js';

/**
 * Экспортирует дерево в Mermaid flowchart
 * @param {import('../model/types.js').TreeNode[]} nodes
 * @param {import('../model/types.js').TreeConnection[]} connections
 * @returns {string}
 */
export function exportToMermaid(nodes, connections) {
  const lines = ['flowchart TD'];

  // Создаём карту id → sanitized id для Mermaid (только буквы, цифры, подчёркивание;
  // префикс n гарантирует, что id начинается с буквы)
  const nodeIdMap = new Map();
  nodes.forEach((node, idx) => {
    const sanitized = `n${idx + 1}`;
    nodeIdMap.set(node.id, sanitized);
  });

  // Определяем узлы с их подписями. Поле заголовка — node.title
  // (Проблемы9 з.7: раньше читалось несуществующее node.label — весь экспорт
  // состоял из «Без названия»). П9.2 п.4: в подпись входят глава и требования блока.
  const rootId = nodes.length ? nodes[0].id : null;
  nodes.forEach(node => {
    const id = nodeIdMap.get(node.id);
    const parts = [escapeMermaid(node.title || 'Без названия')];
    if (node.chapter) parts.push('<i>' + escapeMermaid(node.chapter) + '</i>');
    if (node.requirements && node.requirements.length)
      parts.push('<small>' + escapeMermaid('Требования: ' + formatRequirements(node.requirements)) + '</small>');
    (node.achievements||[]).forEach(ach=>{
      if(!ach?.text)return;
      let line='Достижение: '+ach.text;
      if(ach.requirements?.length)line+=' — требования: '+formatRequirements(ach.requirements);
      parts.push('<small>'+escapeMermaid(line)+'</small>');});
    const label = parts.join('<br/>');

    // Корневой блок — двойная рамка, остальные — обычные прямоугольники
    const shape = node.id === rootId ? `[["${label}"]]` : `["${label}"]`;
    lines.push(`  ${id}${shape}`);
  });

  lines.push('');

  // Определяем связи с подписями. Поле подписи — conn.label1 (текст варианта);
  // П9.2 п.4: требования и эффекты связи включаются в подпись ребра.
  // Пользовательские связи (isCustomLink) — пунктиром, как на канвасе
  connections.forEach(conn => {
    const fromId = nodeIdMap.get(conn.from);
    const toId = nodeIdMap.get(conn.to);
    if (!fromId || !toId) return;

    const parts = [];
    if (conn.label1) parts.push(escapeMermaid(conn.label1));
    if (conn.description && String(conn.description).trim())
      parts.push('<small>' + escapeMermaid('Описание: ' + String(conn.description).trim()) + '</small>');
    if (conn.requirements && conn.requirements.length)
      parts.push('<small>' + escapeMermaid('Требования: ' + formatRequirements(conn.requirements)) + '</small>');
    const effs = formatConsequences(conn.consequences);
    if (effs) parts.push('<small>' + escapeMermaid(effs) + '</small>');
    const label = parts.join('<br/>');
    const arrow = conn.isCustomLink
      ? (label ? `-.->|"${label}"|` : '-.->')
      : (label ? `-->|"${label}"|` : '-->');
    lines.push(`  ${fromId} ${arrow} ${toId}`);
  });

  return lines.join('\n');
}

/**
 * Короткая сводка эффектов связи: «Стат: +5», «Стат: текст» через запятую.
 * @param {import('../model/types.js').Consequence[]|undefined|null} cs
 * @returns {string}
 */
function formatConsequences(cs) {
  if (!cs || !cs.length) return '';
  const parts = [];
  cs.forEach(e => {
    if (!e || !e.stat) return;
    const num = (typeof e.value === 'number' && e.value !== 0) ? (e.value > 0 ? '+' + e.value : String(e.value)) : '';
    const txt = (e.text && String(e.text).trim()) ? String(e.text).trim() : '';
    if (num) parts.push(`${e.stat}: ${num}`);
    if (txt) parts.push(`${e.stat}: ${txt}`);
  });
  return parts.length ? 'Эффекты: ' + parts.join(', ') : '';
}

/**
 * Экранирует спецсимволы для Mermaid: кавычки ломают синтаксис "…"-подписей,
 * <> могут распарситься как HTML, переводы строк — как конец строки диаграммы.
 * & экранируется ПЕРВЫМ (иначе задвоится в #quot; и br)
 * @param {string} text
 * @returns {string}
 */
function escapeMermaid(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '#quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br/>');
}
