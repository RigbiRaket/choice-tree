// src/ui/search.js — поиск блоков и связей: подсказки, навигация (этап 1.3;
// проблема 10 — поиск по всем полям: описания, достижения, требования, эффекты, связи)
import {S} from '../state.js';
import {$,canvas,updateTransform} from './dom.js';
import {editNode,editConnection,positionConnEditor} from './editors.js';
import {showPathVariants} from './pathpanel.js';

// Текст требования/эффекта для поиска и подсказок: «Категория/Стат значение»
const reqText=r=>r?[r.category,r.stat,r.operator,r.value,r.text].filter(v=>v!==undefined&&v!==null&&v!=='').join(' '):'';
// Все текстовые поля достижения
const achText=a=>a?[a.text,a.steamDesc,a.howToGet].filter(Boolean).join(' '):'';

export function getSearchMatches(query){
  if(!query)return [];
  const q=query.toLowerCase();
  const has=v=>v&&String(v).toLowerCase().includes(q);
  const scored=S.nodes.map(n=>{
    let score=0,matchField='',matchText='';
    const machAch=(n.achievements||[]).find(a=>has(achText(a)));
    const machReq=(n.requirements||[]).find(r=>has(reqText(r)));
    if(n.id.toString()===q){score=100;matchField='id';}
    else if(has(n.title)){score=80;matchField='title';}
    else if(has(n.chapter)){score=60;matchField='chapter';}
    else if(has(n.description)){score=40;matchField='description';}
    else if(machAch){score=30;matchField='achievement';matchText=achText(machAch);}
    else if(machReq){score=25;matchField='requirement';matchText=reqText(machReq);}
    return score>0?{node:n,score,matchField,matchText}:null;}).filter(Boolean);
  // Связи: подписи, требования, эффекты — подсказка ведёт к блоку-источнику
  S.connections.forEach(c=>{
    let matchField='',matchText='';
    if(has(c.label1)){matchField='connLabel';matchText=c.label1;}
    else if(has(c.label2)){matchField='connLabel';matchText=c.label2;}
    else if((c.requirements||[]).some(r=>has(reqText(r)))){matchField='connReq';matchText=reqText((c.requirements||[]).find(r=>has(reqText(r))));}
    else if((c.consequences||[]).some(e=>has(reqText(e)))){matchField='connEff';matchText=reqText((c.consequences||[]).find(e=>has(reqText(e))));}
    if(!matchField)return;
    const n=S.nodes.find(nd=>nd.id===c.from);
    if(n)scored.push({node:n,conn:c,score:20,matchField,matchText});});
  scored.sort((a,b)=>b.score-a.score);
  return scored.slice(0,7);}
function highlightMatch(text,query){
  if(!query||!text)return text||'';
  const i=text.toLowerCase().indexOf(query.toLowerCase());if(i<0)return text;
  const maxLen=60;
  let snip=text;
  if(text.length>maxLen){const start=Math.max(0,i-20);snip=(start>0?'…':'')+text.slice(start,Math.min(text.length,i+40))+(i+40<text.length?'…':'');}
  const qi=snip.toLowerCase().indexOf(query.toLowerCase()),qb=snip.slice(0,qi),qm=snip.slice(qi,qi+query.length),qa=snip.slice(qi+query.length);
  return `${qb}<span class="search-highlight">${qm}</span>${qa}`;}
function showSearchSuggestions(){
  const q=$('search-input').value.trim();
  const sugBox=$('search-suggestions');
  if(!q){sugBox.style.display='none';return;}
  const matches=getSearchMatches(q);
  if(!matches.length){sugBox.style.display='none';return;}
  sugBox.innerHTML='';
  matches.forEach(({node,conn,matchField,matchText})=>{
    const item=document.createElement('div');item.className='search-suggestion-item';
    const title=document.createElement('div');title.className='s-title';title.innerHTML=highlightMatch(node.title,matchField==='title'?q:'');
    if(!title.innerHTML||title.innerHTML==='')title.textContent=node.title;
    const chapter=document.createElement('div');chapter.className='s-chapter';chapter.innerHTML=`📖${highlightMatch(node.chapter,matchField==='chapter'?q:'')}`;
    item.appendChild(title);item.appendChild(chapter);
    if(node.description&&matchField==='description'){const desc=document.createElement('div');desc.className='s-desc';desc.innerHTML=highlightMatch(node.description,q);item.appendChild(desc);}
    // Совпадение в требованиях блока или в полях связи — сниппет с пометкой
    if(matchText&&(matchField==='requirement'||matchField==='connLabel'||matchField==='connReq'||matchField==='connEff')){
      const snip=document.createElement('div');snip.className='s-desc';
      const icon=matchField==='requirement'?'📋':matchField==='connLabel'?'↦':matchField==='connReq'?'📋↦':'⚡↦';
      snip.innerHTML=`${icon} ${highlightMatch(matchText,q)}`;
      item.appendChild(snip);}
    const visibleAchs=(node.achievements||[]).filter(a=>a.text);
    if(visibleAchs.length){
      const ach=document.createElement('div');ach.className='s-ach';
      const labels=visibleAchs.map(a=>{
        const txt=highlightMatch(a.text,matchField==='achievement'?q:'');
        return a.imgUrl?`🖼️${txt}`:`🏆${txt}`;}).join('; ');
      ach.innerHTML=labels;
      item.appendChild(ach);}
    // Совпадение в описании/how-to достижения (не в его тексте) — тоже показать
    if(matchText&&matchField==='achievement'&&!visibleAchs.some(a=>a.text&&a.text.toLowerCase().includes(q))){
      const ach2=document.createElement('div');ach2.className='s-ach';
      ach2.innerHTML=`🏆 ${highlightMatch(matchText,q)}`;
      item.appendChild(ach2);}
    item.onclick=()=>{
      navigateToNode(node);
      if(conn)editConnection(conn); // совпадение в связи — открыть её редактор
      sugBox.style.display='none';$('search-input').value=node.title;};
    sugBox.appendChild(item);});
  sugBox.style.display='block';}
export function navigateToNode(node){
  S.selectedNodeId=node.id;S.activePathHash=null;
  editNode(node);positionConnEditor();
  const rect=canvas.getBoundingClientRect();
  S.canvasOffsetX=(rect.width/2)-(node.x+node.width/2)*S.scale;
  S.canvasOffsetY=(rect.height/2)-(node.y+node.height/2)*S.scale;
  updateTransform();showPathVariants(node.id);}
export function performSearch(){
  const q=$('search-input').value.trim().toLowerCase();if(!q)return;
  const m=getSearchMatches(q)[0];
  if(m){navigateToNode(m.node);if(m.conn)editConnection(m.conn);}
  else alert('Блок не найден!');}
$('search-toggle').onclick=()=>{
  const inp=$('search-input');
  if(inp.classList.contains('hidden')){inp.classList.remove('hidden');inp.focus();}
  else{inp.classList.add('hidden');$('search-suggestions').style.display='none';}};
$('search-input').addEventListener('input',showSearchSuggestions);
$('search-input').addEventListener('keydown',e=>{if(e.key==='Enter'){performSearch();$('search-suggestions').style.display='none';}if(e.key==='Escape'){$('search-input').classList.add('hidden');$('search-suggestions').style.display='none';}});
document.addEventListener('click',e=>{if(!e.target.closest('.search-box'))$('search-suggestions').style.display='none';});
