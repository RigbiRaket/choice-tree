// @ts-check
// src/hub/router.js — реестр инструментов и маршрутизация файлов (этап 7.3).
// Чистая логика без DOM: по разобранному JSON файла определяет инструмент
// (поле tool конверта, этап 3.1) и собирает URL открытия — страница инструмента
// + share-hash (этап 7.2), который инструмент импортирует сам при старте.
import {encodeStateToHash} from '../core/share.js';

/** Реестр инструментов сайта. Новый инструмент = новая запись, хаб не правится. */
export const TOOLS = [
  {
    id: 'decision-tree',
    page: 'tree.html',
    icon: 'graph',
    name: 'Дерево решений',
    description: 'Блоки, связи, требования и эффекты; поиск путей, режим прохождения, экспорт в Mermaid/GraphML/Twine.',
  },
  {
    id: 'kanban',
    page: 'kanban.html',
    icon: 'kanban',
    name: 'Канбан',
    description: 'Простая доска задач: колонки, карточки, перетаскивание; undo/redo, автосейв, шаринг ссылкой.',
  },
];

/** Инструмент по id; null, если не зарегистрирован. */
export function toolById(id) {
  return TOOLS.find(t => t.id === id) || null;
}

/**
 * Определить инструмент для разобранного JSON файла проекта.
 * Файл без конверта — исторический v1 дерева решений (см. model/envelope.js).
 * @param {any} raw — результат JSON.parse
 * @returns {{tool: object}|{error: string}}
 */
export function resolveTool(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {error: 'not-a-project'};
  }
  if (raw.tool === undefined && raw.formatVersion === undefined) {
    // Без конверта: v1 дерева решений (данные в корне)
    return {tool: TOOLS[0]};
  }
  const tool = toolById(raw.tool);
  return tool ? {tool} : {error: 'unknown-tool:' + raw.tool};
}

/**
 * URL открытия файла нужным инструментом: страница + share-hash с содержимым.
 * @param {any} raw — результат JSON.parse
 * @returns {{url: string}|{error: string}}
 */
export function resolveOpenUrl(raw) {
  const r = resolveTool(raw);
  if ('error' in r) return r;
  return {url: r.tool.page + encodeStateToHash(raw)};
}
