// src/ui/nodeops.js — операции над блоками: создать/связать/удалить/копировать (этап 1.3)
import {S} from '../state.js';
import {showConfirm,showDialog} from '../core/ui.js';
import {t} from '../i18n/ru.js';
import {Node,Connection} from '../model/entities.js';
import {getNode,getInConns,getOutConns,getInConnsOrdered,getOutConnsOrdered} from '../model/livegraph.js';
import {generateId} from '../render/layout.js';
import {emitModelChange} from '../model/events.js';
import {nodeEditor,connEditor,updateTransform} from './dom.js';
import {commitHistory,flushPendingSaves} from './history.js';
import {clearHighlight} from './pathpanel.js';
import {editNode,editConnection,positionConnEditor,updateConnNav} from './editors.js';
import {setInspectorIntent,requestPanelLayout} from './panellayout.js';

export function createChildNode(parent){
  const nd=new Node(generateId(),parent.x+500,parent.y,'0',parent.chapter);
  S.nodes.push(nd);
  const conn=new Connection(parent.id,nd.id);
  S.connections.push(conn);
  S.selectedNodeId=nd.id;S.activePathHash=null;
  emitModelChange();editNode(nd);editConnection(conn);positionConnEditor();
  commitHistory('Создать блок');}

// Задача 11.3: новый чистый вариант к уже существующей связи.
// Alt+3 без стрелки работает только для явно выбранной связи. Если выбран
// блок, направление задаётся Alt+3+←/→: первая видимая входящая/исходящая связь.
function parallelBaseFromContext(direction=null){
  if(direction==='left'){
    if(S.selectedNodeId===null)return null;
    const incoming=getInConnsOrdered(S.selectedNodeId);
    if(!incoming.length){alert(t('parallelConnectionNoIncoming'));return null;}
    return incoming[0];
  }
  if(direction==='right'){
    if(S.selectedNodeId===null)return null;
    const outgoing=getOutConnsOrdered(S.selectedNodeId);
    if(!outgoing.length){alert(t('parallelConnectionNoOutgoing'));return null;}
    return outgoing[0];
  }
  if(S._lastForceConnId===null||S._lastForceConnId===undefined)return null;
  const selected=S.connections.find(c=>String(c.id)===String(S._lastForceConnId));
  if(!selected||S.selectedNodeId===null||String(selected.to)!==String(S.selectedNodeId))return null;
  return selected;
}
function pairScreenAnchor(conn){
  const from=getNode(conn.from),to=getNode(conn.to);
  if(!from||!to)return null;
  const worldX=((from.x+from.width/2)+(to.x+to.width/2))/2;
  const worldY=((from.y+from.height/2)+(to.y+to.height/2))/2;
  return {screenX:S.canvasOffsetX+worldX*S.scale,screenY:S.canvasOffsetY+worldY*S.scale};
}
function restorePairScreenAnchor(conn,anchor){
  if(!anchor)return;
  const from=getNode(conn.from),to=getNode(conn.to);
  if(!from||!to)return;
  const worldX=((from.x+from.width/2)+(to.x+to.width/2))/2;
  const worldY=((from.y+from.height/2)+(to.y+to.height/2))/2;
  S.canvasOffsetX=anchor.screenX-worldX*S.scale;
  S.canvasOffsetY=anchor.screenY-worldY*S.scale;
  updateTransform();
}
export function createParallelConnectionFromContext(direction=null){
  flushPendingSaves();
  const base=parallelBaseFromContext(direction);
  if(!base)return null;
  const from=base.from,to=base.to;
  const anchor=pairScreenAnchor(base);
  const beforeTarget=getInConnsOrdered(to);
  const lastPair=beforeTarget.reduce((last,c,i)=>c.from===from&&c.to===to?i:last,-1);
  const insertAt=lastPair>=0?lastPair+1:beforeTarget.length;
  // Фиксируем текущий видимый порядок целевого блока и освобождаем место для
  // нового варианта. Это делает order однозначным даже после случайных мутаций массива.
  beforeTarget.forEach((c,i)=>{c.order=i>=insertAt?i+1:i;});
  const conn=new Connection(from,to);
  conn.description='';conn.requirements=[];conn.consequences=[];conn.isCustomLink=false;conn.showStats=false;conn.order=insertAt;
  S.connections.push(conn);
  S.selectedNodeId=to;S.activePathHash=null;S._lastForceConnId=conn.id;
  emitModelChange();
  // autoLayout вправе переставить дерево из-за увеличившейся стопки вариантов,
  // но та же пара связей остаётся под тем же экранным местом — без «прыжка» холста.
  restorePairScreenAnchor(conn,anchor);
  const target=getNode(to);if(target)editNode(target);
  const incoming=getInConnsOrdered(to);S._currentConnIdx=Math.max(0,incoming.findIndex(c=>c.id===conn.id));
  S._suppressNavReset=true;editConnection(conn);S._suppressNavReset=false;
  updateConnNav();positionConnEditor();
  commitHistory(t('parallelConnectionHistory'));
  return conn;
}
// Вклинивание блока: Ctrl+Shift+E / Ctrl+Shift+Q.
// Все существующие связи сохраняют id, порядок и содержимое; меняется только
// их ближайший конец. Это важно и для параллельных, и для custom-связей:
// достижения с pathIds продолжают ссылаться на те же id.
export function insertNodeAfter(node){
  const nd=new Node(generateId(),node.x+500,node.y,'0',node.chapter);
  S.nodes.push(nd);
  const out=getOutConns(node.id).slice();
  out.forEach(c=>{c.from=nd.id;});
  const conn=new Connection(node.id,nd.id);
  S.connections.push(conn);
  S.selectedNodeId=nd.id;S.activePathHash=null;
  emitModelChange();editNode(nd);editConnection(conn);positionConnEditor();
  commitHistory('Вклинить блок');}
// insertNodeBefore: все входящие связи → nd, затем nd → node. У корня
// входящих связей нет — операция ничего не меняет.
export function insertNodeBefore(node){
  const incoming=getInConns(node.id).slice();
  if(!incoming.length)return;
  const parent=getNode(incoming[0].from);
  const nd=new Node(generateId(),parent?(parent.x+node.x)/2:node.x-500,node.y,'0',node.chapter);
  S.nodes.push(nd);
  incoming.forEach(c=>{c.to=nd.id;});
  const conn=new Connection(nd.id,node.id);
  S.connections.push(conn);
  S.selectedNodeId=nd.id;S.activePathHash=null;
  emitModelChange();editNode(nd);editConnection(incoming[0]);positionConnEditor();
  commitHistory('Вклинить блок');}
export function connectById(node){
  const tid=prompt(t('enterBlockId'));if(!tid)return;
  const tn=S.nodes.find(n=>n.id.toString()===tid.trim());
  if(!tn)return alert(t('blockNotFound'));
  if(tn.id===node.id)return alert(t('selfLinkAlert'));
  const c=new Connection(node.id,tn.id);c.isCustomLink=true;S.connections.push(c);emitModelChange();
  commitHistory('Связать блок');}
export function deleteNodeConfirm(node){
  if(node.id===S.nodes[0].id)return alert(t('rootDeleteAlert'));
  const childMap=new Map();
  S.connections.forEach(c=>{if(c.isCustomLink)return;if(!childMap.has(c.from))childMap.set(c.from,[]);if(!childMap.get(c.from).includes(c.to))childMap.get(c.from).push(c.to);});
  const desc=new Set();
  const stack=[node.id];
  while(stack.length){
    const id=stack.pop();
    (childMap.get(id)||[]).forEach(cid=>{if(!desc.has(cid)){desc.add(cid);stack.push(cid);}});}
  if(!desc.size){
    showConfirm(t('confirmDeleteNode',{id:node.id}),{okText:t('deleteWord'),danger:true})
      .then(ok=>{if(ok)doDeleteNode(node,false);});
    return;}
  showCascadeDialog(node,desc);}
export function doDeleteNode(node,cascade){
  const removeIds=new Set([node.id]);
  if(cascade){
    const childMap=new Map();
    S.connections.forEach(c=>{if(c.isCustomLink)return;if(!childMap.has(c.from))childMap.set(c.from,[]);if(!childMap.get(c.from).includes(c.to))childMap.get(c.from).push(c.to);});
    const desc=new Set();const stack=[node.id];
    while(stack.length){const id=stack.pop();(childMap.get(id)||[]).forEach(cid=>{if(!desc.has(cid)){desc.add(cid);stack.push(cid);}});}
    desc.forEach(id=>removeIds.add(id));}
  S.nodes=S.nodes.filter(n=>!removeIds.has(n.id));
  S.connections=S.connections.filter(c=>!removeIds.has(c.from)&&!removeIds.has(c.to));
  clearHighlight();nodeEditor.style.display='none';connEditor.style.display='none';
  setInspectorIntent('node-editor',false,{request:false});setInspectorIntent('conn-editor',false,{request:false});
  S.currentEditingNode=null;S.currentEditingConn=null;S.selectedNodeId=null;requestPanelLayout('delete-node-inspectors');
  emitModelChange();
  commitHistory(cascade?'Каскадное удаление':'Удалить блок');}
export function showCascadeDialog(node,desc){
  const row=document.createElement('label');
  row.className='dlg-check-row';
  const cb=document.createElement('input');cb.type='checkbox';cb.checked=true;
  const cbText=document.createElement('span');cbText.textContent=t('cascadeCheck');
  row.appendChild(cb);row.appendChild(cbText);
  showDialog({
    title:t('cascadeTitle',{id:node.id}),
    message:t('cascadeMsg',{n:desc.size}),
    content:row,
    buttons:[
      {text:t('cancel'),value:false,cancel:true},
      {text:t('deleteWord'),value:true,kind:'danger'}]})
    .then(ok=>{if(ok)doDeleteNode(node,cb.checked);});}
export function copyNode(){
  if(S.selectedNodeId===null)return;
  const n=getNode(S.selectedNodeId);if(!n)return;
  S._clipboard={title:n.title,description:n.description,chapter:n.chapter,isImportant:n.isImportant,
    achievements:JSON.parse(JSON.stringify(n.achievements||[])),
    requirements:JSON.parse(JSON.stringify(n.requirements||[])),sp:n.sp||false};}
export function cutNode(){
  if(S.selectedNodeId===null)return;
  const n=getNode(S.selectedNodeId);if(!n)return;
  if(n.id===S.nodes[0].id)return alert(t('rootCutAlert'));
  copyNode();
  S.nodes=S.nodes.filter(x=>x.id!==n.id);
  S.connections=S.connections.filter(c=>c.from!==n.id&&c.to!==n.id);
  S.selectedNodeId=null;
  clearHighlight();nodeEditor.style.display='none';connEditor.style.display='none';
  setInspectorIntent('node-editor',false,{request:false});setInspectorIntent('conn-editor',false,{request:false});requestPanelLayout('cut-node-inspectors');
  emitModelChange();
  commitHistory('Вырезать блок');}
export function pasteNode(){
  if(S.selectedNodeId===null||!S._clipboard)return;
  const parent=getNode(S.selectedNodeId);if(!parent)return;
  const nd=new Node(generateId(),parent.x+500,parent.y,S._clipboard.title,S._clipboard.chapter);
  nd.description=S._clipboard.description;nd.isImportant=S._clipboard.isImportant;
  nd.achievements=JSON.parse(JSON.stringify(S._clipboard.achievements||[]));
  nd.requirements=JSON.parse(JSON.stringify(S._clipboard.requirements));
  nd.sp=S._clipboard.sp;
  S.nodes.push(nd);S.connections.push(new Connection(parent.id,nd.id));
  S.selectedNodeId=nd.id;emitModelChange();
  editNode(nd);editConnection(S.connections[S.connections.length-1]);positionConnEditor();
  commitHistory('Вставить блок');}
export function createSiblingBelow(node){
  const parentConn=getInConns(node.id).find(c=>!c.isCustomLink);
  const parent=parentConn?getNode(parentConn.from):node;
  const nd=new Node(generateId(),parent.x+500,node.y+node.height+120,'0',node.chapter);
  S.nodes.push(nd);S.connections.push(new Connection(parent.id,nd.id));
  S.selectedNodeId=nd.id;emitModelChange();
  editNode(nd);
  const inc=S.connections.filter(c=>c.to===nd.id);
  S._suppressNavReset=true;editConnection(inc[0]||new Connection(parent.id,nd.id));S._suppressNavReset=false;
  updateConnNav();positionConnEditor();
  commitHistory('Создать блок');}
