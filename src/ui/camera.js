// src/ui/camera.js — post-master C1/C2 camera helpers.
// Camera coordinates stay session-only. These helpers preserve user zoom while
// either centering one expanded node or keeping a stable visual anchor across
// bulk node-height/layout changes.
import {S} from '../state.js';
import {canvas,updateTransform} from './dom.js';

let cameraFrame=0;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const reducedMotion=()=>!!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

function elementVisible(el){
  if(!el||!el.isConnected)return false;
  const cs=getComputedStyle(el);
  if(cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)===0)return false;
  const r=el.getBoundingClientRect();return r.width>1&&r.height>1;
}

/**
 * Local screen rect inside #canvas that remains visually useful for graph focus.
 * Only hard ambient surfaces trim it: the wide bottom Minimap and Criteria rail.
 */
export function getCanvasFocusRect(){
  const cr=canvas.getBoundingClientRect();
  let left=0,top=0,right=cr.width,bottom=cr.height;
  const mini=document.getElementById('minimap-container');
  const dock=document.getElementById('minimap-dock');
  if(mini&&dock&&!dock.classList.contains('is-floating')&&elementVisible(mini)){
    const r=mini.getBoundingClientRect();
    if(r.top<cr.bottom&&r.bottom>cr.top)bottom=Math.min(bottom,Math.max(top,r.top-cr.top-12));
  }
  const criteria=document.getElementById('settings-editor');
  if(criteria?.classList.contains('criteria-right-rail')&&elementVisible(criteria)){
    const r=criteria.getBoundingClientRect();
    if(r.left<cr.right&&r.right>cr.left)right=Math.min(right,Math.max(left,r.left-cr.left-12));
  }
  if(right-left<120){left=0;right=cr.width;}
  if(bottom-top<100){top=0;bottom=cr.height;}
  return{left,top,right,bottom,width:right-left,height:bottom-top,centerX:(left+right)/2,centerY:(top+bottom)/2};
}

function nodeCenter(node){return{x:Number(node?.x||0)+Number(node?.width||0)/2,y:Number(node?.y||0)+Number(node?.height||0)/2};}
function nodeLocalScreen(node){const p=nodeCenter(node);return{x:S.canvasOffsetX+p.x*S.scale,y:S.canvasOffsetY+p.y*S.scale};}

export function cancelCameraMotion(){if(cameraFrame){cancelAnimationFrame(cameraFrame);cameraFrame=0;}}

/** Center one node in the current usable canvas area without changing zoom. */
export function centerNodeInView(node,{animate=true,duration=220}={}){
  if(!node)return false;
  const zone=getCanvasFocusRect(),p=nodeCenter(node),scale=Math.max(Number(S.scale)||1,1e-9);
  const target={x:zone.centerX-p.x*scale,y:zone.centerY-p.y*scale};
  cancelCameraMotion();
  if(!animate||reducedMotion()||duration<=0){S.canvasOffsetX=target.x;S.canvasOffsetY=target.y;updateTransform();return true;}
  const startX=S.canvasOffsetX,startY=S.canvasOffsetY,start=performance.now();
  const tick=now=>{
    const t=clamp((now-start)/duration,0,1),e=1-Math.pow(1-t,3);
    S.canvasOffsetX=startX+(target.x-startX)*e;S.canvasOffsetY=startY+(target.y-startY)*e;updateTransform();
    if(t<1)cameraFrame=requestAnimationFrame(tick);else cameraFrame=0;};
  cameraFrame=requestAnimationFrame(tick);return true;
}

/**
 * Capture a graph-relative visual anchor before a bulk layout mutation. Selected
 * node wins when it is on-screen; otherwise choose the node nearest the usable
 * canvas center. The stored point is local screen space, not serialized state.
 */
export function captureGraphVisualContext(){
  const zone=getCanvasFocusRect(),nodes=(S.nodes||[]).filter(Boolean);if(!nodes.length)return null;
  const selected=nodes.find(n=>String(n.id)===String(S.selectedNodeId));
  const inZone=n=>{const p=nodeLocalScreen(n);return p.x>=zone.left&&p.x<=zone.right&&p.y>=zone.top&&p.y<=zone.bottom;};
  let anchor=selected&&inZone(selected)?selected:null;
  if(!anchor){let best=Infinity;for(const n of nodes){const p=nodeLocalScreen(n),dx=p.x-zone.centerX,dy=p.y-zone.centerY,d=dx*dx+dy*dy;if(d<best){best=d;anchor=n;}}}
  if(!anchor)return null;const screen=nodeLocalScreen(anchor);
  return{nodeId:anchor.id,screenX:screen.x,screenY:screen.y,scale:S.scale};
}

/** Restore the captured anchor after autoLayout without changing user zoom. */
export function restoreGraphVisualContext(ctx){
  if(!ctx)return false;const node=(S.nodes||[]).find(n=>String(n.id)===String(ctx.nodeId));if(!node)return false;
  cancelCameraMotion();const p=nodeCenter(node),scale=Math.max(Number(S.scale)||1,1e-9);
  S.canvasOffsetX=Number(ctx.screenX)-p.x*scale;S.canvasOffsetY=Number(ctx.screenY)-p.y*scale;updateTransform();return true;
}
