// @ts-check
// Этап 6.2 / задача 9: режим прохождения — интерактивная симуляция игрока.
// Вся фильтрация достигнутых глав и подготовка пользовательских эффектов живёт
// в модельном слое, чтобы UI не скрывал уже попавшие в состояние будущие данные.
import {getNextStats,checkRequirements,compileDerived,applyDerivedStats,legacyStatKey} from './stats.js';

/** @typedef {import('./types.js').Stats} Stats */
/** @typedef {import('./types.js').TreeNode} TreeNode */
/** @typedef {import('./types.js').TreeConnection} TreeConnection */
/** @typedef {{nodeId:number, connId:string|null, stats:Stats}} WalkthroughStep */
/** @typedef {{steps:WalkthroughStep[], currentStep:number}} WalkthroughState */

const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);

/** @param {any} st */
function normalizedStat(st){
  if(typeof st==='string')return {id:'',name:st,type:'both'};
  return {id:st?.id?String(st.id):'',name:String(st?.name||''),type:st?.type||st?.mode||'both'};
}

/**
 * Главы, которые пользователь реально достиг к текущему шагу.
 * Порядок — порядок первого посещения в истории.
 * @param {WalkthroughState} state
 * @param {TreeNode[]} nodes
 * @param {number|null} [includeNodeId] целевой блок следующего шага
 * @returns {string[]}
 */
export function getReachedChapters(state,nodes,includeNodeId=null){
  const byId=new Map((nodes||[]).map(n=>[Number(n.id),String(n.chapter||'')]));
  const out=[],seen=new Set();
  const add=id=>{const ch=byId.get(Number(id));if(ch&&!seen.has(ch)){seen.add(ch);out.push(ch);}};
  const upto=Math.max(0,Math.min(Number(state?.currentStep)||0,(state?.steps?.length||1)-1));
  for(let i=0;i<=upto;i++)add(state.steps[i]?.nodeId);
  if(includeNodeId!==null&&includeNodeId!==undefined)add(includeNodeId);
  return out;
}

/**
 * Все runtime-ключи переменных схемы, сгруппированные по главам.
 * @param {Object<string, any>} chapterSettings
 */
function schemaKeysByChapter(chapterSettings){
  const map=new Map();
  Object.entries(chapterSettings||{}).forEach(([chapter,cs])=>{
    const keys=[];
    (cs?.categories||[]).forEach(cat=>{
      const category=String(cat?.category||'').trim();if(!category)return;
      (cat?.stats||[]).forEach(raw=>{
        const st=normalizedStat(raw),name=st.name.trim();if(!name)return;
        const legacy=category+'/'+name;
        if(st.id)keys.push('@'+st.id,'@'+st.id+'_txt');
        keys.push(legacy,legacy+'_txt');
      });
    });
    map.set(chapter,keys);
  });
  return map;
}

/** Начальные значения только одной главы, без вычисления derived.
 * @param {string} chapter @param {Object<string, any>} chapterSettings @returns {Stats} */
function chapterInitialStats(chapter,chapterSettings){
  const out={};
  (chapterSettings?.[chapter]?.categories||[]).forEach(cat=>{
    const category=String(cat?.category||'').trim();if(!category)return;
    (cat?.stats||[]).forEach(raw=>{
      const st=normalizedStat(raw),name=st.name.trim();if(!name)return;
      const legacy=category+'/'+name,key=st.id?'@'+st.id:legacy;
      const iv=raw&&typeof raw==='object'&&raw.initial&&typeof raw.initial==='object'?raw.initial:{value:0,text:''};
      let value=0;if(!raw?.derived&&iv.value!==undefined&&iv.value!==null&&iv.value!==''){const n=Number(iv.value);if(Number.isFinite(n))value=n;}
      const isFollow=raw&&typeof raw==='object'&&raw.derived?.op==='follow';
      // follow читает legacy-ключ одноимённой переменной предыдущей главы.
      // Не затираем этот источник нулевым seed новой главы до applyDerivedStats().
      out[key]=value;if(legacy!==key&&!isFollow)out[legacy]=value;
      if(!raw?.derived&&iv.text!==undefined&&iv.text!==null&&String(iv.text).trim()){const text=String(iv.text).trim();out[key+'_txt']=text;if(legacy!==key)out[legacy+'_txt']=text;}
    });
  });
  return out;
}

/**
 * Удаляет из снимка состояния известные переменные глав, которых прохождение
 * ещё не достигло. Неизвестные legacy-ключи не уничтожаются: старые проекты
 * могут содержать требования без записи в текущей схеме.
 * @param {Stats} stats
 * @param {Object<string, any>} chapterSettings
 * @param {Iterable<string>} reachedChapters
 * @returns {Stats}
 */
export function filterStatsForReachedChapters(stats,chapterSettings,reachedChapters){
  const reached=new Set(reachedChapters||[]),next={...(stats||{})};
  // Legacy alias category/stat может намеренно повторяться в нескольких главах
  // (режим follow). Удаляем такой ключ только если НИ ОДНА его глава ещё не достигнута.
  const owners=new Map();
  for(const [chapter,keys] of schemaKeysByChapter(chapterSettings))for(const key of keys){
    if(!owners.has(key))owners.set(key,new Set());owners.get(key).add(chapter);
  }
  for(const [key,chapters] of owners){
    let keep=false;for(const chapter of chapters)if(reached.has(chapter)){keep=true;break;}
    if(!keep)delete next[key];
  }
  return next;
}

/**
 * Производные вычисляются только для уже достигнутых глав.
 * @param {import('./types.js').CompiledDerived[]|undefined|null} derivedList
 * @param {Iterable<string>} reachedChapters
 */
export function filterDerivedForReachedChapters(derivedList,reachedChapters){
  const reached=new Set(reachedChapters||[]);
  return (derivedList||[]).filter(d=>reached.has(String(d.chapter||'')));
}

/**
 * Инициализирует новую сессию прохождения. Если переданы узлы и схема,
 * начальный снимок уже очищен от переменных будущих глав.
 * @param {number} startNodeId
 * @param {Stats} initialStats
 * @param {TreeNode[]} [nodes]
 * @param {Object<string, any>} [chapterSettings]
 * @returns {WalkthroughState}
 */
export function initWalkthrough(startNodeId,initialStats,nodes=[],chapterSettings={}){
  let stats={...(initialStats||{})};
  if(nodes.length&&chapterSettings&&Object.keys(chapterSettings).length){
    const stub={steps:[{nodeId:startNodeId,connId:null,stats:{}}],currentStep:0};
    const reached=getReachedChapters(stub,nodes);
    stats=filterStatsForReachedChapters(stats,chapterSettings,reached);
    const derived=filterDerivedForReachedChapters(compileDerived(chapterSettings),reached);
    if(derived.length)applyDerivedStats(stats,derived);
    stats=filterStatsForReachedChapters(stats,chapterSettings,reached);
  }
  return {steps:[{nodeId:startNodeId,connId:null,stats}],currentStep:0};
}

/** @param {WalkthroughState} state @returns {number} */
export function getCurrentNode(state){return state.steps[state.currentStep].nodeId;}
/** @param {WalkthroughState} state @returns {Stats} */
export function getCurrentStats(state){return state.steps[state.currentStep].stats;}

/**
 * Все невыполненные требования одной связи. Проверяется каждое требование
 * тем же общим checkRequirements, что и весь маршрут.
 * @param {TreeConnection} conn
 * @param {Stats} currentStats
 */
export function getFailedRequirements(conn,currentStats){
  return (conn?.requirements||[]).filter(req=>req&&!checkRequirements([req],currentStats));
}

/**
 * Доступные связи с полным набором невыполненных требований для подсказки.
 * @param {WalkthroughState} state
 * @param {TreeNode[]} nodes
 * @param {TreeConnection[]} connections
 * @param {(chapter: string) => any} getStatSchemaForChapter
 * @returns {{conn:TreeConnection, available:boolean, failedReq?:any, failedReqs:any[]}[]}
 */
export function getAvailableChoices(state,nodes,connections,getStatSchemaForChapter){
  void getStatSchemaForChapter;
  const currentNodeId=getCurrentNode(state),currentStats=getCurrentStats(state);
  if(!nodes.find(n=>n.id===currentNodeId))return [];
  return connections.filter(c=>c.from===currentNodeId).map(conn=>{
    const available=checkRequirements(conn.requirements,currentStats);
    const failedReqs=available?[]:getFailedRequirements(conn,currentStats);
    return {conn,available,failedReq:failedReqs[0],failedReqs};
  });
}

/**
 * Безопасный предпросмотр выбора: ничего не применяет и не мутирует state.
 * @param {WalkthroughState} state
 * @param {TreeConnection} conn
 */
export function getChoicePreview(state,conn){
  const stats=getCurrentStats(state),available=checkRequirements(conn?.requirements,stats);
  return {
    connId:String(conn?.id??''),
    description:String(conn?.description||''),
    requirements:Array.isArray(conn?.requirements)?conn.requirements:[],
    consequences:Array.isArray(conn?.consequences)?conn.consequences:[],
    available,
    failedReqs:available?[]:getFailedRequirements(conn,stats),
  };
}

/**
 * Совершает шаг по связи. Производные и сами runtime-значения ограничиваются
 * текущей + ранее достигнутыми главами; целевая глава считается достигнутой
 * именно в момент перехода, поэтому continue/follow начинает работать сразу.
 * @param {WalkthroughState} state
 * @param {TreeConnection} conn
 * @param {TreeNode[]} nodes
 * @param {(chapter: string) => any} getStatSchemaForChapter
 * @param {import('./types.js').CompiledDerived[]} [derivedList]
 * @param {Object<string, any>} [chapterSettings]
 * @returns {WalkthroughState}
 */
export function makeChoice(state,conn,nodes,getStatSchemaForChapter,derivedList,chapterSettings={}){
  void getStatSchemaForChapter;
  const currentStats=getCurrentStats(state),targetNode=nodes.find(n=>n.id===conn.to);
  if(!targetNode)return state;
  const priorReached=getReachedChapters(state,nodes),reached=getReachedChapters(state,nodes,Number(targetNode.id));
  const filteredDerived=filterDerivedForReachedChapters(derivedList,reached);
  let baseStats=currentStats;
  const targetChapter=String(targetNode.chapter||'');
  if(targetChapter&&!priorReached.includes(targetChapter)){
    // Первая точка входа в главу: её обычные initial появляются сейчас, а derived
    // получают нулевой seed и затем считаются из накопленного прошлого состояния.
    baseStats={...currentStats,...chapterInitialStats(targetChapter,chapterSettings)};
  }
  let nextStats=getNextStats(baseStats,conn.consequences,filteredDerived);
  if(chapterSettings&&Object.keys(chapterSettings).length){
    nextStats=filterStatsForReachedChapters(nextStats,chapterSettings,reached);
    // Второй пересчёт после удаления будущих ключей гарантирует, что формула
    // достигнутой главы не использует случайно сохранённое значение будущей.
    if(filteredDerived.length)applyDerivedStats(nextStats,filteredDerived);
    nextStats=filterStatsForReachedChapters(nextStats,chapterSettings,reached);
  }
  const newSteps=state.steps.slice(0,state.currentStep+1);
  newSteps.push({nodeId:typeof conn.to==='number'?conn.to:parseInt(String(conn.to),10),connId:String(conn.id),stats:nextStats});
  return {steps:newSteps,currentStep:newSteps.length-1};
}

/**
 * Пользовательское представление текущих эффектов. Источник — схема глав,
 * а не сырые runtime-ключи. @varId/legacy алиасы схлопываются, `_txt` выводится
 * рядом с основной переменной, неизвестные @varId не попадают в результат.
 * @param {WalkthroughState} state
 * @param {TreeNode[]} nodes
 * @param {Object<string, any>} chapterSettings
 * @returns {{chapter:string,category:string,stats:{varId:string,name:string,type:string,value:any,text:string}[]}[]}
 */
export function getWalkthroughDisplayStats(state,nodes,chapterSettings){
  const current=getCurrentStats(state),reached=getReachedChapters(state,nodes),out=[];
  const knownCanonical=new Set(),knownLegacy=new Set(),seen=new Set();
  reached.forEach(chapter=>{
    const cs=chapterSettings?.[chapter];
    (cs?.categories||[]).forEach(cat=>{
      const category=String(cat?.category||'').trim();if(!category)return;
      const row={chapter,category,stats:[]};
      (cat?.stats||[]).forEach(raw=>{
        const st=normalizedStat(raw),name=st.name.trim();if(!name)return;
        const legacy=category+'/'+name,canonical=st.id?'@'+st.id:'';
        if(canonical)knownCanonical.add(canonical);
        knownLegacy.add(legacy);
        const identity=canonical||chapter+'\0'+legacy;if(seen.has(identity))return;seen.add(identity);
        const value=canonical&&own(current,canonical)?current[canonical]:own(current,legacy)?current[legacy]:0;
        const text=canonical&&own(current,canonical+'_txt')?current[canonical+'_txt']:own(current,legacy+'_txt')?current[legacy+'_txt']:'';
        row.stats.push({varId:st.id,name,type:st.type,value,text:text===undefined||text===null?'':String(text)});
      });
      if(row.stats.length)out.push(row);
    });
  });
  // Явное правило задачи 9.2: неизвестный канонический id не показываем,
  // но оставляем диагностическое предупреждение разработчику.
  Object.keys(current).forEach(key=>{
    if(!key.startsWith('@')||key.endsWith('_txt'))return;
    if(!knownCanonical.has(key))console.warn('[walkthrough] unknown variable id omitted:',key);
  });
  return out;
}

/** @param {WalkthroughState} state @param {number} [stepsBack] @returns {WalkthroughState} */
export function stepBack(state,stepsBack=1){return {...state,currentStep:Math.max(0,state.currentStep-stepsBack)};}
/** @param {WalkthroughState} state @param {number} stepIndex @returns {WalkthroughState} */
export function jumpToStep(state,stepIndex){return {...state,currentStep:Math.max(0,Math.min(stepIndex,state.steps.length-1))};}
/** @param {WalkthroughState} state @returns {WalkthroughStep[]} */
export function getHistory(state){return state.steps.slice(0,state.currentStep+1);}
