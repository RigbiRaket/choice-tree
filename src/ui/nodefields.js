// src/ui/nodefields.js — подключаемые «поля узла» (этап 5.4).
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {getNode} from '../model/livegraph.js';
import {emitModelChange} from '../model/events.js';
import {formatRequirements} from '../model/stats.js';
import {canGraphMatchKeyEvents} from '../model/pathfilters.js';
import {getAchievementPathEvents,normalizeAchievement} from '../model/achievements.js';
import {$,getWrappedLines} from './dom.js';
import {cloneState,commitHistory,flushPendingSaves,scheduleModelCommit} from './history.js';
import {createIcon,setIconText,setIconTooltip} from './icons.js';

/** @type {Array<{key:string,buildEditor?:Function,measure?:Function,renderCanvas?:Function}>} */
export const NODE_FIELDS=[];
export const registerNodeField=f=>{NODE_FIELDS.push(f);};
export const buildFieldEditors=node=>{NODE_FIELDS.forEach(f=>f.buildEditor&&f.buildEditor(node));};
export const measureFields=(node,y)=>NODE_FIELDS.reduce((acc,f)=>f.measure?f.measure(node,acc):acc,y);
export const renderFieldsOnCanvas=(g,node,textY,ctx)=>NODE_FIELDS.reduce((acc,f)=>f.renderCanvas?f.renderCanvas(g,node,acc,ctx):acc,textY);

// Because the next card starts at textY-6, a 16px flow gap yields a true 10px
// visible gap between consecutive achievement card rects.
const ACHIEVEMENT_CARD_GAP=16;

function eventLabel(event){
  if(event.type==='node'){
    const n=getNode(event.id);return n?`${n.title} (ID: ${n.id})`:`Блок ID: ${event.id}`;}
  const c=S.connById.get(String(event.id));
  if(!c)return `Связь ID: ${event.id}`;
  return `${c.label1||'Вариант'} · ${getNode(c.from)?.title||c.from} → ${getNode(c.to)?.title||c.to}`;
}
const eventIconName=event=>event.type==='node'?'add-node':'add-connection';
function syncLegacyAchievementPath(ach){
  const events=getAchievementPathEvents(ach);ach.pathEvents=events;
  ach.pathType=events.length===1?events[0].type:(events.length?'events':null);
  ach.pathId=events.length===1?events[0].id:null;
}
function showAchievementPaths(node,ach){
  queueMicrotask(()=>S.fx.showAchievementSpecificPaths?.(node.id,ach));
}
function buildAchievementPathEditor(node,ach,card){
  const label=document.createElement('label');label.className='ed-lbl ed-lbl-amber';label.textContent=t('achPath');card.appendChild(label);
  const host=document.createElement('div');host.className='ed-ach-path-events';
  const tags=document.createElement('div');tags.className='ed-ach-path-tags';
  const searchWrap=document.createElement('div');searchWrap.className='ed-ach-path-search-wrap';
  const input=document.createElement('input');input.type='text';input.className='ed-inp ed-ach-path-search';input.placeholder=t('achPathSearchPlaceholder');
  const drop=document.createElement('div');drop.className='ed-ach-path-drop';
  const controls=document.createElement('div');controls.className='ed-ach-path-controls';
  const showBtn=document.createElement('button');showBtn.type='button';showBtn.className='ed-ach-path-show';showBtn.textContent=t('achPathShow');
  const clearBtn=document.createElement('button');clearBtn.type='button';clearBtn.className='ed-ach-path-clear';clearBtn.textContent=t('achPathClear');
  const renderTags=()=>{
    tags.innerHTML='';const events=getAchievementPathEvents(ach);ach.pathEvents=events;
    events.forEach((event,index)=>{
      const tag=document.createElement('button');tag.type='button';tag.className='ed-ach-path-tag';
      tag.appendChild(createIcon(eventIconName(event)));const tagLabel=document.createElement('span');tagLabel.className='ui-label';tagLabel.textContent=`${index+1}. ${eventLabel(event)}`;tag.appendChild(tagLabel);tag.appendChild(createIcon('close','ui-icon tag-close-icon'));setIconTooltip(tag,t('achPathRemove'));
      tag.onclick=()=>{ach.pathEvents.splice(index,1);syncLegacyAchievementPath(ach);renderTags();commitHistory('Изменить путь достижения');showAchievementPaths(node,ach);};
      tags.appendChild(tag);});
    clearBtn.disabled=!events.length;showBtn.disabled=!events.length;};
  const allCandidates=()=>[
    ...S.nodes.map(n=>({type:'node',id:n.id,label:`Блок: ${n.title}`,sub:`ID: ${n.id} · ${n.chapter||''}`})),
    ...S.connections.map(c=>({type:'conn',id:c.id,label:`Связь: ${c.label1||'Вариант'}`,sub:`${getNode(c.from)?.title||c.from} → ${getNode(c.to)?.title||c.to}`})),
  ];
  const renderMatches=()=>{
    const q=input.value.trim().toLowerCase();drop.innerHTML='';
    let candidates=allCandidates().filter(x=>!q||`${x.label} ${x.sub}`.toLowerCase().includes(q));
    // Структурная проверка запускается только для первых текстовых совпадений.
    candidates=candidates.slice(0,60).filter(candidate=>canGraphMatchKeyEvents(
      S.nodes,S.outConnsMap,S.inConnsMap,node.id,null,[...getAchievementPathEvents(ach),candidate])).slice(0,12);
    if(!candidates.length){drop.style.display='none';return;}
    candidates.forEach(candidate=>{
      const item=document.createElement('button');item.type='button';item.className='ed-ach-path-item';
      const title=document.createElement('strong');title.appendChild(createIcon(candidate.type==='node'?'add-node':'add-connection'));const titleText=document.createElement('span');titleText.textContent=candidate.label;title.appendChild(titleText);
      const sub=document.createElement('small');sub.textContent=candidate.sub;item.appendChild(title);item.appendChild(sub);
      item.onmousedown=event=>{event.preventDefault();ach.pathEvents=[...getAchievementPathEvents(ach),{type:candidate.type,id:candidate.id,label:candidate.label}];syncLegacyAchievementPath(ach);input.value='';drop.style.display='none';renderTags();commitHistory('Изменить путь достижения');showAchievementPaths(node,ach);};
      drop.appendChild(item);});drop.style.display='block';};
  input.oninput=renderMatches;input.onfocus=renderMatches;input.onblur=()=>setTimeout(()=>drop.style.display='none',150);
  showBtn.onclick=()=>showAchievementPaths(node,ach);
  clearBtn.onclick=()=>{ach.pathEvents=[];syncLegacyAchievementPath(ach);renderTags();commitHistory('Очистить путь достижения');showAchievementPaths(node,ach);};
  searchWrap.appendChild(input);searchWrap.appendChild(drop);controls.appendChild(showBtn);controls.appendChild(clearBtn);
  host.appendChild(tags);host.appendChild(searchWrap);host.appendChild(controls);card.appendChild(host);renderTags();
}

function renderAchEditor(node){
  const list=$('node-ach-list');list.innerHTML='';
  if(!node.achievements)node.achievements=[];
  const _achHeavy=()=>scheduleModelCommit('Редактирование достижения');
  node.achievements=node.achievements.map(normalizeAchievement);
  node.achievements.forEach((ach,i)=>{
    const card=document.createElement('div');card.className='ed-card ed-ach-card';
    const delBtn=document.createElement('button');delBtn.className='ed-card-del icon-only';delBtn.appendChild(createIcon('delete'));setIconTooltip(delBtn,t('deleteWord'));
    delBtn.onclick=()=>{
      // Удаление меняет не только форму редактора, но и высоту/содержимое SVG-блока.
      // Сначала фиксируем точное состояние «до», затем одной модельной рассылкой
      // синхронно перестраиваем схему. Раньше карточка исчезала из JSON, но
      // оставалась нарисованной до повторного импорта проекта.
      flushPendingSaves();const before=cloneState();
      node.achievements.splice(i,1);renderAchEditor(node);
      S._suppressNavReset=true;
      try{emitModelChange();}finally{S._suppressNavReset=false;}
      commitHistory('Удалить достижение',{before});};card.appendChild(delBtn);
    const addField=(labelKey,control,cls='ed-lbl')=>{const l=document.createElement('label');l.className=cls;l.textContent=t(labelKey);card.appendChild(l);card.appendChild(control);};
    const t1=document.createElement('input');t1.type='text';t1.className='ed-inp';t1.value=ach.text||'';t1.oninput=()=>{ach.text=t1.value;_achHeavy();};addField('achText',t1);
    const t2=document.createElement('input');t2.type='text';t2.className='ed-inp';t2.value=ach.imgUrl||'';t2.oninput=()=>{ach.imgUrl=t2.value;_achHeavy();};addField('achImgUrl',t2);
    const t3=document.createElement('textarea');t3.rows=2;t3.className='ed-inp ed-txt';t3.value=ach.steamDesc||'';t3.oninput=()=>{ach.steamDesc=t3.value;_achHeavy();};addField('achSteamDesc',t3,'ed-lbl ed-lbl-blue');
    const t4=document.createElement('textarea');t4.rows=2;t4.className='ed-inp ed-txt';t4.value=ach.howToGet||'';t4.oninput=()=>{ach.howToGet=t4.value;_achHeavy();};addField('achHowTo',t4,'ed-lbl ed-lbl-blue');
    buildAchievementPathEditor(node,ach,card);
    const reqLabel=document.createElement('label');reqLabel.className='ed-lbl ed-lbl-amber';reqLabel.textContent=t('achRequirements');card.appendChild(reqLabel);
    const reqList=document.createElement('div');reqList.id=`ach-req-list-${node.id}-${i}`;reqList.className='ed-ach-req-list';card.appendChild(reqList);
    const addReq=document.createElement('button');addReq.type='button';addReq.className='ed-add-req';setIconText(addReq,'requirement',t('achAddRequirement'));
    addReq.onclick=()=>S.fx.addRequirementToEntity?.(ach,reqList.id,node.chapter,'Добавить требование достижения',node);card.appendChild(addReq);
    list.appendChild(card);S.fx.renderReqEditor?.(ach,reqList.id,node.chapter,node);
  });
}

registerNodeField({
  key:'achievements',buildEditor:renderAchEditor,
  measure(node,y){
    node.achLines=[];node.achItems=[];if(S.achsHidden)return y;
    const visibleAchs=(node.achievements||[]).filter(a=>a&&a.text);
    if(visibleAchs.length){
      y+=12;visibleAchs.forEach(raw=>{
        const ach=normalizeAchievement(raw),maxW=ach.imgUrl?24:36,lines=getWrappedLines(ach.text,maxW);
        const reqText=S.allReqsVisible&&ach.requirements?.length?formatRequirements(ach.requirements):'';
        const reqLines=reqText?getWrappedLines('Требования: '+reqText,42):[];
        node.achItems.push({lines,reqLines,imgUrl:ach.imgUrl||'',text:ach.text});node.achLines.push(...lines);});
      y+=node.achItems.reduce((sum,item)=>{
        const reqH=item.reqLines.length?item.reqLines.length*14+8:0;
        const textH=item.lines.length*16+10,imgH=item.imgUrl?38:0;
        return sum+reqH+Math.max(textH,imgH)+ACHIEVEMENT_CARD_GAP;},0)+12;}
    return y;},
  renderCanvas(g,node,textY,ctx){
    const {svgEl,achBg,achStroke,txtAch}=ctx;if(S.achsHidden)return textY;
    const visibleAchs=(node.achievements||[]).filter(a=>a&&a.text);if(!visibleAchs.length)return textY;textY+=8;
    if(!node.achItems||node.achItems.length!==visibleAchs.length)node.achItems=visibleAchs.map(raw=>{
      const ach=normalizeAchievement(raw),reqText=S.allReqsVisible&&ach.requirements?.length?formatRequirements(ach.requirements):'';
      return {lines:getWrappedLines(ach.text,ach.imgUrl?24:36),reqLines:reqText?getWrappedLines('Требования: '+reqText,42):[],imgUrl:ach.imgUrl||'',text:ach.text};});
    node.achItems.forEach(item=>{
      if(item.reqLines.length){
        const reqH=item.reqLines.length*14+8,reqY=textY-4;
        const reqBg=svgEl('rect',{x:'8',y:String(reqY),width:node.width-16,height:String(reqH),rx:'5',fill:'rgba(245,158,11,0.12)',stroke:'#f59e0b','stroke-width':'1'});reqBg.classList.add('node-achievement-requirements');g.appendChild(reqBg);
        item.reqLines.forEach((line,index)=>{const tx=svgEl('text',{x:'15',y:String(reqY+15+index*14),'font-size':'10.5',fill:S.isDarkMode?'#fde68a':'#92400e'});tx.textContent=line;g.appendChild(tx);});
        textY=reqY+reqH+6;}
      const textH=item.lines.length*16+10,imgH=item.imgUrl?38:0,itemH=Math.max(textH,imgH),bgY=textY-6,bgH=itemH+12;
      const bg=svgEl('rect',{x:'4',y:String(bgY),width:node.width-8,rx:'6',fill:achBg,stroke:achStroke,'stroke-width':'1.5',height:String(bgH)});bg.classList.add('node-achievement-card');g.appendChild(bg);
      const achIcon=createIcon('achievement','ui-icon node-achievement-icon');achIcon.setAttribute('x','6');achIcon.setAttribute('y',String(bgY+bgH/2-8));achIcon.setAttribute('width','16');achIcon.setAttribute('height','16');g.appendChild(achIcon);
      let achX=28;if(item.imgUrl){const im=svgEl('image',{href:item.imgUrl,x:String(achX),y:String(bgY+(bgH-32)/2),width:'32',height:'32',preserveAspectRatio:'xMidYMid meet'});g.appendChild(im);achX+=38;}
      const startTxtY=bgY+(bgH-textH)/2+14;item.lines.forEach((lt,li)=>{const a=svgEl('text',{x:String(achX),y:String(startTxtY+li*16),'font-size':'12','font-weight':'bold',fill:txtAch});a.textContent=lt;g.appendChild(a);});
      textY=bgY+bgH+ACHIEVEMENT_CARD_GAP;});return textY;}
});

$('add-node-ach').onclick=()=>{
  if(!S.currentEditingNode)return;if(!S.currentEditingNode.achievements)S.currentEditingNode.achievements=[];
  S.currentEditingNode.achievements.push(normalizeAchievement({text:'',imgUrl:'',steamDesc:'',howToGet:'',pathEvents:[],requirements:[]}));
  renderAchEditor(S.currentEditingNode);S._suppressNavReset=true;emitModelChange();S._suppressNavReset=false;commitHistory('Добавить достижение');};
