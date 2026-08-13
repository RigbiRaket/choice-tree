// src/ui/favoritepaths.js — диалог и действия «Избранные пути» (задача 5.5).
import {S} from '../state.js';
import {showConfirm,showDialog} from '../core/ui.js';
import {emitModelChange,onModelChange} from '../model/events.js';
import {describeFavoritePath,findFavoriteRouteDuplicate,normalizeFavoritePaths,resolveFavoritePath} from '../model/favoritepaths.js';
import {getInConnsOrdered,getPathHash} from '../model/livegraph.js';
import {t} from '../i18n/ru.js';
import {$,connEditor} from './dom.js';
import {editConnection,editNode,positionConnEditor,updateConnNav} from './editors.js';
import {cloneState,commitHistory} from './history.js';
import {clearHighlight,showPathVariants} from './pathpanel.js';
import {setIconText} from './icons.js';
import {setInspectorIntent,requestPanelLayout} from './panellayout.js';

function closeDialogOf(content){
  const overlay=content.closest('.modal-overlay');
  const cancel=overlay?.querySelector('[data-dialog-cancel]');
  if(cancel)cancel.click();}

async function promptFavoriteName(initial=''){
  const input=document.createElement('input');
  input.type='text';input.className='favorite-name-input';input.value=initial;
  setTimeout(()=>{input.focus();input.select();},0);
  const result=await showDialog({title:t('favoriteNamePrompt'),content:input,buttons:[
    {text:t('cancel'),value:null,cancel:true},
    {text:t('favoriteSave'),value:true,kind:'primary',onClick:()=>input.value.trim()?true:false},
  ]});
  return result?input.value.trim():null;}

function commitFavoriteMutation(label,mutate){
  const before=cloneState();
  mutate();
  S.favoritePaths=normalizeFavoritePaths(S.favoritePaths);
  const changed=commitHistory(label,{before,presentationOnly:true});
  if(changed){S._connectionPresentationOnly=true;emitModelChange();}
  return changed;}

function nextFavoriteId(){
  const used=new Set((S.favoritePaths||[]).map(item=>String(item.id)));
  const base='favorite-'+Date.now().toString(36);
  let id=base,index=2;
  while(used.has(id))id=base+'-'+index++;
  return id;}

export async function saveActiveFavoritePath(path,targetNodeId){
  if(!path||!Array.isArray(path.steps)||S.activePathHash==='ALL'){
    await showDialog({title:t('favoritesTitle'),message:t('favoriteNeedSpecific'),buttons:[{text:t('close'),value:false,cancel:true}]});
    return false;}
  const connectionIds=path.steps.map(step=>String(step.connId));
  const name=await promptFavoriteName('');
  if(!name)return false;
  const duplicate=findFavoriteRouteDuplicate(S.favoritePaths,targetNodeId,connectionIds);
  if(duplicate){
    const action=await showDialog({title:t('favoriteDuplicateTitle'),message:t('favoriteDuplicateMsg',{name:duplicate.name}),buttons:[
      {text:t('cancel'),value:null,cancel:true},
      {text:t('favoriteRenameExisting'),value:'rename'},
      {text:t('favoriteReplaceExisting'),value:'replace',kind:'primary'},
    ]});
    if(action==='rename'){
      const renamed=await promptFavoriteName(duplicate.name);
      if(!renamed)return false;
      return commitFavoriteMutation(t('favoriteHistoryRename'),()=>{duplicate.name=renamed;});}
    if(action==='replace')
      return commitFavoriteMutation(t('favoriteHistoryReplace'),()=>{
        duplicate.name=name;duplicate.targetNodeId=targetNodeId;duplicate.connectionIds=connectionIds;});
    return false;}
  const record={id:nextFavoriteId(),name,targetNodeId,connectionIds};
  return commitFavoriteMutation(t('favoriteHistoryCreate'),()=>S.favoritePaths.push(record));}

async function openFavoriteRecord(record,content){
  const resolved=resolveFavoritePath(record,S.nodes,S.connections,S.initialStats,S.chapterSettings);
  if(!resolved.valid||!resolved.path||!resolved.targetNode)return false;
  closeDialogOf(content);
  clearHighlight();
  const target=resolved.targetNode;
  const incoming=resolved.connections.at(-1)||null;
  S.selectedNodeId=target.id;
  S._lastForceConnId=incoming?.id??null;
  S.activePathHash=getPathHash(resolved.path);
  S.activePathTone='default';S.activePathSnapshot=resolved.path;

  // Открытие избранного маршрута ведёт к тому же рабочему состоянию, что и
  // обычный выбор блока: редактор целевого блока остаётся открыт, а редактор
  // связи показывает именно последнюю входящую связь сохранённого маршрута.
  editNode(target);
  if(incoming){
    const ordered=getInConnsOrdered(target.id);
    const index=ordered.findIndex(conn=>String(conn.id)===String(incoming.id));
    S._currentConnIdx=index>=0?index:0;
    S._suppressNavReset=true;
    editConnection(incoming);
    S._suppressNavReset=false;
    updateConnNav();
  }else{
    S.currentEditingConn=null;setInspectorIntent('conn-editor',false,{request:false});
    connEditor.style.display='none';requestPanelLayout('favorite-no-connection');
    updateConnNav();}
  positionConnEditor();
  await showPathVariants(target.id,null,{preferredPath:resolved.path});
  requestAnimationFrame(positionConnEditor);
  return true;}

export function openFavoritePathsDialog(){
  const content=document.createElement('div');content.className='favorite-paths-dialog';
  const search=document.createElement('input');
  search.type='search';search.className='favorite-search';search.placeholder=t('favoriteSearch');
  const list=document.createElement('div');list.className='favorite-list';
  content.appendChild(search);content.appendChild(list);
  const render=()=>{
    const query=search.value.trim().toLocaleLowerCase('ru-RU');
    list.innerHTML='';
    const records=(S.favoritePaths||[]).filter(rec=>!query||String(rec.name||'').toLocaleLowerCase('ru-RU').includes(query));
    if(!records.length){const empty=document.createElement('div');empty.className='favorite-empty';empty.textContent=S.favoritePaths.length?t('favoriteNoMatches'):t('favoriteEmpty');list.appendChild(empty);return;}
    records.forEach(record=>{
      const resolved=resolveFavoritePath(record,S.nodes,S.connections,S.initialStats,S.chapterSettings);
      const desc=describeFavoritePath(record,S.nodes,S.connections);
      const row=document.createElement('div');row.className='favorite-row'+(resolved.valid?'':' broken');row.dataset.favoriteId=record.id;
      const main=document.createElement('div');main.className='favorite-main';
      const name=document.createElement('div');name.className='favorite-name';setIconText(name,resolved.valid?'favorite':'warning',record.name);
      const target=document.createElement('div');target.className='favorite-target';target.textContent=t('favoriteTarget',{title:desc.targetTitle});
      const route=document.createElement('div');route.className='favorite-route';route.textContent=desc.routeLabel;route.dataset.tooltip=desc.routeLabel;
      main.appendChild(name);main.appendChild(target);main.appendChild(route);
      if(!resolved.valid){const reason=document.createElement('div');reason.className='favorite-broken-reason';reason.textContent=t('favoriteBroken',{reason:resolved.reason});main.appendChild(reason);}
      const actions=document.createElement('div');actions.className='favorite-actions';
      const open=document.createElement('button');open.type='button';open.className='favorite-open';open.textContent=t('favoriteOpen');open.disabled=!resolved.valid;
      open.dataset.tooltip=resolved.valid?t('favoriteOpen'):resolved.reason;open.onclick=()=>openFavoriteRecord(record,content);
      const rename=document.createElement('button');rename.type='button';rename.className='favorite-rename';rename.textContent=t('favoriteRename');
      rename.onclick=async()=>{const next=await promptFavoriteName(record.name);if(!next)return;commitFavoriteMutation(t('favoriteHistoryRename'),()=>{record.name=next;});render();};
      const del=document.createElement('button');del.type='button';del.className='favorite-delete';del.textContent=t('favoriteDelete');
      del.onclick=async()=>{if(!await showConfirm(t('favoriteDeleteConfirm',{name:record.name}),{okText:t('deleteWord'),danger:true}))return;
        commitFavoriteMutation(t('favoriteHistoryDelete'),()=>{S.favoritePaths=S.favoritePaths.filter(item=>item.id!==record.id);});render();};
      actions.appendChild(open);actions.appendChild(rename);actions.appendChild(del);
      row.appendChild(main);row.appendChild(actions);list.appendChild(row);});};
  search.oninput=render;render();
  const unsubscribe=onModelChange(()=>{
    if(content.isConnected)render();
    else unsubscribe();});
  const dialog=showDialog({title:t('favoritesTitle'),content,buttons:[{text:t('close'),value:false,cancel:true}]});
  const box=content.closest('.modal-dialog');
  if(box instanceof HTMLElement)box.style.width='680px';
  void dialog.finally(unsubscribe);}

$('favorite-paths-btn').onclick=()=>openFavoritePathsDialog();
S.fx.saveActiveFavoritePath=saveActiveFavoritePath;
S.fx.openFavoritePathsDialog=openFavoritePathsDialog;
