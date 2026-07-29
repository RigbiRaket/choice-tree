// src/ui/nodefields.js — подключаемые «поля узла» (этап 5.4).
// Поле описывается schema-объектом:
//   key          — ключ данных в узле;
//   buildEditor  — построить редактор поля в панели блока (host из template.html);
//   measure      — учесть поле в высоте узла (autoLayout): (node, y) -> новый y;
//   renderCanvas — отрисовать поле на канвасе (renderNodes): (g, node, textY, ctx) -> новый textY.
// Новый тип данных узла = registerNodeField(...) — без правки layout/svg/editors.
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {getNode,getInConns} from '../model/livegraph.js';
import {emitModelChange} from '../model/events.js';
import {$,getWrappedLines} from './dom.js';
import {commitHistory,scheduleModelCommit} from './history.js';

/** @type {Array<{key:string,buildEditor?:Function,measure?:Function,renderCanvas?:Function}>} */
export const NODE_FIELDS=[];
export const registerNodeField=f=>{NODE_FIELDS.push(f);};

/** Хук панели блока: перpostроить редакторы всех полей для узла */
export const buildFieldEditors=node=>{NODE_FIELDS.forEach(f=>f.buildEditor&&f.buildEditor(node));};
/** Хук autoLayout: высота всех полей */
export const measureFields=(node,y)=>NODE_FIELDS.reduce((acc,f)=>f.measure?f.measure(node,acc):acc,y);
/** Хук renderNodes: отрисовка всех полей */
export const renderFieldsOnCanvas=(g,node,textY,ctx)=>NODE_FIELDS.reduce((acc,f)=>f.renderCanvas?f.renderCanvas(g,node,acc,ctx):acc,textY);

/* ===== Поле «Достижения» — перенос 1:1 из editors.js/layout.js/svg.js ===== */
function renderAchEditor(node){
  const list=$('node-ach-list');list.innerHTML='';
  if(!node.achievements)node.achievements=[];
  // Debounce: тяжёлые операции после паузы ввода, не на каждый символ (единый — src/ui/history.js)
  const _achHeavy=()=>scheduleModelCommit('Редактирование достижения');
  const _achLight=_achHeavy;
  node.achievements.forEach((ach,i)=>{
    const card=document.createElement('div');
    card.className='ed-card';
    const delBtn=document.createElement('button');
    delBtn.innerHTML='✕';delBtn.className='ed-card-del';
    delBtn.onclick=()=>{node.achievements.splice(i,1);renderAchEditor(node);commitHistory('Удалить достижение');};
    card.appendChild(delBtn);
    const f1=document.createElement('label');f1.className='ed-lbl';
    f1.textContent=t('achText');
    const t1=document.createElement('input');t1.type='text';
    t1.className='ed-inp';
    t1.value=ach.text||'';
    t1.oninput=()=>{if(node.achievements[i]){node.achievements[i].text=t1.value;_achHeavy();}};
    card.appendChild(f1);card.appendChild(t1);
    const f2=document.createElement('label');f2.className='ed-lbl';
    f2.textContent=t('achImgUrl');
    const t2=document.createElement('input');t2.type='text';
    t2.className='ed-inp';
    t2.value=ach.imgUrl||'';
    t2.oninput=()=>{if(node.achievements[i]){node.achievements[i].imgUrl=t2.value;_achLight();}};
    card.appendChild(f2);card.appendChild(t2);
    const f3=document.createElement('label');f3.className='ed-lbl ed-lbl-blue';
    f3.textContent=t('achSteamDesc');
    const t3=document.createElement('textarea');t3.rows=2;
    t3.className='ed-inp ed-txt';
    t3.value=ach.steamDesc||'';
    t3.oninput=()=>{if(node.achievements[i]){node.achievements[i].steamDesc=t3.value;_achLight();}};
    card.appendChild(f3);card.appendChild(t3);
    const f4=document.createElement('label');f4.className='ed-lbl ed-lbl-blue';
    f4.textContent=t('achHowTo');
    const t4=document.createElement('textarea');t4.rows=2;
    t4.className='ed-inp ed-txt';
    t4.value=ach.howToGet||'';
    t4.oninput=()=>{if(node.achievements[i]){node.achievements[i].howToGet=t4.value;_achLight();}};
    card.appendChild(f4);card.appendChild(t4);
    const f5=document.createElement('label');f5.className='ed-lbl ed-lbl-amber';
    f5.textContent=t('achPath');
    card.appendChild(f5);
    const pathRow=document.createElement('div');
    pathRow.className='ed-path-row';
    const pathTypeSel=document.createElement('select');
    pathTypeSel.className='ed-sel';
    pathTypeSel.innerHTML='<option value="">'+t('pathTypeNone')+'</option><option value="node">'+t('pathTypeNode')+'</option><option value="conn">'+t('pathTypeConn')+'</option>';
    pathTypeSel.value=ach.pathType||'';
    const pathIdWrap=document.createElement('div');
    pathIdWrap.className='ed-id-wrap';
    pathIdWrap.style.display=ach.pathType==='node'||ach.pathType==='conn'?'':'none';
    const nodeIdInp=document.createElement('input');nodeIdInp.type='text';
    nodeIdInp.placeholder=t('nodeIdPlaceholder');
    nodeIdInp.className='ed-id-inp';
    nodeIdInp.value=ach.pathType==='node'?ach.pathId||'':'';
    const connSel=document.createElement('select');
    connSel.className='ed-sel ed-sel-conn';
    const incomingConns=getInConns(node.id);
    connSel.innerHTML='<option value="">'+t('connSelectPlaceholder')+'</option>'+incomingConns.map(c=>{
      const fromNode=getNode(c.from);
      return `<option value="${c.id}">${c.label1||'?'}(ID:${fromNode?.id||'?'})</option>`;}).join('');
    if(ach.pathType==='conn')connSel.value=ach.pathId||'';
    const updatePathDisplay=()=>{
      nodeIdInp.style.display=pathTypeSel.value==='node'?'':'none';
      connSel.style.display=pathTypeSel.value==='conn'?'':'none';
      pathIdWrap.style.display=pathTypeSel.value==='node'||pathTypeSel.value==='conn'?'':'none';};
    updatePathDisplay();
    pathTypeSel.onchange=()=>{
      if(node.achievements[i]){
        const id=pathTypeSel.value==='conn'?connSel.value:(pathTypeSel.value==='node'?nodeIdInp.value:'');
        node.achievements[i].pathType=pathTypeSel.value;node.achievements[i].pathId=id||'';}
      updatePathDisplay();
      commitHistory('Выбор пути достижения');};
    nodeIdInp.oninput=()=>{if(node.achievements[i]){node.achievements[i].pathId=nodeIdInp.value;commitHistory('Выбор пути достижения',{coalesce:true});}};
    connSel.onchange=()=>{if(node.achievements[i]){node.achievements[i].pathId=connSel.value;commitHistory('Выбор пути достижения');}};
    pathIdWrap.appendChild(nodeIdInp);pathIdWrap.appendChild(connSel);
    pathRow.appendChild(pathTypeSel);pathRow.appendChild(pathIdWrap);
    card.appendChild(pathRow);
    list.appendChild(card);});}

registerNodeField({
  key:'achievements',
  buildEditor:renderAchEditor,
  // autoLayout: высота блока с учётом карточек достижений (перенос из calcNodeDimensions)
  measure(node,y){
    node.achLines=[];
    node.achItems=[];
    if(S.achsHidden)return y; // П6 v3 п.7: достижения скрыты — высоту не занимают
    const visibleAchs=(node.achievements||[]).filter(a=>a&&a.text);
    if(visibleAchs.length){
      y+=12;
      visibleAchs.forEach(ach=>{
        const maxW=ach.imgUrl?24:36;
        const lines=getWrappedLines(ach.text,maxW);
        node.achItems.push({lines,imgUrl:ach.imgUrl||'',text:ach.text});
        node.achLines.push(...lines);});
      y+=node.achItems.reduce((maxH,item)=>{
        const textH=item.lines.length*16+10;
        const imgH=item.imgUrl?38:0;
        return maxH+Math.max(textH,imgH)+6;},0)+12;}
    return y;},
  // renderNodes: плашки достижений (перенос из svg.js; ctx: svgEl + цвета палитры)
  renderCanvas(g,node,textY,ctx){
    const {svgEl,achBg,achStroke,txtAch}=ctx;
    if(S.achsHidden)return textY; // П6 v3 п.7
    const visibleAchs=(node.achievements||[]).filter(a=>a&&a.text);
    if(!visibleAchs.length)return textY;
    textY+=8;
    if(!node.achItems||!node.achItems.length){
      node.achItems=visibleAchs.map(ach=>{
        const maxW=ach.imgUrl?24:36;
        return {lines:getWrappedLines(ach.text,maxW),imgUrl:ach.imgUrl||'',text:ach.text};});}
    (node.achItems||[]).forEach((item,ai)=>{
      const textH=item.lines.length*16+10;
      const imgH=item.imgUrl?38:0;
      const itemH=Math.max(textH,imgH);
      const bgY=textY-6;
      const bgH=itemH+12;
      const bg=svgEl('rect',{x:'4',y:String(bgY),width:node.width-8,rx:'6',
        fill:achBg,stroke:achStroke,'stroke-width':'1.5',height:String(bgH)});
      g.appendChild(bg);
      const trY=bgY+bgH/2+5;
      const tr=svgEl('text',{x:'14',y:String(trY),'font-size':'14','dominant-baseline':'middle','text-anchor':'middle'});
      tr.textContent='🏆';g.appendChild(tr);
      let achX=28;
      if(item.imgUrl){
        const imgY=bgY+(bgH-32)/2;
        const im=svgEl('image',{href:item.imgUrl,x:String(achX),y:String(imgY),
          width:'32',height:'32',preserveAspectRatio:'xMidYMid meet'});
        g.appendChild(im);achX+=38;}
      const startTxtY=bgY+(bgH-textH)/2+14;
      item.lines.forEach((lt,li)=>{
        const a=svgEl('text',{x:String(achX),y:String(startTxtY+li*16),
          'font-size':'12','font-weight':'bold',fill:txtAch});
        a.textContent=lt;g.appendChild(a);});
      textY=bgY+bgH+6;});
    return textY;}});

$('add-node-ach').onclick=()=>{
  if(!S.currentEditingNode)return;
  if(!S.currentEditingNode.achievements)S.currentEditingNode.achievements=[];
  S.currentEditingNode.achievements.push({text:'',imgUrl:'',steamDesc:'',howToGet:'',pathType:null,pathId:null});
  renderAchEditor(S.currentEditingNode);
  S._suppressNavReset=true;emitModelChange();S._suppressNavReset=false;
  commitHistory('Добавить достижение');};
