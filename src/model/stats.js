// @ts-check
// Статы: накопление эффектов и проверка требований (интерпретируемый вариант;
// быстрый прекомпилированный — в pathfinder.js).
/** @import {Requirement, Consequence, Stats, DerivedSpec, CompiledDerived} from './types.js' */

/**
 * @param {Stats} cur
 * @param {Consequence[]|undefined|null} consequences
 * @returns {Stats}
 */
const REQ_OP_MAP = {'>=':'≥','<=':'≤','=':'=','!=':'≠','>':'>','<':'<'};
const TEXT_OP_MAP = {'==':'=','=':'=','!=':'≠','≠':'≠'};
/** Канонический runtime-ключ: varId разделяет одноимённые статы разных глав. */
export function statKey(ref) {
  if (ref && ref.varId) return '@' + String(ref.varId);
  return ref && ref.category && ref.stat ? String(ref.category).trim() + '/' + String(ref.stat).trim() : '';
}
/** Человекочитаемый legacy-ключ нужен отображению и старым ссылкам без varId. */
export function legacyStatKey(ref) {
  return ref && ref.category && ref.stat ? String(ref.category).trim() + '/' + String(ref.stat).trim() : '';
}
/** Пустое числовое значение эффекта вычисляется как 0; некорректное — безопасно как 0. */
export function effectNumber(value) {
  if (value === undefined || value === null || String(value).trim() === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
/**
 * Числовой оператор требования (≥/≤/>/</=/≠). Числовой и текстовый операторы
 * с Проблемы8 хранятся раздельно: `operator` — числовой, `textOp` — текстовый.
 * @param {Requirement} r @returns {string}
 */
export function reqNumOp(r) { return (r && r.operator) || '>='; }
/**
 * Текстовый оператор требования — только «=» или «≠» (Проблемы8: у текста не может
 * быть ≥/≤). Легаси: если `textOp` не задан, а старый `operator` был текстовым —
 * берём его, иначе «=».
 * @param {Requirement} r @returns {string}
 */
export function reqTextOp(r) {
  if (r && r.textOp) return r.textOp;
  const o = r && r.operator;
  return (o === '=' || o === '==' || o === '!=' || o === '≠') ? o : '==';
}
/**
 * Внутренняя связка «И/ИЛИ» между числовой и текстовой частью ОДНОГО требования
 * типа «текст и число» (Проблемы8). @param {Requirement} r @returns {'and'|'or'}
 */
export function reqTextJoin(r) { return (r && r.textJoin === 'or') ? 'or' : 'and'; }
/**
 * Единый формат одного требования для чипов у связей/блоков и оценки ширины.
 * Всегда показывает знак условия (П3). Для «текста и числа» показывает обе части,
 * соединённые своей связкой И/ИЛИ (Проблемы8).
 * @param {Requirement} r
 * @returns {string}
 */
export function formatRequirement(r) {
  const txt = (r.text !== undefined && r.text !== null && String(r.text).trim() !== '') ? String(r.text).trim() : '';
  const num = (r.value !== undefined && r.value !== null && r.value !== '') ? r.value : '';
  const numPart = num !== '' ? `${r.stat} ${REQ_OP_MAP[reqNumOp(r)] || reqNumOp(r)} ${num}` : '';
  const txtPart = txt !== '' ? `${r.stat} ${TEXT_OP_MAP[reqTextOp(r)] || '='} ${txt}` : '';
  if (r.type === 'text') return txtPart || `${r.stat} ${TEXT_OP_MAP[reqTextOp(r)] || '='} `;
  if (r.type === 'number' || r.type === 'flag') return numPart || `${r.stat} ${REQ_OP_MAP[reqNumOp(r)] || reqNumOp(r)} `;
  if (numPart && txtPart) return `${numPart} ${reqTextJoin(r) === 'or' ? 'ИЛИ' : 'И'} ${txtPart}`;
  return numPart || txtPart || `${r.stat} ${REQ_OP_MAP[reqNumOp(r)] || reqNumOp(r)} `;
}
/**
 * Соединяет требования их логическими связками (И/ИЛИ) в одну строку.
 * @param {Requirement[]} reqs
 * @returns {string}
 */
export function formatRequirements(reqs) {
  return (reqs || []).map((r, j) => (j === 0 ? '' : ` ${r.joinOp === 'or' ? 'ИЛИ' : 'И'} `) + formatRequirement(r)).join('');
}

/**
 * Следующие статы после применения эффектов шага; derivedList (опционально) —
 * прекомпилированные производные статы (compileDerived) для пересчёта.
 * @param {Stats} cur
 * @param {Consequence[]|undefined|null} consequences
 * @param {CompiledDerived[]} [derivedList]
 * @returns {Stats}
 */
export function getNextStats(cur, consequences, derivedList) {
  let nx = { ...cur };
  (consequences || []).forEach(e => {
    if (e && e.category && e.stat) {
      const k = statKey(e), legacy = legacyStatKey(e);
      const keys = legacy && legacy !== k ? [k, legacy] : [k];
      const v = effectNumber(e.value);
      keys.forEach(key => {
        nx[key] = (Number(nx[key]) || 0) + v;
        // Текстовый эффект — «статус»: последний по пути перезаписывает предыдущий.
        if (e.text !== undefined && e.text !== null && String(e.text).trim() !== '') nx[key + '_txt'] = String(e.text).trim();
      });
    }
  });
  // Производные статы (Проблемы9 задача 1): пересчёт после применения эффектов шага
  if (derivedList && derivedList.length) applyDerivedStats(nx, derivedList);
  return nx;
}

/* ===== Производные статы (Проблемы9 задача 1) =====
   Стат с derived вычисляется из ТЕКУЩИХ значений операндов в каждой точке пути.
   Логика применения обязана совпадать в трёх местах накопления статов:
   getNextStats (здесь), DFS pathfinder.js::collectPaths, livegraph.js::recalcAllStats —
   все трое зовут applyDerivedStats с одним и тем же прекомпилированным списком. */

/**
 * Прекомпиляция производных статов схемы в плоский список {key, op, operandKeys}.
 * Операнды резолвятся по varId (стабильный id, этап 5.2) в актуальные category/stat;
 * фолбэк — денормализованные category/stat самого операнда. Битые операнды
 * (нет ни varId-попадания, ни category/stat) отбрасываются; формула без
 * валидных операндов не компилируется.
 * @param {Object<string, {categories?: {category?: string, onceOff?: boolean, stats?: any[]}[]}>} chapterSettings
 * @returns {CompiledDerived[]}
 */
export function compileDerived(chapterSettings) {
  /** @type {Object<string, {key:string,legacyKey:string,chapter:string}>} */
  const byVarId = {};
  Object.entries(chapterSettings || {}).forEach(([chapter, cs]) => {
    (cs.categories || []).forEach(cat => {
      const cn = String(cat.category || '').trim(); if (!cn) return;
      (cat.stats || []).forEach(st => {
        if (st && typeof st === 'object' && st.id && String(st.name || '').trim())
          byVarId[st.id] = { key: '@' + st.id, legacyKey: cn + '/' + String(st.name).trim(), chapter };
      });
    });
  });
  /** @type {CompiledDerived[]} */
  const out = [];
  Object.entries(chapterSettings || {}).forEach(([chapter, cs]) => {
    (cs.categories || []).forEach(cat => {
      const cn = String(cat.category || '').trim(); if (!cn) return;
      (cat.stats || []).forEach(st => {
        if (!st || typeof st !== 'object' || !st.derived) return;
        const name = String(st.name || '').trim(); if (!name) return;
        const d = /** @type {DerivedSpec} */ (st.derived);
        const ownLegacyKey=cn + '/' + name;
        const operandKeys = d.op === 'follow' ? [ownLegacyKey] : (d.operands || []).map(o => {
          if (o && o.varId && byVarId[o.varId]) return byVarId[o.varId].key;
          return legacyStatKey(o) || null;
        }).filter(k => k !== null);
        if (!operandKeys.length) return;
        const legacyOp = d.op === 'sub' || d.op === 'mul' || d.op === 'div' ? d.op : 'sum';
        const operators = d.op === 'continue' || d.op === 'follow' ? [] : operandKeys.slice(1).map((_, i) => d.operators?.[i] || legacyOp);
        out.push({
          key: st.id ? '@' + st.id : cn + '/' + name,
          legacyKey: ownLegacyKey,
          chapter,
          op: d.op === 'continue' ? 'continue' : d.op === 'follow' ? 'follow' : 'formula',
          operators,
          operandKeys: /** @type {string[]} */ (operandKeys)
        });
      });
    });
  });
  return out;
}
/**
 * Пересчитать производные статы в объекте статов (мутирует stats).
 * Список применяется дважды: второй проход стабилизирует цепочки
 * «производный из производного» независимо от порядка в списке
 * (глубже двух уровней зависимости встречаются редко; цикл всё равно
 * не сошёлся бы точно — оставляем значение второго прохода).
 * @param {Stats} stats
 * @param {CompiledDerived[]} derivedList
 */
export function applyDerivedStats(stats, derivedList) {
  if (!derivedList || !derivedList.length) return;
  const passes = derivedList.length > 1 ? 2 : 1;
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < derivedList.length; i++) {
      const d = derivedList[i];
      const ks = d.operandKeys;
      let v = Number(stats[ks[0]]) || 0;
      if (d.op !== 'continue' && d.op !== 'follow') for (let k = 1; k < ks.length; k++) {
        const o = Number(stats[ks[k]]) || 0;
        const op = d.operators?.[k - 1] || 'sum';
        if (op === 'sum') v += o;
        else if (op === 'sub') v -= o;
        else if (op === 'mul') v *= o;
        else v = o === 0 ? 0 : v / o; // деление на 0 → 0, не NaN/Infinity
      }
      stats[d.key] = v;
      if (d.legacyKey) stats[d.legacyKey] = v;
      // Продолжение/follow для типа text/both переносит не только число, но и
      // текстовый статус. Иначе «Софья: Беспощадна» остаётся только у старого
      // varId и требование следующей главы никогда не выполняется.
      if (d.op === 'continue' || d.op === 'follow') {
        const sourceText = stats[ks[0] + '_txt'];
        if (sourceText !== undefined && sourceText !== null && String(sourceText).trim() !== '') {
          stats[d.key + '_txt'] = sourceText;
          if (d.legacyKey) stats[d.legacyKey + '_txt'] = sourceText;
        } else {
          delete stats[d.key + '_txt'];
          if (d.legacyKey && d.legacyKey !== ks[0]) delete stats[d.legacyKey + '_txt'];
        }
      }
    }
  }
}

/**
 * @param {Requirement[]|undefined|null} reqs
 * @param {Stats} stats
 * @returns {boolean}
 */
export function checkRequirements(reqs, stats) {
  if (!reqs || !Array.isArray(reqs) || !reqs.length) return true;
  /** @param {string} op @param {string} ct @param {string} txt */
  const textCheck = (op, ct, txt) => {
    const cur = String(ct || '').trim().toLowerCase(), want = txt.trim().toLowerCase();
    // Оператор уважается и для текста (Проблемы7): «=» — совпадение, «≠» — несовпадение
    if (op === '=' || op === '==') return cur === want;
    if (op === '!=' || op === '≠') return cur !== want;
    return cur.includes(want);
  };
  /** @param {Requirement} r */
  const check = r => {
    if (!r || !r.category || !r.stat) return true;
    const k = statKey(r), cv = Number(stats[k]) || 0;
    const kt = k + '_txt', ct = String(stats[kt] || '');
    const hasText = r.text !== undefined && r.text !== null && String(r.text).trim() !== '';
    const numOp = reqNumOp(r), txtOp = reqTextOp(r);
    if (r.type === 'text') return hasText ? textCheck(txtOp, ct, String(r.text)) : true;
    let rv = typeof r.value === 'number' ? r.value : parseInt(String(r.value || '').replace(/[^\d\-]/g, ''), 10);
    const numOK = () => isNaN(rv) ? true
      : numOp === '>' ? cv > rv : numOp === '<' ? cv < rv : (numOp === '>=' || numOp === '≥') ? cv >= rv : (numOp === '<=' || numOp === '≤') ? cv <= rv : (numOp === '=' || numOp === '==') ? cv === rv : (numOp === '!=' || numOp === '≠') ? cv !== rv : cv >= rv;
    if (r.type === 'number' || r.type === 'flag') return numOK(); // flag (этап 5.2) — числовой 0/1
    // «Текст и число»: заполнены обе части — соединяем внутренней связкой И/ИЛИ
    // (Проблемы8: раздельные операторы у текста и числа). Пустая часть игнорируется.
    if (hasText && !isNaN(rv)) return reqTextJoin(r) === 'or'
      ? (numOK() || textCheck(txtOp, ct, String(r.text)))
      : (numOK() && textCheck(txtOp, ct, String(r.text)));
    if (hasText) return textCheck(txtOp, ct, String(r.text));
    return numOK();
  };
  let result = check(reqs[0]);
  for (let i = 1; i < reqs.length; i++) {
    const j = reqs[i].joinOp || 'and';
    result = j === 'or' ? result || check(reqs[i]) : result && check(reqs[i]);
  }
  return result;
}
