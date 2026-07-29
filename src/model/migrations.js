// @ts-check
// src/model/migrations.js — реестр миграций формата файла (этап 3.2).
// MIGRATIONS[k] переводит data версии k+1 в версию k+2 (индекс 0: v1→v2).
// Каждая миграция чистая: получает и возвращает данные, не трогая исходник
// (клонирование делает migrateData). Новая версия формата = новая функция
// в конец массива + FORMAT_VERSION+1 в envelope.js.

/** @type {Array<(data: any) => any>} */
export const MIGRATIONS = [
  // v1 → v2: содержимое совпадает, менялась только обёртка (конверт, этап 3.1).
  // Единственная нормализация — самые ранние файлы держали достижение в полях
  // n.a/n.ai; современный вид — массив n.acs (это же умеет applyProjectData,
  // но после миграции данные обязаны быть валидным v2 без легаси-полей).
  data => {
    const out = { ...data };
    out.nodes = (data.nodes || []).map(n => {
      if (n.acs || !n.a) return n;
      const { a, ai, ...rest } = n;
      return { ...rest, acs: [{ text: a || '', imgUrl: ai || '', steamDesc: '', howToGet: '', pathType: null, pathId: null }] };
    });
    return out;
  },
  // v2 → v3: схема статов как сущность (этап 5.2). Каждый стат схемы получает
  // стабильный id ("v1", "v2", …) и становится «переменной»; требования и
  // эффекты получают varId — ссылку на переменную своей главы (для узла —
  // глава узла, для связи — глава узла-приёмника). Имена category/stat
  // остаются: ими живёт рантайм накопления статов, varId нужен редактору
  // (переименование переменной обновляет все ссылки — model/schema.js).
  data => {
    const out = { ...data };
    const settings = structuredClone(data.settings || data.chapterSettings || {});
    let seq = 0;
    /** @type {Object<string, Object<string, string>>} chapter -> "cat/name" -> id */
    const byChapter = {};
    Object.entries(settings).forEach(([ch, cs]) => {
      const map = (byChapter[ch] = {});
      (cs.categories || []).forEach(cat => {
        cat.stats = (cat.stats || []).map(st => {
          const o = typeof st === 'string' ? { name: st, type: 'both', initial: { value: 0, text: '' } } : { ...st };
          if (!o.id) o.id = 'v' + (++seq);
          map[`${(cat.category || '').trim()}/${(o.name || '').trim()}`] = o.id;
          return o;
        });
      });
    });
    const linkRefs = (list, chapter) => (list || []).map(r => {
      if (!r || r.varId || !r.category || !r.stat) return r;
      const id = (byChapter[chapter] || {})[`${String(r.category).trim()}/${String(r.stat).trim()}`];
      return id ? { ...r, varId: id } : r;
    });
    const chapterOf = {};
    (data.nodes || []).forEach(n => { chapterOf[n.id] = n.c || n.ch || ''; });
    out.settings = settings;
    out.nodes = (data.nodes || []).map(n => ({ ...n, rq: linkRefs(n.rq, n.c || n.ch || '') }));
    out.connections = (data.connections || []).map(c => {
      const toCh = chapterOf[c.t ?? c.to] || '';
      return { ...c, rq: linkRefs(c.rq, toCh), cs: linkRefs(c.cs, toCh) };
    });
    return out;
  },
  // v3 → v4: производные начальные значения статов (Проблемы9 задача 1).
  // Новое НЕОБЯЗАТЕЛЬНОЕ поле derived {op, operands[{varId,category,stat}]} у стата
  // схемы — старые файлы его просто не имеют, содержательных преобразований нет.
  // Версия поднята, чтобы файлы с формулами не открывались старыми сборками,
  // которые о derived не знают (молча потеряли бы вычисляемость).
  data => ({ ...data }),
];

/**
 * Прогнать data от sourceVersion до последней версии реестра.
 * @param {any} data — содержимое проекта (без конверта)
 * @param {number} sourceVersion — версия, в которой data сейчас
 * @returns {any} данные последней версии (всегда клон, даже если миграций не было)
 */
export function migrateData(data, sourceVersion) {
  let cur = structuredClone(data);
  for (let v = sourceVersion; v - 1 < MIGRATIONS.length; v++) {
    cur = MIGRATIONS[v - 1](cur);
  }
  return cur;
}
