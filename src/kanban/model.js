// @ts-check
// src/kanban/model.js — чистая логика канбан-доски (этап 7.4).
// Без DOM: данные, операции и конверт формата. UI — в app.js.

export const TOOL_ID = 'kanban';
export const FORMAT_VERSION = 1;

/** @returns {{columns: {id:number, title:string, cards:{id:number, text:string}[]}[], nextId:number}} */
export function emptyBoard() {
  return {
    columns: [
      { id: 1, title: 'Надо', cards: [] },
      { id: 2, title: 'В работе', cards: [] },
      { id: 3, title: 'Готово', cards: [] },
    ],
    nextId: 4,
  };
}

/** Обернуть данные доски в конверт (единый формат сайта, этап 3.1). */
export function wrapBoard(data) {
  return { tool: TOOL_ID, formatVersion: FORMAT_VERSION, savedAt: new Date().toISOString(), data };
}

/**
 * Извлечь доску из разобранного JSON; конверт обязателен (инструмент новый,
 * исторических файлов без конверта не существует).
 * @throws {Error} чужой инструмент, версия новее поддерживаемой, не объект
 */
export function unwrapBoard(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Файл не похож на проект: ожидался JSON-объект');
  if (raw.tool !== TOOL_ID) throw new Error(`Файл создан другим инструментом: ${raw.tool}`);
  const v = raw.formatVersion;
  if (typeof v !== 'number' || v < 1) throw new Error(`Некорректная версия формата: ${v}`);
  if (v > FORMAT_VERSION) throw new Error(`Файл сохранён более новой версией формата (${v}), поддерживается до ${FORMAT_VERSION}`);
  return normalizeBoard(raw.data || {});
}

/** Привести произвольные данные к валидной доске (защита от кривых файлов). */
export function normalizeBoard(d) {
  const columns = Array.isArray(d.columns) ? d.columns : [];
  const board = {
    columns: columns.map((c, i) => ({
      id: typeof c.id === 'number' ? c.id : i + 1,
      title: String(c.title ?? 'Колонка'),
      cards: (Array.isArray(c.cards) ? c.cards : []).map((k, j) => ({
        id: typeof k.id === 'number' ? k.id : (i + 1) * 1000 + j,
        text: String(k.text ?? ''),
      })),
    })),
    nextId: typeof d.nextId === 'number' ? d.nextId : 1,
  };
  // nextId обязан быть больше любого существующего id
  for (const c of board.columns) {
    if (c.id >= board.nextId) board.nextId = c.id + 1;
    for (const k of c.cards) if (k.id >= board.nextId) board.nextId = k.id + 1;
  }
  return board;
}

/* ===== Операции. Каждая мутирует board и возвращает true при успехе ===== */

export function addColumn(board, title) {
  board.columns.push({ id: board.nextId++, title: title || 'Колонка', cards: [] });
  return true;
}

export function renameColumn(board, colId, title) {
  const c = board.columns.find(c => c.id === colId);
  if (!c) return false;
  c.title = title;
  return true;
}

export function deleteColumn(board, colId) {
  const i = board.columns.findIndex(c => c.id === colId);
  if (i < 0) return false;
  board.columns.splice(i, 1);
  return true;
}

export function addCard(board, colId, text) {
  const c = board.columns.find(c => c.id === colId);
  if (!c) return false;
  c.cards.push({ id: board.nextId++, text: text || '' });
  return true;
}

export function editCard(board, cardId, text) {
  for (const c of board.columns) {
    const k = c.cards.find(k => k.id === cardId);
    if (k) { k.text = text; return true; }
  }
  return false;
}

export function deleteCard(board, cardId) {
  for (const c of board.columns) {
    const i = c.cards.findIndex(k => k.id === cardId);
    if (i >= 0) { c.cards.splice(i, 1); return true; }
  }
  return false;
}

/** Перенос карточки в колонку toColId на позицию toIndex (в конец, если не задана). */
export function moveCard(board, cardId, toColId, toIndex) {
  const to = board.columns.find(c => c.id === toColId);
  if (!to) return false;
  for (const c of board.columns) {
    const i = c.cards.findIndex(k => k.id === cardId);
    if (i < 0) continue;
    const [card] = c.cards.splice(i, 1);
    let idx = toIndex === undefined ? to.cards.length : toIndex;
    if (idx < 0) idx = 0;
    if (idx > to.cards.length) idx = to.cards.length;
    to.cards.splice(idx, 0, card);
    return true;
  }
  return false;
}
