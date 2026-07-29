// src/ui/pathpanel.js — подсветка путей на графе и панель вариантов путей
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {getNode,getPathsToNodeAsync,getPathsToConnAsync,getPathHash} from '../model/livegraph.js';
import {$} from './dom.js';
import {_getNodeStrokeForReset} from './palette.js';
import {_resetHighlightVisuals} from '../render/svg.js';

export function clearHighlight(){
  S.pathKeyFilters=[];S.excludedAchievements=[];S.includedAchievements=[];
  S.showKeyEventSearch=false;S.showExcludeAchSearch=false;S.showIncludeAchSearch=false;
  S.pathFilterAvailable=false;S.pathFilterUnavailable=false;
  _resetHighlightVisuals();
  S.activePathHash=null;S.selectedNodeId=null;S._lastForceConnId=null;
  $('path-variants-panel').style.display='none';}
export function softClearHighlight(){
  S.pathKeyFilters=[];S.excludedAchievements=[];S.includedAchievements=[];
  S.showKeyEventSearch=false;S.showExcludeAchSearch=false;S.showIncludeAchSearch=false;
  S.pathFilterAvailable=false;S.pathFilterUnavailable=false;
  S.activePathHash=null;S._lastForceConnId=null;
  _resetHighlightVisuals();
  $('path-variants-panel').style.display='none';}
// Кнопка ✕ панели путей. Раньше в шаблоне был onclick="clearHighlight()" —
// после сборки в IIFE глобальной clearHighlight нет, клик падал с ReferenceError,
// и зелёная подсветка путей оставалась на графе (Проблемы4 п.6).
$('path-variants-close').onclick=()=>clearHighlight();

export function highlightAllPaths(all,targetId){
  const vN=new Set(),vC=new Set(),iN=new Set(),iC=new Set();
  all.forEach(p=>{
    const pN=p.steps.map(s=>s.nodeId),pC=p.steps.map(s=>String(s.connId));
    if(p.isFullyValid){pN.forEach(id=>vN.add(id));pC.forEach(id=>vC.add(id));vN.add(targetId);}
    else{pN.forEach(id=>iN.add(id));pC.forEach(id=>iC.add(id));iN.add(targetId);}});
  vN.forEach(id=>iN.delete(id));vC.forEach(id=>iC.delete(id));
  document.querySelectorAll('g.node-group').forEach(g=>{
    const nid=parseInt(g.dataset.nodeId),r=g.querySelector('.node-rect');if(!r)return;
    if(vN.has(nid)){r.setAttribute('stroke','#3ecf1e');r.setAttribute('stroke-width','4');r.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else if(iN.has(nid)){r.setAttribute('stroke','#e8394b');r.setAttribute('stroke-width','3');r.setAttribute('stroke-dasharray','8 4');g.style.opacity='0.6';g.classList.remove('focus-dimmed');}
    else{const n=getNode(nid);r.setAttribute('stroke',_getNodeStrokeForReset(n));r.setAttribute('stroke-width','2.5');r.setAttribute('stroke-dasharray',n?.isSpoiler&&!S.allSpoilersVisible?'5 3':'none');g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  document.querySelectorAll('.connection-group').forEach(g=>{
    const cid=g.dataset.connId,p=g.querySelector('path');if(!p)return;
    if(vC.has(cid)){p.setAttribute('stroke','#3ecf1e');p.setAttribute('stroke-width','4');p.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else if(iC.has(cid)){p.setAttribute('stroke','#e8394b');p.setAttribute('stroke-width','3');p.setAttribute('stroke-dasharray','8 4');g.style.opacity='0.6';g.classList.remove('focus-dimmed');}
    else{p.setAttribute('stroke',S.isDarkMode?'#888':'#555');p.setAttribute('stroke-width','3');p.setAttribute('stroke-dasharray','none');g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  document.querySelectorAll('.conn-ui-group').forEach(g=>{
    const cid=g.dataset.connId;
    if(vC.has(cid)||iC.has(cid)){g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else{g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  _highlightAchievementConns(targetId);}
export function highlightSpecificPath(pObj,targetId){
  const pC=new Set((pObj.steps||[]).map(s=>String(s.connId)));
  const pN=new Set((pObj.steps||[]).map(s=>s.nodeId));
  if(targetId)pN.add(targetId);
  const col=pObj.isFullyValid?'#3ecf1e':'#e8394b';
  document.querySelectorAll('g.node-group').forEach(g=>{
    const nid=parseInt(g.dataset.nodeId),r=g.querySelector('.node-rect');if(!r)return;
    if(pN.has(nid)){r.setAttribute('stroke',col);r.setAttribute('stroke-width','4');r.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else{const n=getNode(nid);r.setAttribute('stroke',_getNodeStrokeForReset(n));r.setAttribute('stroke-width','2.5');r.setAttribute('stroke-dasharray',n?.isSpoiler&&!S.allSpoilersVisible?'5 3':'none');g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  document.querySelectorAll('.connection-group').forEach(g=>{
    const cid=g.dataset.connId,p=g.querySelector('path');if(!p)return;
    if(pC.has(cid)){p.setAttribute('stroke',col);p.setAttribute('stroke-width','4');p.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else{p.setAttribute('stroke',S.isDarkMode?'#888':'#555');p.setAttribute('stroke-width','3');p.setAttribute('stroke-dasharray','none');g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  document.querySelectorAll('.conn-ui-group').forEach(g=>{
    if(pC.has(g.dataset.connId)){g.style.opacity='1';g.classList.remove('focus-dimmed');}
    else{g.style.opacity='0.12';g.classList.add('focus-dimmed');}});
  _highlightAchievementConns(targetId);}
export function _highlightAchievementConns(targetId){
  const node=getNode(targetId);
  if(!node||!node.achievements)return;
  // Один сбор селекторов вместо querySelectorAll на каждое достижение;
  // жёлтым выделяются и связи (pathType='conn'), и блоки (pathType='node' — Проблемы4 п.2)
  const cids=new Set(),nids=new Set();
  node.achievements.forEach(ach=>{
    if(ach.pathType==='conn'&&ach.pathId)cids.add(String(ach.pathId));
    if(ach.pathType==='node'&&ach.pathId)nids.add(String(ach.pathId));});
  if(cids.size){
    document.querySelectorAll('.connection-group').forEach(g=>{
      if(cids.has(g.dataset.connId)){
        const p=g.querySelector('path');
        if(p){p.setAttribute('stroke','#eab308');p.setAttribute('stroke-width','4');p.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');}}});
    document.querySelectorAll('.conn-ui-group').forEach(g=>{
      if(cids.has(g.dataset.connId)){g.style.opacity='1';g.classList.remove('focus-dimmed');}});}
  if(nids.size){
    document.querySelectorAll('g.node-group').forEach(g=>{
      if(nids.has(String(g.dataset.nodeId))){
        const r=g.querySelector('.node-rect');
        if(r){r.setAttribute('stroke','#eab308');r.setAttribute('stroke-width','4');r.setAttribute('stroke-dasharray','none');g.style.opacity='1';g.classList.remove('focus-dimmed');}}});}}
export async function showPathVariants(targetNodeId,forceSelectConnId=null){
  const panel=$('path-variants-panel'),list=$('path-variants-list'),spinner=$('path-variants-spinner');
  list.innerHTML='';
  list.style.display='none';
  spinner.style.display='block';
  panel.style.display='block';
  $('path-variants-title').textContent=forceSelectConnId
    ?t('pathsToConn')
    :t('pathsToNode');
  const allPaths=forceSelectConnId
    ?await getPathsToConnAsync(forceSelectConnId)
    :await getPathsToNodeAsync(targetNodeId);
  spinner.style.display='none';
  list.style.display='block';
  if(!allPaths.length){panel.style.display='none';highlightSpecificPath({steps:[],isFullyValid:false},targetNodeId);return;}
  const filterBar=document.createElement('div');
  filterBar.className='pv-filterbar';
  const mkToggleBtn=(label,active,onClick)=>{
    const b=document.createElement('button');
    b.textContent=label;
    b.className='pv-chip'+(active?' on-green':'');
    b.onclick=()=>{onClick(b);};
    return b;};
  filterBar.appendChild(mkToggleBtn(t('filterAvailable'),S.pathFilterAvailable,()=>{S.pathFilterAvailable=!S.pathFilterAvailable;showPathVariants(targetNodeId,forceSelectConnId);}));
  filterBar.appendChild(mkToggleBtn(t('filterUnavailable'),S.pathFilterUnavailable,()=>{S.pathFilterUnavailable=!S.pathFilterUnavailable;showPathVariants(targetNodeId,forceSelectConnId);}));
  const keyEvtToggle=document.createElement('button');
  keyEvtToggle.className='pv-chip'+(S.showKeyEventSearch||S.pathKeyFilters.length?' on-blue':'');
  keyEvtToggle.textContent=t('keyEvents')+(S.pathKeyFilters.length?`(${S.pathKeyFilters.length})`:'');
  keyEvtToggle.onclick=()=>{S.showKeyEventSearch=!S.showKeyEventSearch;showPathVariants(targetNodeId,forceSelectConnId);};
  filterBar.appendChild(keyEvtToggle);
  const exclAchToggle=document.createElement('button');
  exclAchToggle.className='pv-chip'+(S.showExcludeAchSearch||S.excludedAchievements.length?' on-amber':'');
  exclAchToggle.textContent=t('excludeAchs')+(S.excludedAchievements.length?`(${S.excludedAchievements.length})`:'');
  exclAchToggle.onclick=()=>{S.showExcludeAchSearch=!S.showExcludeAchSearch;showPathVariants(targetNodeId,forceSelectConnId);};
  filterBar.appendChild(exclAchToggle);
  // Проблемы4 п.5: «Выбрать достижения» — оставить только пути, где они получаются
  const inclAchToggle=document.createElement('button');
  inclAchToggle.className='pv-chip'+(S.showIncludeAchSearch||S.includedAchievements.length?' on-green':'');
  inclAchToggle.textContent=t('includeAchs')+(S.includedAchievements.length?`(${S.includedAchievements.length})`:'');
  inclAchToggle.onclick=()=>{S.showIncludeAchSearch=!S.showIncludeAchSearch;showPathVariants(targetNodeId,forceSelectConnId);};
  filterBar.appendChild(inclAchToggle);
  list.appendChild(filterBar);
  if(S.showKeyEventSearch||S.pathKeyFilters.length){    const keySection=document.createElement('div');
    keySection.className='pv-section-blue';
    if(S.pathKeyFilters.length){
      const chain=document.createElement('div');chain.className='pv-chain';
      const chainLbl=document.createElement('span');chainLbl.className='pv-chain-lbl';chainLbl.textContent=t('chainLbl');
      chain.appendChild(chainLbl);
      S.pathKeyFilters.forEach((kf,ki)=>{
        if(ki>0){const arr=document.createElement('span');arr.className='pv-chain-arrow';arr.textContent='→';chain.appendChild(arr);}
        const tag=document.createElement('div');tag.className='pv-tag';
        tag.innerHTML=`<span>${kf.label}</span>`;
        const rm=document.createElement('button');rm.textContent='✕';
        rm.onclick=()=>{S.pathKeyFilters.splice(ki,1);showPathVariants(targetNodeId,forceSelectConnId);};
        tag.appendChild(rm);chain.appendChild(tag);});
      const clearAll=document.createElement('button');clearAll.textContent=t('clearAll');
      clearAll.className='pv-clear';
      clearAll.onclick=()=>{S.pathKeyFilters=[];showPathVariants(targetNodeId,forceSelectConnId);};
      chain.appendChild(clearAll);
      keySection.appendChild(chain);}
    if(S.showKeyEventSearch){
      const srchWrap=document.createElement('div');srchWrap.className='pv-search-wrap';
      const srchInp=document.createElement('input');
      srchInp.type='text';
      srchInp.placeholder=S.pathKeyFilters.length
        ?t('keySearchNext')
        :t('keySearch');
      srchInp.className='pv-search-input';
      const srchDrop=document.createElement('div');
      srchDrop.className='pv-search-drop';
      const getEventMatches=(q)=>{
        if(!q)return [];
        const ql=q.toLowerCase(),res=[];
        S.nodes.forEach(n=>{
          if(n.title.toLowerCase().includes(ql)||n.chapter?.toLowerCase().includes(ql)||(n.achievements||[]).some(a=>a.text&&a.text.toLowerCase().includes(ql)))
            res.push({type:'node',id:n.id,label:n.title,sub:`📖${n.chapter||''}`});});
        S.connections.forEach(c=>{
          if(c.label1.toLowerCase().includes(ql)){
            const to=getNode(c.to);
            res.push({type:'conn',id:c.id,label:c.label1,sub:`→${to?.title||''}`});}});
        if(S.pathKeyFilters.length){
          const lastKf=S.pathKeyFilters[S.pathKeyFilters.length-1];
          return res.filter(m=>{
            return allPaths.some(p=>{
              let lastIdx=-1;
              if(lastKf.type==='node'){
                const si=p.steps.findIndex(s=>s.nodeId===lastKf.id);
                if(si===-1&&targetNodeId!==lastKf.id)return false;
                lastIdx=si;}else {
                const si=p.steps.findIndex(s=>String(s.connId)===String(lastKf.id));
                if(si===-1)return false;
                lastIdx=si;}
              if(m.type==='node'){
                return p.steps.findIndex((s,i)=>i>lastIdx&&s.nodeId===m.id)!==-1||
                       (targetNodeId===m.id&&lastIdx<p.steps.length);}else {
                return p.steps.findIndex((s,i)=>i>lastIdx&&String(s.connId)===String(m.id))!==-1;}});});}
        return res.slice(0,6);};
      srchInp.oninput=()=>{
        const q=srchInp.value.trim(),matches=getEventMatches(q);
        srchDrop.innerHTML='';
        if(!matches.length){srchDrop.style.display='none';return;}
        matches.forEach(m=>{
          const it=document.createElement('div');
          it.className='pv-search-item';
          it.innerHTML=`<div class="pv-search-item-title">${m.label}</div><div class="pv-search-item-sub">${m.sub}</div>`;
          it.onmousedown=e=>{
            e.preventDefault();
            S.pathKeyFilters.push(m);
            srchInp.value='';srchDrop.style.display='none';
            showPathVariants(targetNodeId,forceSelectConnId);};
          srchDrop.appendChild(it);});
        srchDrop.style.display='block';};
      srchInp.onblur=()=>setTimeout(()=>srchDrop.style.display='none',150);
      srchWrap.appendChild(srchInp);srchWrap.appendChild(srchDrop);
      keySection.appendChild(srchWrap);}
    list.appendChild(keySection);}
  /* ===== Фильтры по достижениям (Проблемы4 п.3–5).
     Ключ выбора — "nodeId::index": адресует КОНКРЕТНОЕ достижение, а не блок
     (раньше блок с двумя достижениями показывал только первое — п.4).
     Поиск — по всем полям достижения: название, описание Steam, «как получить»,
     плюс заголовок блока (п.3). Общий конструктор секции — для «Исключить»
     (пути с достижением отбрасываются) и «Выбрать» (остаются только пути с ним, п.5). ===== */
  const allAchEntries=[];
  S.nodes.forEach(n=>(n.achievements||[]).forEach((a,i)=>{
    if(a&&a.text)allAchEntries.push({key:`${n.id}::${i}`,node:n,ach:a});}));
  const achEntryByKey=new Map(allAchEntries.map(e=>[e.key,e]));
  const mkAchSection=(cls,lblText,selected,tagCls)=>{
    const section=document.createElement('div');
    section.className=cls;
    if(!allAchEntries.length){
      const no=document.createElement('div');no.className='pv-note-muted';no.textContent=t('noAchBlocks');
      section.appendChild(no);
      return section;}
    const lbl=document.createElement('div');lbl.className='pv-ach-lbl';
    lbl.textContent=lblText;
    section.appendChild(lbl);
    const achList=document.createElement('div');achList.className='pv-ach-list';
    // Выбранные — тегами с ✕
    selected.forEach(key=>{
      const e=achEntryByKey.get(key);
      if(!e)return;
      const tag=document.createElement('button');
      tag.className='pv-ach-tag '+tagCls;
      tag.textContent=(e.ach.imgUrl?'🖼️ ':'')+e.ach.text.slice(0,30)+(e.ach.text.length>30?'…':'')+' ✕';
      tag.title=e.ach.text+' (Блок: '+e.node.title+')';
      tag.onclick=()=>{
        const idx=selected.indexOf(key);
        if(idx>=0)selected.splice(idx,1);
        showPathVariants(targetNodeId,forceSelectConnId);};
      achList.appendChild(tag);});
    if(selected.length){
      const clrBtn=document.createElement('button');clrBtn.textContent=t('clearExcluded');
      clrBtn.className='pv-ach-clear';
      clrBtn.onclick=()=>{selected.length=0;showPathVariants(targetNodeId,forceSelectConnId);};
      achList.appendChild(clrBtn);}
    section.appendChild(achList);
    // Поиск по всем полям достижений
    const srchWrap=document.createElement('div');srchWrap.className='pv-search-wrap';
    srchWrap.style.marginTop=selected.length?'8px':'0';
    const srchInp=document.createElement('input');
    srchInp.type='text';srchInp.placeholder=t('achSearchPlaceholder');
    srchInp.className='pv-search-input';
    const srchDrop=document.createElement('div');srchDrop.className='pv-search-drop';
    const renderMatches=()=>{
      const q=srchInp.value.trim().toLowerCase();
      srchDrop.innerHTML='';
      const matches=allAchEntries.filter(e=>{
        if(selected.includes(e.key))return false;
        if(!q)return true; // пустой запрос — показать все доступные
        return [e.ach.text,e.ach.steamDesc,e.ach.howToGet,e.node.title]
          .some(v=>v&&String(v).toLowerCase().includes(q));}).slice(0,8);
      if(!matches.length){srchDrop.style.display='none';return;}
      matches.forEach(e=>{
        const it=document.createElement('div');
        it.className='pv-search-item';
        const sub=[e.node.title&&'📦 '+e.node.title,e.ach.steamDesc,e.ach.howToGet].filter(Boolean).join(' · ');
        it.innerHTML=`<div class="pv-search-item-title">🏆 ${e.ach.text}</div><div class="pv-search-item-sub">${sub}</div>`;
        it.onmousedown=ev=>{
          ev.preventDefault();
          selected.push(e.key);
          showPathVariants(targetNodeId,forceSelectConnId);};
        srchDrop.appendChild(it);});
      srchDrop.style.display='block';};
    srchInp.oninput=renderMatches;
    srchInp.onfocus=renderMatches;
    srchInp.onblur=()=>setTimeout(()=>srchDrop.style.display='none',150);
    srchWrap.appendChild(srchInp);srchWrap.appendChild(srchDrop);
    section.appendChild(srchWrap);
    return section;};
  if(S.showExcludeAchSearch||S.excludedAchievements.length)
    list.appendChild(mkAchSection('pv-section-amber',t('excludeSelect'),S.excludedAchievements,'excluded'));
  if(S.showIncludeAchSearch||S.includedAchievements.length)
    list.appendChild(mkAchSection('pv-section-green',t('includeSelect'),S.includedAchievements,'included'));
  let filtered=allPaths.filter(p=>{
    if(S.pathFilterAvailable&&p.isFullyValid)return true;
    if(S.pathFilterUnavailable&&!p.isFullyValid)return true;
    if(!S.pathFilterAvailable&&!S.pathFilterUnavailable)return true;
    return false;});
  // Получается ли достижение entry на пути p (учитывает «Выбрать определённый путь»)
  const achEarnedOnPath=(p,e)=>{
    const nid=e.node.id;
    const onPath=p.steps.some(s=>s.nodeId===nid)||targetNodeId===nid;
    if(!onPath)return false;
    if(e.ach.pathType==='node'&&e.ach.pathId)
      return p.steps.some(s=>String(s.nodeId)===String(e.ach.pathId))||String(targetNodeId)===String(e.ach.pathId);
    if(e.ach.pathType==='conn'&&e.ach.pathId)
      return p.steps.some(s=>String(s.connId)===String(e.ach.pathId));
    return true;};
  // Исключённые достижения: пути, где они получаются, отбрасываются (Проблемы4 п.3)
  if(S.excludedAchievements.length){
    const excl=S.excludedAchievements.map(k=>achEntryByKey.get(k)).filter(Boolean);
    filtered=filtered.filter(p=>!excl.some(e=>achEarnedOnPath(p,e)));}
  // Выбранные достижения: остаются только пути, где получаются ВСЕ (Проблемы4 п.5)
  if(S.includedAchievements.length){
    const incl=S.includedAchievements.map(k=>achEntryByKey.get(k)).filter(Boolean);
    filtered=filtered.filter(p=>incl.every(e=>achEarnedOnPath(p,e)));}
  if(S.pathKeyFilters.length){
    filtered=filtered.filter(p=>{
      let lastIdx=-1;
      return S.pathKeyFilters.every(kf=>{
        if(kf.type==='node'){
          const idx=p.steps.findIndex((s,i)=>i>lastIdx&&s.nodeId===kf.id);
          const isTarget=targetNodeId===kf.id;
          if(idx===-1&&!isTarget)return false;
          if(idx!==-1)lastIdx=idx;
          return true;}
        if(kf.type==='conn'){
          const idx=p.steps.findIndex((s,i)=>i>lastIdx&&String(s.connId)===String(kf.id));
          if(idx===-1)return false;
          lastIdx=idx;return true;}
        return true;});});}
  filtered.sort((a,b)=>a.isFullyValid!==b.isFullyValid?(a.isFullyValid?-1:1):a.steps.length-b.steps.length);
  if(allPaths.truncated){
    const note=document.createElement('div');
    note.className='pv-note';
    note.textContent=t('truncatedNote');
    list.appendChild(note);}
  const ctrlRow=document.createElement('div');
  ctrlRow.className='pv-ctrl-row';
  const showAllBtn=document.createElement('button');
  showAllBtn.className='pv-ctrl-green';
  showAllBtn.textContent=t('showAllPaths');
  showAllBtn.onclick=()=>{
    ctrlRow.querySelectorAll('button').forEach(b=>{b.style.opacity='0.5';b.style.fontWeight='normal';});
    showAllBtn.style.opacity='1';showAllBtn.style.fontWeight='bold';
    S.activePathHash='ALL';highlightAllPaths(filtered,targetNodeId);};
  ctrlRow.appendChild(showAllBtn);
  const maxAchBtn=document.createElement('button');
  maxAchBtn.className='pv-ctrl-amber';
  maxAchBtn.textContent=t('maxAchievements');
  maxAchBtn.onclick=()=>{
    let bestPath=null,bestCount=-1;
    filtered.forEach(p=>{
      // Считаем через общий предикат: те же правила, что у фильтров (ключ nodeId::idx)
      const count=allAchEntries.filter(e=>!S.excludedAchievements.includes(e.key)&&achEarnedOnPath(p,e)).length;
      if(count>bestCount){bestCount=count;bestPath=p;}});
    if(bestPath){
      ctrlRow.querySelectorAll('button').forEach(b=>{b.style.opacity='0.5';b.style.fontWeight='normal';});
      maxAchBtn.style.opacity='1';maxAchBtn.style.fontWeight='bold';
      S.activePathHash=getPathHash(bestPath);highlightSpecificPath(bestPath,targetNodeId);}};
  ctrlRow.appendChild(maxAchBtn);
  list.appendChild(ctrlRow);
  if(!filtered.length){
    const empty=document.createElement('div');
    empty.className='pv-empty';
    empty.textContent=t('noPathsFiltered');
    list.appendChild(empty);panel.style.display='block';return;}
  let activeIdx=-1;
  if(S.activePathHash==='ALL')activeIdx=-1;
  else if(forceSelectConnId){
    const i=filtered.findIndex(p=>p.steps.some(s=>String(s.connId)===String(forceSelectConnId)));
    if(i!==-1)activeIdx=i;}else if(S.activePathHash){
    const i=filtered.findIndex(p=>getPathHash(p)===S.activePathHash);
    if(i!==-1)activeIdx=i;}
  if(activeIdx===-1&&S.activePathHash!=='ALL')activeIdx=0;
  const PAGE=10;
  let shownCount=0;
  const buttons=[];
  let foundFirst=false;
  const pathsRow=document.createElement('div');
  pathsRow.className='pv-paths-row';
  list.appendChild(pathsRow);
  let moreBtn=null;
  const renderPaths=(from2,to2)=>{
    for(let idx=from2;idx<Math.min(to2,filtered.length);idx++){
      const pObj=filtered[idx];
      const isValid=pObj.isFullyValid;
      const btn=document.createElement('button');
      btn.className='pv-path-btn '+(isValid?'valid':'invalid');
      let prefix=isValid?'✓ ':'✗ ';
      if(isValid&&!foundFirst){prefix+=t('shortestPrefix');foundFirst=true;}
      const tt=pObj.steps.map(s=>S.connById.get(String(s.connId))?.label1).filter(Boolean).join(' → ')||t('pathN',{n:idx+1});
      btn.title=tt;btn.textContent=prefix+tt;
      btn.onclick=()=>{
        showAllBtn.style.opacity='0.5';showAllBtn.style.fontWeight='normal';
        maxAchBtn.style.opacity='0.5';maxAchBtn.style.fontWeight='normal';
        buttons.forEach(b=>{b.style.opacity='0.5';b.style.fontWeight='normal';});
        btn.style.opacity='1';btn.style.fontWeight='bold';
        S.activePathHash=getPathHash(pObj);highlightSpecificPath(pObj,targetNodeId);};
      pathsRow.appendChild(btn);buttons.push(btn);}};
  renderPaths(0,PAGE);shownCount=Math.min(PAGE,filtered.length);
  if(filtered.length>PAGE){
    moreBtn=document.createElement('button');
    moreBtn.className='pv-more-btn';
    moreBtn.textContent=t('showMorePaths',{n:Math.min(PAGE,filtered.length-shownCount)});
    moreBtn.onclick=()=>{
      const prev=shownCount;renderPaths(prev,prev+PAGE);
      shownCount=Math.min(prev+PAGE,filtered.length);
      if(shownCount>=filtered.length)moreBtn.remove();
      else moreBtn.textContent=t('showMorePaths',{n:Math.min(PAGE,filtered.length-shownCount)});};
    list.appendChild(moreBtn);}
  panel.style.display='block';
  if(activeIdx===-1)showAllBtn.click();
  else if(buttons[activeIdx])buttons[activeIdx].click();}
