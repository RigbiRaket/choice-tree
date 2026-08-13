// @ts-check
// src/model/envelope.js — конверт формата файла (этап 3.1).
// Экспорт всегда пишет последнюю версию: {tool, formatVersion, savedAt, data}.
// Загрузчик принимает любой исторический вид: файлы без конверта считаются
// formatVersion:1 и мигрируются на лету (реестр миграций — этап 3.2).

export const TOOL_ID = 'decision-tree';
export const FORMAT_VERSION = 9;

/**
 * Обернуть данные проекта в конверт текущей версии.
 * @param {object} data — сериализованный проект (см. ui/fileio.js::serializeProject)
 * @returns {{tool:string, formatVersion:number, savedAt:string, data:object}}
 */
export function wrapProject(data) {
  return { tool: TOOL_ID, formatVersion: FORMAT_VERSION, savedAt: new Date().toISOString(), data };
}

/**
 * Извлечь данные проекта из разобранного JSON любого поддерживаемого вида.
 * Без конверта → v1 (тело v1 совпадает с data v2, отличие только в обёртке).
 * @param {any} raw — результат JSON.parse входного файла
 * @returns {{data:object, sourceVersion:number}}
 * @throws {Error} чужой инструмент или версия новее поддерживаемой
 */
export function unwrapProject(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Файл не похож на проект: ожидался JSON-объект');
  if (raw.tool !== undefined || raw.formatVersion !== undefined) {
    if (raw.tool !== TOOL_ID) throw new Error(`Файл создан другим инструментом: ${raw.tool}`);
    const v = raw.formatVersion;
    if (typeof v !== 'number' || v < 1) throw new Error(`Некорректная версия формата: ${v}`);
    if (v > FORMAT_VERSION) throw new Error(`Файл сохранён более новой версией формата (${v}), поддерживается до ${FORMAT_VERSION}`);
    return { data: raw.data || {}, sourceVersion: v };
  }
  // Без конверта: исторический v1 — данные лежат в корне
  return { data: raw, sourceVersion: 1 };
}
