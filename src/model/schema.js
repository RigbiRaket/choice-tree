// @ts-check
// src/model/schema.js — схема статов по главам + начальные значения (этап 1.3).
// Этап 5.2: стат схемы = «переменная» со стабильным id; требования/эффекты
// ссылаются на неё через varId, переименование обновляет все ссылки.
import {S} from '../state.js';
import {compileDerived,applyDerivedStats} from './stats.js';
/** @import {StatSchemaCategory, StatSchemaItem} from './types.js' */

/** @param {StatSchemaCategory[]|undefined|null} s @returns {StatSchemaCategory[]} */
export const cloneSchema=s=>JSON.parse(JSON.stringify(s||[]));
/** @param {StatSchemaItem|string|undefined|null} s @returns {StatSchemaItem} */
export const normalizeStatItem=s=>typeof s==='string'
  ?{name:s,type:'both',initial:{value:0,text:''}}
  :{...(s&&s.id?{id:s.id}:{}),...(s&&/** @type {any} */(s).derived?{derived:/** @type {any} */(s).derived}:{}),name:s?.name||'',type:s?.type||/** @type {any} */(s)?.mode||'both',initial:(s&&s.initial&&typeof s.initial==='object')?s.initial:{value:0,text:''}};
/** @param {string} ch @returns {StatSchemaCategory[]} */
export const getStatSchemaForChapter=ch=>cloneSchema(S.chapterSettings?.[ch]?.categories||[]);
/** @param {StatSchemaItem|string} s @returns {string} */
export const statNameOf=s=>normalizeStatItem(s).name;

/**
 * @param {string} category
 * @param {string} stat
 * @param {StatSchemaCategory[]} schema
 * @returns {'text'|'number'|'both'|'flag'}
 */
export function getStatTypeFromSchema(category,stat,schema){
  const cat=schema.find(c=>c.category===category);
  if(!cat)return 'both';
  const st=cat.stats.find(s=>statNameOf(s)===stat);
  return st?normalizeStatItem(st).type:'both';}

/** Следующий свободный id переменной ("vN") по всем главам. @returns {number} */
export function maxVarSeq(){
  let max=0;
  Object.values(S.chapterSettings||{}).forEach(cs=>{
    (cs.categories||[]).forEach(cat=>{
      (cat.stats||[]).forEach(st=>{
        const id=typeof st==='object'&&st?st.id:undefined;
        const m=id&&/^v(\d+)$/.exec(String(id));
        if(m)max=Math.max(max,Number(m[1]));});});});
  return max;}

/**
 * Присвоить id переменным схемы, у которых его нет (мутирует переданную схему).
 * @param {StatSchemaCategory[]} categories
 */
export function ensureVarIds(categories){
  let seq=maxVarSeq();
  (categories||[]).forEach(cat=>{
    cat.stats=(cat.stats||[]).map(st=>{
      const o=normalizeStatItem(st);
      if(!o.id)o.id='v'+(++seq);
      return o;});});}

/**
 * Синхронизация ссылок после сохранения схемы главы: для каждой переменной
 * (по id) с изменившимся именем/категорией обновить requirements/consequences
 * всех узлов и связей, ссылающиеся на неё через varId.
 * @param {StatSchemaCategory[]} oldCats
 * @param {StatSchemaCategory[]} newCats
 */
export function applyVariableRenames(oldCats,newCats){
  /** @type {Object<string,{category:string,stat:string}>} */
  const oldById={},newById={};
  const collect=(cats,acc)=>{(cats||[]).forEach(cat=>{(cat.stats||[]).forEach(st=>{
    const o=normalizeStatItem(st);
    if(o.id)acc[o.id]={category:(cat.category||'').trim(),stat:(o.name||'').trim()};});});};
  collect(oldCats,oldById);collect(newCats,newById);
  /** @type {Object<string,{category:string,stat:string}>} */
  const renames={};
  Object.keys(newById).forEach(id=>{
    const o=oldById[id],n=newById[id];
    if(o&&(o.category!==n.category||o.stat!==n.stat))renames[id]=n;});
  if(!Object.keys(renames).length)return 0;
  let touched=0;
  const fix=list=>{(list||[]).forEach(r=>{
    if(r&&r.varId&&renames[r.varId]){
      r.category=renames[r.varId].category;
      r.stat=renames[r.varId].stat;
      touched++;}});};
  S.nodes.forEach(n=>{fix(n.requirements);(n.achievements||[]).forEach(a=>fix(a.requirements));});
  S.connections.forEach(c=>{fix(c.requirements);fix(c.consequences);});
  // Производные статы (Проблемы9 задача 1): операнды формул всех глав тоже
  // ссылаются на переменные по varId — денормализованные category/stat чиним
  Object.values(S.chapterSettings||{}).forEach(cs=>{
    (cs.categories||[]).forEach(cat=>{
      (cat.stats||[]).forEach(st=>{
        if(st&&typeof st==='object'&&/** @type {any} */(st).derived)fix(/** @type {any} */(st).derived.operands);});});});
  return touched;}

/**
 * Переименовать главу как одну сущность, сохранив схему и денормализованные ссылки.
 * @param {string} oldName
 * @param {string} newName
 * @param {{moveNodes?:boolean}} [opts]
 */
export function renameChapter(oldName,newName,opts={}){
  const oldKey=String(oldName||'').trim(),newKey=String(newName||'').trim();
  if(!oldKey||!newKey||oldKey===newKey)return false;
  const source=S.chapterSettings?.[oldKey];
  if(source&&S.chapterSettings?.[newKey]&&S.chapterSettings[newKey]!==source)return false;
  const movedIds=new Set();
  (source?.categories||[]).forEach(cat=>(cat.stats||[]).forEach(st=>{const o=normalizeStatItem(st);if(o.id)movedIds.add(o.id);}));
  if(source){S.chapterSettings[newKey]=source;delete S.chapterSettings[oldKey];}
  if(opts.moveNodes!==false)S.nodes.forEach(n=>{if(n.chapter===oldKey)n.chapter=newKey;});
  Object.values(S.chapterSettings||{}).forEach(cs=>(cs.categories||[]).forEach(cat=>(cat.stats||[]).forEach(st=>{
    const operands=st&&typeof st==='object'&&/** @type {any} */(st).derived?.operands;
    (operands||[]).forEach(op=>{if(op.chapter===oldKey||movedIds.has(op.varId))op.chapter=newKey;});})));
  if(S.collapsedChapters.has(oldKey)){S.collapsedChapters.delete(oldKey);S.collapsedChapters.add(newKey);}
  const moveThemeKey=maps=>Object.values(maps||{}).forEach(map=>{if(map&&Object.prototype.hasOwnProperty.call(map,oldKey)){map[newKey]=map[oldKey];delete map[oldKey];}});
  moveThemeKey(S.chapterHueOverrides);moveThemeKey(S.chapterNodePalettes);
  for(const key of ['paletteChapterSel','paletteNodeChapterSel','paletteNodeInheritSel'])if(S[key]===oldKey)S[key]=newKey;
  return true;}

export function rebuildInitialStats(){
  const next={};
  Object.values(S.chapterSettings||{}).forEach(cs=>{
    (cs.categories||[]).forEach(cat=>{
      const catName=(cat.category||'').trim();
      if(!catName)return;
      (cat.stats||[]).map(normalizeStatItem).forEach(st=>{
        const name=(st.name||'').trim();
        if(!name)return;
        const legacyKey=`${catName}/${name}`,key=st.id?'@'+st.id:legacyKey;
        // Производный стат: ручное initial игнорируется, значение посчитает applyDerivedStats.
        if(st.derived){next[key]=0;if(next[legacyKey]===undefined)next[legacyKey]=0;return;}
        const iv=(st.initial&&typeof st.initial==='object')?st.initial:{value:0,text:''};
        let num=0;
        if(iv.value!==undefined&&iv.value!==null&&iv.value!==''){
          const n=Number(iv.value);if(!isNaN(n))num=n;}
        next[key]=num;next[legacyKey]=num;
        if(iv.text&&String(iv.text).trim()){
          const txt=String(iv.text).trim();next[key+'_txt']=txt;next[legacyKey+'_txt']=txt;}});});});
  // Производные — итеративно до стабилизации (цепочки «производный из производного»);
  // лимит 10 проходов — защита от циклических формул (не устоялось — остаётся как есть)
  const derived=compileDerived(S.chapterSettings||{});
  if(derived.length){
    for(let it=0;it<10;it++){
      const before=derived.map(d=>next[d.key]);
      applyDerivedStats(next,derived);
      let changed=false;
      for(let i=0;i<derived.length;i++)if(before[i]!==next[derived[i].key]){changed=true;break;}
      if(!changed)break;}}
  S.initialStats=next;}
