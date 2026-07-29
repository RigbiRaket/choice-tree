// src/render/minimap.js — миникарта: updateMinimap, scheduleMinimap, клик-обработчик
// Координатные преобразования — core/canvas (этап 2.2), здесь — предметное наполнение.
import {S} from '../state.js';
import {computeContentBounds,createMiniMapping} from '../core/canvas.js';
import {rafThrottle} from '../core/ui.js';
import {getNode} from '../model/livegraph.js';
import {$,svgEl,updateTransform} from '../ui/dom.js';
import {getChapterColorsByIndex,_resolveNodeColor,_getNodeStrokeForReset} from '../ui/palette.js';

// Троттлинг: не чаще одного обновления за кадр (ядро, этап 2.4)
export const scheduleMinimap=rafThrottle(()=>updateMinimap());

export function updateMinimap(){
  const mmEl=$('minimap-svg'),cEl=$('minimap-content'),vpR=$('minimap-viewport-rect');
  cEl.innerHTML='';
  if(!S.nodes.length)return;
  const bounds=computeContentBounds(S.nodes,60);
  const mmW=mmEl.clientWidth||200,mmH=mmEl.clientHeight||140;
  const mp=createMiniMapping(bounds,mmW,mmH);
  const mms=mp.scale;
  const allCh=[...new Set(S.nodes.map(n=>n.chapter))];
  const chapData=new Map();
  S.nodes.forEach(n=>{
    const ch=n.chapter;
    if(!chapData.has(ch))chapData.set(ch,{minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity});
    const m=chapData.get(ch);
    if(n.x<m.minX)m.minX=n.x;if(n.x+n.width>m.maxX)m.maxX=n.x+n.width;
    if(n.y<m.minY)m.minY=n.y;if(n.y+n.height>m.maxY)m.maxY=n.y+n.height;});
  const mmFrag=document.createDocumentFragment();
  chapData.forEach((m,chName)=>{
    const clr=getChapterColorsByIndex(chName,allCh);
    const isCol=S.collapsedChapters.has(chName);
    if(isCol){
      const fr=svgEl('rect',{
        x:mp.toMiniX(m.minX),y:mp.toMiniY(m.minY),
        width:Math.max((m.maxX-m.minX)*mms,6),height:Math.max((m.maxY-m.minY)*mms,6),
        rx:'3',fill:clr.border,opacity:'0.7'      });
      mmFrag.appendChild(fr);}else {
      const fr=svgEl('rect',{
        x:mp.toMiniX(m.minX-30),y:mp.toMiniY(m.minY-30),
        width:Math.max((m.maxX-m.minX+60)*mms,4),height:Math.max((m.maxY-m.minY+60)*mms,4),
        rx:'2',fill:clr.bg,stroke:clr.border,'stroke-width':'0.8',opacity:'0.6'      });
      mmFrag.appendChild(fr);}});
  S.nodes.forEach(n=>{
    if(S.collapsedChapters.has(n.chapter))return;
    const clr=getChapterColorsByIndex(n.chapter,allCh);
    const mmFill=n.isImportant
      ?_resolveNodeColor(n,'nodeImportantBg',S.isDarkMode?'#5c4610':'#fffde7')
      :_resolveNodeColor(n,'nodeBg',S.isDarkMode?'#1e2440':'#ffffff');
    const mmStroke=_getNodeStrokeForReset(n);
    const r=svgEl('rect',{
      x:mp.toMiniX(n.x),y:mp.toMiniY(n.y),
      width:Math.max(n.width*mms,2),height:Math.max(n.height*mms,2),
      rx:'2',fill:mmFill,opacity:'0.85',
      stroke:mmStroke,'stroke-width':'0.8'    });
    mmFrag.appendChild(r);});
  for(let i=0;i<S.connections.length;i++){
    const c=S.connections[i];
    const fr=getNode(c.from),to=getNode(c.to);
    if(!fr||!to||S.collapsedChapters.has(fr.chapter)||S.collapsedChapters.has(to.chapter))continue;
    const ln=svgEl('line',{
      x1:mp.toMiniX(fr.x+fr.width),y1:mp.toMiniY(fr.y+fr.height/2),
      x2:mp.toMiniX(to.x),y2:mp.toMiniY(to.y+to.height/2),
      stroke:S.isDarkMode?'#6b74a0':'#9aa3c7','stroke-width':'0.8'    });
    mmFrag.appendChild(ln);}
  cEl.appendChild(mmFrag);
  const cv=document.getElementById('canvas');
  const wL=(-S.canvasOffsetX)/S.scale,wT=(-S.canvasOffsetY)/S.scale;
  const vpX=mp.toMiniX(wL),vpY=mp.toMiniY(wT);
  const vpW=(cv.clientWidth/S.scale)*mms,vpH=(cv.clientHeight/S.scale)*mms;
  vpR.setAttribute('x',vpX);vpR.setAttribute('y',vpY);
  vpR.setAttribute('width',Math.max(vpW,4));vpR.setAttribute('height',Math.max(vpH,4));}

export function attachMinimapClickHandler(){
  $('minimap-container').addEventListener('click',e=>{
    if(!S.nodes.length)return;
    const rect=$('minimap-container').getBoundingClientRect();
    const bounds=computeContentBounds(S.nodes,60);
    const mp=createMiniMapping(bounds,rect.width,rect.height);
    const wX=mp.toWorldX(e.clientX-rect.left),wY=mp.toWorldY(e.clientY-rect.top);
    const cv=document.getElementById('canvas');
    S.canvasOffsetX=cv.clientWidth/2-wX*S.scale;S.canvasOffsetY=cv.clientHeight/2-wY*S.scale;
    updateTransform();updateMinimap();});}
