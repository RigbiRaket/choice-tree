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
  // v4 → v5: операторы формулы хранятся между операндами, а ссылка операнда
  // дополнена главой. Старый единый op размножается на все промежутки.
  data => {
    const out={...data};
    const settings=structuredClone(data.settings||data.chapterSettings||{});
    const chapterByVarId={};
    Object.entries(settings).forEach(([chapter,cs])=>(cs.categories||[]).forEach(cat=>(cat.stats||[]).forEach(st=>{
      if(st&&typeof st==='object'&&st.id)chapterByVarId[st.id]=chapter;})));
    Object.entries(settings).forEach(([chapter,cs])=>(cs.categories||[]).forEach(cat=>(cat.stats||[]).forEach(st=>{
      if(!st||typeof st!=='object'||!st.derived)return;
      const d=st.derived,operands=(d.operands||[]).map(o=>({...o,chapter:o.chapter||chapterByVarId[o.varId]||''}));
      if(d.op==='continue')st.derived={...d,op:'continue',operands};
      else {const legacy=d.op==='sub'||d.op==='mul'||d.op==='div'?d.op:'sum';st.derived={op:'formula',operators:operands.slice(1).map((_,i)=>d.operators?.[i]||legacy),operands};}
    })));
    out.settings=settings;return out;
  },  // v5 → v6: режим derived.op="follow" («Следовать связям»). Поле необязательное;
  // существующие ручные/явные настройки не меняются при миграции.
  data => ({ ...data }),
  // v6 → v7: избранные пути становятся данными проекта. Старые файлы не
  // содержат поле и получают пустой массив; существующие данные не меняются.
  data => ({ ...data, favoritePaths: Array.isArray(data.favoritePaths) ? data.favoritePaths : [] }),
  // v7 → v8: отдельное описание варианта связи. Старые связи получают
  // безопасную пустую строку; презентационное раскрытие в файл не записывается.
  data => ({ ...data, connections: (data.connections || []).map(c => ({ ...c, d: String(c.d ?? c.description ?? '') })) }),
  // v8 → v9: собственные требования достижения и упорядоченная цепочка
  // ключевых блоков/связей. Старый одиночный pathType/pathId становится
  // единственным событием, поэтому прежние проекты сохраняют семантику.
  data => ({ ...data, nodes: (data.nodes || []).map(n => ({ ...n, acs: (n.acs || []).map(a => {
    const events=Array.isArray(a?.pathEvents)?a.pathEvents:
      ((a?.pathType==='node'||a?.pathType==='conn')&&a.pathId!==undefined&&a.pathId!==null&&String(a.pathId)!==''?[{type:a.pathType,id:a.pathId}]:[]);
    return {...a,requirements:Array.isArray(a?.requirements)?a.requirements:[],pathEvents:events,
      pathType:events.length===1?events[0].type:(events.length?'events':null),pathId:events.length===1?events[0].id:null};
  }) })) }),
];

/**
 * Прогнать data от sourceVersion до последней версии реестра.
 * @param {any} data — содержимое проекта (без конверта)
 * @param {number} sourceVersion — версия, в которой data сейчас
 * @returns {any} данные последней версии (всегда клон, даже если миграций не было)
 */
/**
 * Восстановить ссылки требований/эффектов на переменные целевой главы.
 * Нужно и для уже актуальных файлов: до задачи 2 сериализация последствий
 * теряла varId, а переименование главы могло оставить висячий старый id.
 * @param {any} data
 * @returns {any}
 */
export function repairVariableRefs(data){
  const out=structuredClone(data||{}),settings=out.settings||out.chapterSettings||{};
  /** @type {Object<string,Object<string,string>>} */
  const byChapter={},globalByKey={};
  Object.entries(settings).forEach(([chapter,cs])=>{
    const map=(byChapter[chapter]={});
    (cs.categories||[]).forEach(cat=>(cat.stats||[]).forEach(st=>{
      if(st&&typeof st==='object'&&st.id&&st.name){
        const key=`${String(cat.category||'').trim()}/${String(st.name).trim()}`,id=String(st.id);
        map[key]=id;(globalByKey[key]||(globalByKey[key]=new Set())).add(id);}}));});
  const chapterOf={};(out.nodes||[]).forEach(n=>{chapterOf[n.id]=n.c||n.ch||n.chapter||'';});
  const fix=(list,chapter)=>(list||[]).map(ref=>{
    if(!ref||!ref.category||!ref.stat)return ref;
    const key=`${String(ref.category).trim()}/${String(ref.stat).trim()}`,ids=globalByKey[key];
    // Сначала текущая глава; глобальный id допустим лишь при однозначном совпадении
    // (важно для эффекта на границе глав, который изменяет показатель прошлой главы).
    const id=(byChapter[chapter]||{})[key]||(ids&&ids.size===1?[...ids][0]:null);
    return id&&ref.varId!==id?{...ref,varId:id}:ref;});
  out.nodes=(out.nodes||[]).map(n=>{
    const chapter=n.c||n.ch||n.chapter||'',next={...n};
    if(n.rq!==undefined||n.requirements!==undefined)next.rq=fix(n.rq||n.requirements,chapter);
    if(Array.isArray(n.acs)||Array.isArray(n.achievements)){
      const list=n.acs||n.achievements;
      next.acs=list.map(a=>({...a,requirements:fix(a?.requirements||[],chapter)}));}
    return next;});
  out.connections=(out.connections||[]).map(c=>{
    const chapter=chapterOf[c.t??c.to]||'',next={...c};
    if(c.rq!==undefined||c.requirements!==undefined)next.rq=fix(c.rq||c.requirements,chapter);
    if(c.cs!==undefined||c.consequences!==undefined)next.cs=fix(c.cs||c.consequences,chapter);
    return next;});
  return out;}
export function migrateData(data, sourceVersion) {
  let cur = structuredClone(data);
  for (let v = sourceVersion; v - 1 < MIGRATIONS.length; v++) {
    cur = MIGRATIONS[v - 1](cur);
  }
  return repairVariableRefs(cur);
}
