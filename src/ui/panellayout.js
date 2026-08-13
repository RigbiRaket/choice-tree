// src/ui/panellayout.js — Design Phases 5–9: centralized Constrained Workbench Layout, Inspector Pair, Effects, Utility, Path + Minimap coordination.
// The manager owns transient panel geometry. Persisted project state keeps only
// explicit user intent; collision offsets/stacking/focus geometry never serialize.
import {S} from '../state.js';
import {$} from './dom.js';
import {t} from '../i18n/ru.js';
import {createIcon} from './icons.js';

export const PANEL_LAYOUT_EVENT='mindtree:layout-stable';
const EDGE=12;
const GAP=12;
const TOOLBAR_FALLBACK=58;
const MIN_CANVAS=360;
const EFFECTS_WIDE_MIN=820;
const EFFECTS_PREFERRED=920;
const EFFECTS_MAX=1080;
const EFFECTS_EDGE_TAB_W=220;
const EFFECTS_TAB_H=44;
export const PATH_PANEL_MIN_W=480;
export const PATH_PANEL_PREFERRED_W=760;
export const PATH_PANEL_MAX_W=960;
export const PATH_PANEL_MIN_H=180;
export const PATH_PANEL_MAX_H=280;
export const PATH_PANEL_HEIGHT_RATIO=.32;
function preferredPathHeight(v){return Math.min(PATH_PANEL_MAX_H,Math.max(PATH_PANEL_MIN_H,Math.floor(v.usableHeight*PATH_PANEL_HEIGHT_RATIO)));}
const MODE_ORDER=['spacious','standard','compact','focus'];
export const PANEL_LAYOUT_ZONES=['canvas','primary-inspector','utility-dock','context-rail','ambient-dock','focus-workspace','overlay'];
export const PANEL_LAYOUT_PRIORITIES={modal:100,effects:90,primary:80,utility:70,context:60,inactiveUtility:50,ambient:30,overlay:20};

const DEFINITIONS=[
  {id:'node-editor',role:'primary-inspector',priority:80,min:360,preferred:400,max:440,height:520,zone:'primary-inspector',fallback:'focus-workspace',canDock:true,canFloat:true,canFocus:true},
  {id:'conn-editor',role:'primary-inspector',priority:79,min:340,preferred:380,max:420,height:420,zone:'primary-inspector',fallback:'primary-inspector',canDock:true,canFloat:true,canFocus:true},
  {id:'settings-editor',role:'utility',priority:70,min:480,preferred:560,max:720,height:520,zone:'utility-dock',fallback:'utility-dock',canDock:true,canFloat:false,canFocus:true},
  {id:'diagnostics-panel',role:'utility',priority:69,min:420,preferred:500,max:620,height:500,zone:'utility-dock',fallback:'utility-dock',canDock:true,canFloat:false,canFocus:true},
  {id:'palette-panel',role:'utility',priority:52,min:360,preferred:460,max:560,height:500,zone:'utility-dock',fallback:'utility-dock',canDock:true,canFloat:false,canFocus:true},
  {id:'other-panel',role:'utility',priority:51,min:340,preferred:420,max:520,height:520,zone:'utility-dock',fallback:'utility-dock',canDock:true,canFloat:false,canFocus:true},
  {id:'path-variants-panel',role:'context',priority:60,min:PATH_PANEL_MIN_W,preferred:PATH_PANEL_PREFERRED_W,max:PATH_PANEL_MAX_W,height:250,zone:'context-rail',fallback:'context-rail',canDock:true,canFloat:false,canFocus:true},
  {id:'history-panel',role:'context',priority:45,min:280,preferred:300,max:380,height:360,zone:'context-rail',fallback:'context-rail',canDock:true,canFloat:false,canFocus:true},
];
const BY_ID=new Map(DEFINITIONS.map(x=>[x.id,x]));
export const AMBIENT_SURFACES=Object.freeze({minimap:{role:'ambient',priority:30,zone:'ambient-dock',canDock:true,canFloat:true,canFocus:false},zoom:{role:'ambient',priority:30,zone:'ambient-dock',canDock:true,canFloat:false,canFocus:false}});

let initialized=false;
let frame=0;
let sequence=0;
let lastSignature='';
let lastInputSignature='';
let pendingInputSignature='';
let lastSnapshot=null;
let stablePromise=Promise.resolve(null);
let pendingStablePromise=null;
let pendingStableResolve=null;
let requestVersion=0;
let focusActiveId=null,focusActiveExplicit=false;
let inspectorActiveId='node-editor';
let inspectorPairState={mode:'single',activeId:'node-editor',bothOpen:false};
let effectsWorkspaceState={active:false,composition:'closed',restore:null};
let utilityStackState={mode:'standalone',activeId:null,members:[],tabRect:null};
let pathLayoutState={mode:'closed',rect:null};
let minimapLayoutState={mode:'docked',collapsed:false,autoOffset:false,wide:true,anchorRect:null,visualRect:null};
const INSPECTOR_IDS=new Set(['node-editor','conn-editor']);
const UTILITY_IDS=new Set(DEFINITIONS.filter(d=>d.role==='utility').map(d=>d.id));
const UTILITY_META=Object.freeze({
  'settings-editor':{labelKey:'menuCriteria',icon:'criteria'},
  'diagnostics-panel':{labelKey:'menuDiagnostics',icon:'diagnostics'},
  'palette-panel':{labelKey:'menuPalette',icon:'palette'},
  'other-panel':{labelKey:'menuOther',icon:'settings'},
});
const UTILITY_TAB_H=38;
const UTILITY_TAB_GAP=6;
const CRITERIA_ID='settings-editor';
const CRITERIA_RAIL_MIN=300;
const CRITERIA_RAIL_IDEAL_MAX=560;
const CRITERIA_WORK_MIN=280;
const CRITERIA_AMBIENT_LANE=60;
// Post-master A1/A2: docked Minimap is a wide bottom ambient surface.
const WIDE_MINIMAP_RATIO=.24;
const WIDE_MINIMAP_MIN_H=96;
const WIDE_MINIMAP_MAX_H=290;
const WIDE_MINIMAP_BOTTOM=30;
const WIDE_MINIMAP_MIN_W=220;
const ZOOM_EDGE=12;

const finite=(v,fallback=0)=>Number.isFinite(Number(v))?Number(v):fallback;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
const overlaps=(a,b,pad=0)=>a.left<b.right-pad&&a.right>b.left+pad&&a.top<b.bottom-pad&&a.bottom>b.top+pad;
const visible=el=>!!el&&el.style.display!=='none'&&getComputedStyle(el).display!=='none';
const inspectorIntentOpen=el=>!!el&&(el.dataset.inspectorIntent?el.dataset.inspectorIntent==='open':visible(el));

export function normalizePanelLayoutSettings(raw){
  const src=raw&&typeof raw==='object'?raw:{};
  const widths=src.preferredWidths&&typeof src.preferredWidths==='object'?src.preferredWidths:{};
  const preferredWidths={};
  for(const d of DEFINITIONS){
    const v=finite(widths[d.id],NaN);
    if(Number.isFinite(v))preferredWidths[d.id]=Math.round(clamp(v,d.min,d.max));
  }
  const dockSides={};
  const rawDock=src.dockSides&&typeof src.dockSides==='object'?src.dockSides:{};
  for(const d of DEFINITIONS)if(['left','right','bottom'].includes(rawDock[d.id]))dockSides[d.id]=rawDock[d.id];
  const collapsed={};
  const rawCollapsed=src.collapsed&&typeof src.collapsed==='object'?src.collapsed:{};
  for(const d of DEFINITIONS)if(typeof rawCollapsed[d.id]==='boolean')collapsed[d.id]=rawCollapsed[d.id];
  const utilityIds=new Set(DEFINITIONS.filter(d=>d.role==='utility').map(d=>d.id));
  const selectedUtilityTab=utilityIds.has(src.selectedUtilityTab)?src.selectedUtilityTab:null;
  const floatingAnchors={};
  const rawFloat=src.floatingAnchors&&typeof src.floatingAnchors==='object'?src.floatingAnchors:{};
  for(const d of DEFINITIONS.filter(d=>d.canFloat)){
    const a=rawFloat[d.id];if(!a||typeof a!=='object')continue;
    const x=finite(a.x,NaN),y=finite(a.y,NaN);if(Number.isFinite(x)&&Number.isFinite(y))floatingAnchors[d.id]={x:Math.round(x),y:Math.round(y)};
  }
  return{density:src.density==='compact'?'compact':'regular',preferredWidths,dockSides,collapsed,selectedUtilityTab,floatingAnchors};
}
function settings(){S.panelLayoutSettings=normalizePanelLayoutSettings(S.panelLayoutSettings);return S.panelLayoutSettings;}

function utilityItems(open){return open.filter(x=>x.role==='utility');}
function resolveUtilityActive(utility,prefs=settings()){
  if(!utility.length)return null;
  const selected=utility.find(x=>x.id===prefs.selectedUtilityTab);
  return selected||[...utility].sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id))[0];
}
function planUtilityStack(open,mode,{effects=false,prefs=settings()}={}){
  const utility=utilityItems(open),members=utility.map(x=>x.id);
  const active=resolveUtilityActive(utility,prefs);
  const tabbed=!effects&&utility.length>1&&mode!=='spacious';
  if(!tabbed)return{mode:effects&&utility.length?'effects':'standalone',activeId:active?.id||null,members,open,tabRect:null};
  return{mode:'tabbed',activeId:active.id,members,open:open.filter(x=>x.role!=='utility'||x.id===active.id),tabRect:null};
}
function attachUtilityStackGeometry(placed,stack){
  stack.tabRect=null;
  if(stack.mode!=='tabbed'||!stack.activeId)return placed;
  const entry=placed.find(x=>x.item.id===stack.activeId);
  if(!entry||entry.focusCollapsed||entry.effectsEdgeTab)return placed;
  const r=entry.rect,consume=UTILITY_TAB_H+UTILITY_TAB_GAP;
  if(r.height<=consume+72)return placed;
  stack.tabRect=rect(r.left,r.top,r.width,UTILITY_TAB_H);
  entry.rect=rect(r.left,r.top+consume,r.width,r.height-consume);
  entry.utilityStackActive=true;
  return placed;
}

function criteriaRailPlan(open,v){
  const criteria=open.find(x=>x.id===CRITERIA_ID);
  if(!criteria)return{criteria:null,entry:null,open,viewport:v};
  // Owner-directed post-master contract: Criteria is a persistent right rail.
  // It may narrow below the historical 480px utility minimum on small/zoomed
  // CSS viewports so the rest of the workbench always retains a usable strip.
  const available=Math.max(1,v.usableWidth);
  const proportional=Math.round(available*.40);
  const ideal=clamp(proportional,CRITERIA_RAIL_MIN,Math.min(criteria.max,CRITERIA_RAIL_IDEAL_MAX));
  // Keep one narrow ambient lane immediately left of Criteria whenever the
  // CSS viewport can afford it. This gives Zoom a deterministic home even in
  // Focus layouts where the active inspector otherwise fills the entire work
  // viewport. On extreme widths the lane yields before the 280px work floor.
  const effectsActive=open.some(x=>x.id==='node-editor'&&x.effects);
  const ambientLane=!effectsActive&&available>=CRITERIA_WORK_MIN+CRITERIA_RAIL_MIN+GAP+CRITERIA_AMBIENT_LANE?CRITERIA_AMBIENT_LANE:0;
  const maxWithWork=Math.max(1,available-CRITERIA_WORK_MIN-GAP-ambientLane);
  const width=Math.min(available,Math.max(Math.min(CRITERIA_RAIL_MIN,available),Math.min(ideal,maxWithWork)));
  const rail=rect(v.right-width,v.top,width,v.usableHeight);
  const workRight=Math.max(v.left,rail.left-GAP-ambientLane);
  const workViewport={...v,right:workRight,usableWidth:Math.max(1,workRight-v.left)};
  return{criteria,entry:{item:criteria,rect:rail,criteriaRail:true},open:open.filter(x=>x!==criteria),viewport:workViewport};
}
function applyCriteriaRailContext(v,plan){
  const active=!!plan?.entry;
  document.body.classList.toggle('criteria-rail-open',active);
  if(!active){
    document.body.style.removeProperty('--criteria-work-center');
    document.body.style.removeProperty('--criteria-work-width');
    document.body.style.removeProperty('--criteria-rail-width');
    return;
  }
  const work=plan.viewport,rail=plan.entry.rect;
  const center=work.left+work.usableWidth/2;
  setVar(document.body,'--criteria-work-center',`${Math.round(center)}px`);
  setVar(document.body,'--criteria-work-width',`${Math.max(1,Math.round(work.usableWidth))}px`);
  setVar(document.body,'--criteria-rail-width',`${Math.max(1,Math.round(rail.width))}px`);
}
function toolbarBottom(){
  const tb=document.querySelector('.toolbar');
  if(!tb)return TOOLBAR_FALLBACK;
  const r=tb.getBoundingClientRect();
  return Math.max(TOOLBAR_FALLBACK,Math.ceil(r.bottom||0));
}
function viewport(){
  const vv=window.visualViewport;
  const width=Math.max(320,Math.floor(vv?.width||window.innerWidth||320));
  const height=Math.max(240,Math.floor(vv?.height||window.innerHeight||240));
  const dpr=Math.max(1,finite(window.devicePixelRatio,1));
  const top=toolbarBottom()+GAP;
  return{width,height,dpr,left:EDGE,top,right:width-EDGE,bottom:height-EDGE,usableWidth:width-EDGE*2,usableHeight:Math.max(96,height-top-EDGE)};
}
export function classifyPanelLayout(v=viewport(),open=[]){
  // Browser zoom is already reflected by the CSS viewport/visualViewport width.
  // Do not divide by devicePixelRatio again: 1366@150% should land near Compact,
  // while the same viewport at 200% naturally reaches Focus.
  const effectiveWidth=v.width;
  let mode=effectiveWidth>=1480&&v.usableHeight>=760?'spacious'
    :effectiveWidth>=1180&&v.usableHeight>=680?'standard'
    :effectiveWidth>900?'compact':'focus';
  const requiredPrimary=open.filter(x=>x.role==='primary-inspector')[0];
  const requiredUtility=open.find(x=>x.role==='utility');
  const requiredContext=open.find(x=>x.role==='context');
  const effects=open.find(x=>x.role==='primary-inspector'&&x.effects);
  if(mode==='spacious'&&requiredPrimary&&requiredUtility){
    const primaryMin=effects?EFFECTS_WIDE_MIN:requiredPrimary.min;
    const contextMin=requiredContext?requiredContext.min:0;
    const need=(effects?primaryMin:MIN_CANVAS+primaryMin)+requiredUtility.min+contextMin+GAP*((requiredUtility?1:0)+(requiredContext?1:0));
    if(need>v.usableWidth)mode='standard';
  }
  if(mode==='standard'&&requiredPrimary){
    const primaryMin=effects?EFFECTS_WIDE_MIN:requiredPrimary.min;
    const need=effects?primaryMin+(requiredUtility?requiredUtility.min+GAP:0):MIN_CANVAS+primaryMin+GAP;
    if(need>v.usableWidth)mode='compact';
  }
  if(mode==='compact'&&requiredPrimary&&requiredPrimary.min+EDGE*2>v.usableWidth)mode='focus';
  return mode;
}
function collect(){
  const prefs=settings();
  return DEFINITIONS.map(def=>{
    const el=$(def.id);const isInspector=INSPECTOR_IDS.has(def.id);
    if(!(isInspector?inspectorIntentOpen(el):visible(el)))return null;
    const effects=def.id==='node-editor'&&el.classList.contains('node-effects-open');
    const max=effects?EFFECTS_MAX:def.max;
    const preferred=effects?EFFECTS_PREFERRED:(prefs.preferredWidths[def.id]||def.preferred);
    return{...def,priority:effects?PANEL_LAYOUT_PRIORITIES.effects:def.priority,zone:effects?'focus-workspace':def.zone,max,el,effects,effectsWideMin:effects?EFFECTS_WIDE_MIN:null,preferred:clamp(preferred,def.min,max)};
  }).filter(Boolean).sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
}
function inspectorPairPlan(open,v,mode,{activeId=inspectorActiveId,modal=false}={}){
  const node=open.find(x=>x.id==='node-editor'),conn=open.find(x=>x.id==='conn-editor');
  if(!node&&!conn)return{mode:'single',activeId:null,bothOpen:false,open};
  if(!(node&&conn))return{mode:'single',activeId:(node||conn).id,bothOpen:false,open};
  const active=[node,conn].find(x=>x.id===activeId)||node;
  // Post-master v40: expanding Block effects is not permission to make the
  // Connection inspector disappear. In managed (non-window) mode the Effects
  // solver keeps the connection beside the workspace when room exists and
  // degrades it to a compact header tab when it does not.
  if(node.effects&&!modal)return{mode:'paired',activeId:'node-editor',bothOpen:true,open};
  if(modal){
    const pairMin=node.min+conn.min+GAP;
    const canPair=mode==='spacious'&&!node.effects&&v.usableWidth>=pairMin+GAP*2;
    if(canPair)return{mode:'paired',activeId:active.id,bothOpen:true,open};
    const pairMode=mode==='focus'?'focus':'tabbed';
    return{mode:pairMode,activeId:active.id,bothOpen:true,open:open.filter(x=>!INSPECTOR_IDS.has(x.id)||x.id===active.id)};
  }
  const contexts=open.filter(x=>x.role==='context'),utilities=open.filter(x=>x.role==='utility');
  const reserve=(contexts.length?Math.max(...contexts.map(x=>x.min))+GAP:0)+(utilities.length?Math.max(...utilities.map(x=>x.min))+GAP:0);
  const pairMin=node.min+conn.min+GAP;
  const canPair=mode==='spacious'&&!node.effects&&v.usableWidth-reserve>=pairMin;
  if(canPair)return{mode:'paired',activeId:active.id,bothOpen:true,open};
  const pairMode=mode==='focus'?'focus':'tabbed';
  return{mode:pairMode,activeId:active.id,bothOpen:true,open:open.filter(x=>!INSPECTOR_IDS.has(x.id)||x.id===active.id)};
}
function pairWidths(node,conn,available){
  let nw=clamp(node.preferred,node.min,node.max),cw=clamp(conn.preferred,conn.min,conn.max);
  let over=nw+cw+GAP-available;
  if(over>0){const cut=Math.min(over,nw-node.min);nw-=cut;over-=cut;}
  if(over>0){const cut=Math.min(over,cw-conn.min);cw-=cut;over-=cut;}
  return[nw,cw];
}
function allocateHeights(items,available,gap=GAP,minHeight=96){
  if(!items.length)return[];
  const room=Math.max(items.length*48,available-gap*(items.length-1));
  const floor=Math.min(minHeight,Math.max(48,Math.floor(room/items.length)));
  const preferred=items.map(x=>Math.min(x.height,room));
  const total=preferred.reduce((a,b)=>a+b,0);
  if(total<=room)return preferred;
  const scale=room/total;
  const scaled=preferred.map(h=>Math.max(floor,Math.floor(h*scale)));
  let used=scaled.reduce((a,b)=>a+b,0);
  while(used>room){const i=scaled.findIndex(h=>h>floor);if(i<0)break;scaled[i]--;used--;}
  return scaled;
}
function placeColumn(items,{left,top,width,height,align='left',gap=GAP,minHeight=96,fillWidth=false}){
  const hs=allocateHeights(items,height,gap,minHeight);const out=[];let y=top;
  for(let i=0;i<items.length;i++){
    const item=items[i],w=fillWidth?width:Math.min(width,Math.max(item.min,Math.min(item.preferred,item.max)));
    const x=align==='right'?left+width-w:left;
    out.push({item,rect:rect(x,y,w,hs[i])});y+=hs[i]+gap;
  }
  return out;
}
function preferredDockWidth(items,limit){
  if(!items.length)return 0;
  return Math.min(limit,Math.max(...items.map(x=>Math.min(x.max,Math.max(x.min,x.preferred)))));
}
function solveSpacious(open,v){
  const primary=open.filter(x=>x.role==='primary-inspector');
  const utility=open.filter(x=>x.role==='utility');
  const context=open.filter(x=>x.role==='context');
  const placed=[];
  let contextW=context.length?preferredDockWidth(context,PATH_PANEL_PREFERRED_W):0;
  let utilityW=utility.length?preferredDockWidth(utility,720):0;
  const effects=primary.find(x=>x.effects);
  if(effects){
    const contextMin=context.length?Math.max(...context.map(x=>x.min)):0;
    const utilityMin=utility.length?Math.max(...utility.map(x=>x.min)):0;
    let center=v.usableWidth-contextW-utilityW-(contextW?GAP:0)-(utilityW?GAP:0);
    let need=Math.max(0,760-center);
    if(need&&contextW){const cut=Math.min(need,Math.max(0,contextW-contextMin));contextW-=cut;need-=cut;}
    if(need&&utilityW){const cut=Math.min(need,Math.max(0,utilityW-utilityMin));utilityW-=cut;need-=cut;}
  }
  const leftEdge=v.left+(contextW?contextW+GAP:0);
  const rightEdge=v.right-(utilityW?utilityW+GAP:0);
  if(context.length)placed.push(...placeColumn(context,{left:v.left,top:v.top,width:contextW,height:v.usableHeight,minHeight:100}));
  if(utility.length)placed.push(...placeColumn(utility,{left:v.right-utilityW,top:v.top,width:utilityW,height:v.usableHeight,align:'right',minHeight:120}));
  if(primary.length){
    const regionW=Math.max(0,rightEdge-leftEdge);
    const node=primary.find(x=>x.id==='node-editor'),conn=primary.find(x=>x.id==='conn-editor');
    if(node&&conn&&!effects&&regionW>=node.min+conn.min+GAP){
      const [nodeW,connW]=pairWidths(node,conn,regionW);const total=nodeW+GAP+connW;const x=rightEdge-total;
      placed.push({item:node,rect:rect(x,v.top,nodeW,v.usableHeight)});
      placed.push({item:conn,rect:rect(x+nodeW+GAP,v.top,connW,v.usableHeight)});
    }else{
      const width=effects?Math.min(960,regionW):Math.min(440,regionW);
      placed.push(...placeColumn(primary,{left:rightEdge-width,top:v.top,width,height:v.usableHeight,align:'right',minHeight:130}));
    }
  }
  return placed;
}
function solveStandard(open,v){
  const primary=open.filter(x=>x.role==='primary-inspector');
  const utility=open.filter(x=>x.role==='utility');
  const path=open.filter(x=>x.id==='path-variants-panel');
  const history=open.filter(x=>x.id==='history-panel');
  const effects=primary.find(x=>x.effects);
  const placed=[];
  if(effects){
    const utilityW=utility.length?Math.min(preferredDockWidth(utility,560),Math.max(480,v.usableWidth-760-GAP)):0;
    const workRight=v.right-(utilityW?utilityW+GAP:0);
    const workW=Math.min(960,Math.max(760,workRight-v.left));
    const workLeft=workRight-workW;
    // In Standard mode the context rail becomes a bottom rail when Effects owns
    // the wide workspace. Path + History share that rail instead of competing
    // with the Effects rectangle for the same left/top coordinates.
    const hasContext=path.length||history.length;
    const contextH=hasContext?preferredPathHeight(v):0;
    const primaryHeight=v.usableHeight-(contextH?contextH+GAP:0);
    placed.push(...placeColumn(primary,{left:workLeft,top:v.top,width:workW,height:primaryHeight,align:'right',minHeight:130}));
    if(utility.length)placed.push(...placeColumn(utility,{left:v.right-utilityW,top:v.top,width:utilityW,height:v.usableHeight,align:'right',minHeight:120}));
    if(contextH){
      const y=v.bottom-contextH;
      if(path.length&&history.length){
        const historyW=Math.min(320,Math.max(280,Math.floor(workW*.36)));
        const pathW=Math.max(path[0].min,workW-historyW-GAP);
        placed.push({item:history[0],rect:rect(workLeft,y,historyW,contextH)});
        placed.push({item:path[0],rect:rect(workLeft+historyW+GAP,y,pathW,contextH)});
      }else if(path.length)placed.push({item:path[0],rect:rect(workLeft,y,workW,contextH)});
      else if(history.length)placed.push({item:history[0],rect:rect(workLeft,y,Math.min(320,workW),contextH)});
    }
    return placed;
  }
  const side=[...primary,...utility].sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
  const sideLimit=Math.min(560,Math.max(340,v.usableWidth-MIN_CANVAS-GAP));
  let sideW=side.length?preferredDockWidth(side,sideLimit):0;
  // A standalone legacy utility surface may use its declared max when room is
  // available. This preserves form usability before the later utility-panel
  // redesign while staying inside the approved min/preferred/max contract.
  if(!primary.length&&side.length===1&&side[0].role==='utility'){
    sideW=Math.min(side[0].max,Math.max(sideW,Math.min(side[0].max,v.usableWidth-MIN_CANVAS-GAP)));
  }
  const pathH=path.length?preferredPathHeight(v):0;
  if(side.length)placed.push(...placeColumn(side,{left:v.right-sideW,top:v.top,width:sideW,height:v.usableHeight,align:'right',minHeight:110}));
  const canvasRight=v.right-(sideW?sideW+GAP:0);
  if(path.length){const w=Math.max(260,canvasRight-v.left);placed.push({item:path[0],rect:rect(v.left,v.bottom-pathH,w,pathH)});}
  if(history.length){const maxBottom=path.length?v.bottom-pathH-GAP:v.bottom;placed.push(...placeColumn(history,{left:v.left,top:v.top,width:Math.min(320,Math.max(280,canvasRight-v.left)),height:Math.max(120,maxBottom-v.top),minHeight:120}));}
  return placed;
}
function solveEffectsWorkspace(open,v,mode){
  const effects=open.find(x=>x.id==='node-editor'&&x.effects);if(!effects)return null;
  const siblingPrimary=open.find(x=>x.role==='primary-inspector'&&x!==effects)||null;
  const utility=open.filter(x=>x.role==='utility');
  const context=open.filter(x=>x.role==='context');
  const path=context.find(x=>x.id==='path-variants-panel');
  const otherContext=context.filter(x=>x!==path);
  const placed=[];
  let left=v.left,right=v.right,top=v.top,bottom=v.bottom;

  // Keep the Connection inspector available while Block Effects is open.
  // On roomy layouts it remains a normal right rail. On cramped layouts its
  // header becomes a compact context tab rather than vanishing from the pair.
  if(siblingPrimary){
    const siblingW=Math.min(siblingPrimary.max,Math.max(siblingPrimary.min,Math.min(siblingPrimary.preferred,420)));
    const canSideSibling=v.usableWidth>=EFFECTS_WIDE_MIN+siblingW+GAP;
    if(canSideSibling){
      placed.push({item:siblingPrimary,rect:rect(right-siblingW,top,siblingW,bottom-top),effectsSiblingRail:true});
      right-=siblingW+GAP;
    }else{
      placed.push({item:siblingPrimary,rect:rect(left,top,right-left,EFFECTS_TAB_H),effectsContextTab:true,effectsSiblingTab:true});
      top+=EFFECTS_TAB_H+GAP;
    }
  }

  let available=Math.max(0,right-left);
  if(utility.length&&available>=EFFECTS_WIDE_MIN+EFFECTS_EDGE_TAB_W+GAP){
    const tabLeft=right-EFFECTS_EDGE_TAB_W;
    let y=top;
    for(const item of utility){placed.push({item,rect:rect(tabLeft,y,EFFECTS_EDGE_TAB_W,EFFECTS_TAB_H),effectsEdgeTab:true});y+=EFFECTS_TAB_H+4;}
    right=tabLeft-GAP;
  }else if(utility.length){
    let y=top;
    for(const item of utility){placed.push({item,rect:rect(left,y,right-left,EFFECTS_TAB_H),effectsEdgeTab:true});y+=EFFECTS_TAB_H+4;}
    top=y+GAP-4;
  }

  available=Math.max(0,right-left);
  const canSidePath=!!path&&mode==='spacious'&&available>=EFFECTS_WIDE_MIN+path.min+GAP;
  if(canSidePath){
    const pathW=Math.min(path.max,Math.max(path.min,Math.min(path.preferred,Math.floor(available*.38))));
    placed.push({item:path,rect:rect(left,top,pathW,bottom-top),effectsContextRail:true});
    left+=pathW+GAP;
  }

  const remainingContext=[...otherContext,...(!canSidePath&&path?[path]:[])];
  if(remainingContext.length){
    if(mode==='focus'||right-left<EFFECTS_WIDE_MIN){
      let y=top;
      for(const item of remainingContext){placed.push({item,rect:rect(left,y,right-left,EFFECTS_TAB_H),effectsContextTab:true});y+=EFFECTS_TAB_H+4;}
      top=y+GAP-4;
    }else{
      const stripH=path&&remainingContext.includes(path)?Math.min(220,Math.max(140,Math.floor((bottom-top)*.25))):Math.min(124,Math.max(88,Math.floor((bottom-top)*.18)));
      const eachW=Math.max(1,Math.floor(((right-left)-GAP*(remainingContext.length-1))/remainingContext.length));
      let x=left;
      for(const item of remainingContext){placed.push({item,rect:rect(x,bottom-stripH,eachW,stripH),effectsContextStrip:true});x+=eachW+GAP;}
      bottom-=stripH+GAP;
    }
  }

  available=Math.max(0,right-left);
  let composition=available>=EFFECTS_WIDE_MIN?'wide':'reflow';
  if(composition==='reflow'){
    // The reflow workspace still owns the safe rectangle, but remains right
    // aligned instead of jumping to the visual centre of the canvas.
    available=Math.max(0,right-left);
  }
  const workW=composition==='wide'?Math.min(EFFECTS_MAX,Math.max(EFFECTS_WIDE_MIN,Math.min(EFFECTS_PREFERRED,available))):available;
  const workLeft=Math.max(left,right-workW);
  placed.push({item:effects,rect:rect(workLeft,top,workW,Math.max(96,bottom-top)),effectsWorkspace:true,effectsComposition:composition});
  return{placed,composition};
}

function solveCompact(open,v){
  const primary=open.filter(x=>x.role==='primary-inspector');
  const utility=open.filter(x=>x.role==='utility');
  const path=open.find(x=>x.id==='path-variants-panel');
  const otherContext=open.filter(x=>x.role==='context'&&x!==path);
  const side=[...primary,...utility].sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
  const effects=primary.find(x=>x.effects);
  const sideW=side.length?(effects?Math.min(960,v.usableWidth):Math.min(Math.max(420,preferredDockWidth(side,560)),Math.max(320,v.usableWidth-280-GAP))):0;
  const placed=[];
  // Post-master D1 keeps Path a bottom/context rail in Compact. The
  // primary/utility column yields height instead of leaving Path as a left-side
  // pseudo-inspector, which keeps the role contextual and deterministic.
  const pathH=path?preferredPathHeight(v):0;
  const workBottom=v.bottom-(pathH?pathH+GAP:0);
  const sideHeight=Math.max(96,workBottom-v.top);
  const leftW=Math.max(0,v.usableWidth-(sideW?sideW+GAP:0));
  if(side.length)placed.push(...placeColumn(side,{left:v.right-sideW,top:v.top,width:sideW,height:sideHeight,align:'right',minHeight:100}));
  if(otherContext.length&&leftW>0)placed.push(...placeColumn(otherContext,{left:v.left,top:v.top,width:leftW,height:sideHeight,minHeight:100}));
  if(path){
    const w=Math.min(path.max,Math.max(path.min,Math.min(path.preferred,v.usableWidth)));
    const x=v.left+Math.max(0,Math.floor((v.usableWidth-w)/2));
    placed.push({item:path,rect:rect(x,v.bottom-pathH,w,pathH)});
  }
  return placed;
}
function solveFocus(open,v){
  // Focus keeps one usable work surface instead of squeezing every panel. The
  // richer utility-tab presentation is a later phase; Stage 5 uses deterministic
  // 44px header strips as the temporary managed fallback.
  const items=[...open].sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
  if(!items.length)return[];
  const explicit=focusActiveExplicit?items.find(x=>x.id===focusActiveId):null;
  const active=explicit||items[0];
  if(!explicit)focusActiveExplicit=false;
  focusActiveId=active.id;
  const inactive=items.filter(x=>x!==active);const headerH=44,gap=4;
  const headersTotal=inactive.length?inactive.length*headerH+(inactive.length-1)*gap:0;
  const activeTop=v.top+(headersTotal?headersTotal+GAP:0);
  const activeH=Math.max(96,v.bottom-activeTop);
  const placed=[];let y=v.top;
  for(const item of inactive){placed.push({item,rect:rect(v.left,y,v.usableWidth,headerH),focusCollapsed:true});y+=headerH+gap;}
  // A Focus work surface gets priority, not permission to violate the surface's
  // own max-width contract. Utility panels (notably Criteria max=720) stay
  // centered and readable while the surrounding canvas yields to them.
  const activeW=(active.role==='utility'||active.role==='context')?Math.min(v.usableWidth,active.max):v.usableWidth;
  const activeLeft=v.left+Math.max(0,Math.floor((v.usableWidth-activeW)/2));
  placed.push({item:active,rect:rect(activeLeft,activeTop,activeW,activeH),focusActive:true});
  return placed;
}
function solve(open,v,mode){
  const effects=solveEffectsWorkspace(open,v,mode);if(effects)return effects.placed;
  if(mode==='spacious')return solveSpacious(open,v);
  if(mode==='standard')return solveStandard(open,v);
  if(mode==='compact')return solveCompact(open,v);
  return solveFocus(open,v);
}
// Pure geometry entry point used by cross-platform regression tests. It shares
// the exact production solver but does not touch DOM or persisted runtime state.
export function computePanelLayoutGeometry(openIds,v,{effects=false,panelLayoutSettings=null,inspectorActiveId:pairActive='node-editor',modal=false}={}){
  const ids=new Set(openIds||[]);const prefs=normalizePanelLayoutSettings(panelLayoutSettings);
  const open=DEFINITIONS.filter(d=>ids.has(d.id)).map(def=>{
    const isEffects=def.id==='node-editor'&&effects;const max=isEffects?EFFECTS_MAX:def.max;
    const preferred=isEffects?EFFECTS_PREFERRED:(prefs.preferredWidths[def.id]||def.preferred);
    return{...def,priority:isEffects?PANEL_LAYOUT_PRIORITIES.effects:def.priority,zone:isEffects?'focus-workspace':def.zone,max,el:null,effects:isEffects,effectsWideMin:isEffects?EFFECTS_WIDE_MIN:null,preferred:clamp(preferred,def.min,max)};
  }).sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
  const criteriaPlan=criteriaRailPlan(open,v),workOpen=criteriaPlan.open,workV=criteriaPlan.viewport;
  const mode=classifyPanelLayout(workV,workOpen);const pair=inspectorPairPlan(workOpen,workV,mode,{activeId:pairActive,modal});const effectsOpen=pair.open.some(x=>x.id==='node-editor'&&x.effects);const utilityStack=planUtilityStack(pair.open,mode,{effects:effectsOpen,prefs});
  const workPlaced=modal?[]:constrainPathPlacement(attachUtilityStackGeometry(solve(utilityStack.open,workV,mode),utilityStack),mode,workV);
  const placed=criteriaPlan.entry?[...workPlaced,criteriaPlan.entry]:workPlaced;
  const fxEntry=placed.find(x=>x.effectsWorkspace);
  return{mode,inspectorPair:{mode:pair.mode,activeId:pair.activeId,bothOpen:pair.bothOpen},effectsWorkspace:{active:!!fxEntry,composition:fxEntry?.effectsComposition||'closed'},utilityStack:{mode:utilityStack.mode,activeId:utilityStack.activeId,members:[...utilityStack.members],tabRect:utilityStack.tabRect?{...utilityStack.tabRect}:null},criteriaRail:criteriaPlan.entry?{...criteriaPlan.entry.rect}:null,pathLayout:{mode:pathLayoutState.mode,rect:pathLayoutState.rect?{...pathLayoutState.rect}:null},focusActiveId:placed.find(x=>x.focusActive)?.item.id||null,rects:Object.fromEntries(placed.map(x=>[x.item.id,{...x.rect,zone:x.item.zone,role:x.item.role,criteriaRail:!!x.criteriaRail,focusActive:!!x.focusActive,focusCollapsed:!!x.focusCollapsed,utilityStackActive:!!x.utilityStackActive,effectsEdgeTab:!!x.effectsEdgeTab,effectsContextStrip:!!x.effectsContextStrip,effectsContextTab:!!x.effectsContextTab}]))};
}
function classifyPathPlacement(entry,mode){
  if(!entry)return'closed';
  if(entry.effectsContextRail)return'side';
  if(entry.effectsContextStrip)return'bottom';
  if(entry.effectsContextTab)return'tab';
  if(mode==='spacious')return'side';
  if(mode==='standard'||mode==='compact')return'bottom';
  if(entry.focusActive)return'view';
  return'tab';
}
function constrainPathPlacement(placed,mode,v){
  const entry=placed.find(x=>x.item.id==='path-variants-panel');
  if(!entry){pathLayoutState={mode:'closed',rect:null};return placed;}
  const kind=classifyPathPlacement(entry,mode),r=entry.rect,item=entry.item;
  if(!['tab'].includes(kind)){
    const maxW=Math.min(item.max,v.usableWidth),minW=Math.min(item.min,maxW);
    const targetW=Math.min(maxW,Math.max(minW,Math.min(item.preferred,r.width)));
    if(targetW<r.width){const delta=Math.floor((r.width-targetW)/2);entry.rect=rect(r.left+delta,r.top,targetW,r.height);}
  }
  entry.pathLayoutMode=kind;
  pathLayoutState={mode:kind,rect:{...entry.rect}};
  return placed;
}
function floatingAnchorRect(v){
  const f=S.minimapSettings?.floating;if(!f)return null;
  const width=Math.max(180,Math.min(v.usableWidth,finite(f.width,280))),height=Math.max(130,Math.min(v.usableHeight,finite(f.height,190)));
  const left=clamp(finite(f.x,v.right-width),v.left,Math.max(v.left,v.right-width));
  const top=clamp(finite(f.y,v.top+24),v.top,Math.max(v.top,v.bottom-height));
  return rect(left,top,width,height);
}
function floatingMinimapCandidates(v,anchor,obstacles){
  if(!anchor)return[];const {width,height}=anchor;
  const raw=[
    rect(v.left,v.top,width,height),rect(v.right-width,v.top,width,height),
    rect(v.left,v.bottom-height,width,height),rect(v.right-width,v.bottom-height,width,height),
  ];
  for(const o of obstacles){
    raw.push(rect(o.left-width-GAP,anchor.top,width,height),rect(o.right+GAP,anchor.top,width,height));
    raw.push(rect(anchor.left,o.top-height-GAP,width,height),rect(anchor.left,o.bottom+GAP,width,height));
  }
  const clamped=raw.map(r=>rect(clamp(r.left,v.left,Math.max(v.left,v.right-width)),clamp(r.top,v.top,Math.max(v.top,v.bottom-height)),width,height));
  const unique=[];const seen=new Set();for(const r of clamped){const k=`${Math.round(r.left)},${Math.round(r.top)}`;if(!seen.has(k)){seen.add(k);unique.push(r);}}
  const safe=unique.filter(r=>!obstacles.some(o=>overlaps(r,o,-1)));
  const acx=anchor.left+width/2,acy=anchor.top+height/2;
  return safe.sort((a,b)=>Math.hypot(a.left+width/2-acx,a.top+height/2-acy)-Math.hypot(b.left+width/2-acx,b.top+height/2-acy));
}
function clearManagedVars(el){
  el.classList.remove('panel-layout-surface','criteria-right-rail','panel-layout-focus-surface','panel-layout-focus-active','panel-layout-focus-collapsed','effects-workspace-surface','effects-workspace-edge-tab','effects-workspace-context-strip','effects-workspace-context-tab','utility-stack-member','utility-stack-active','utility-stack-inactive','path-layout-side','path-layout-bottom','path-layout-tab','path-layout-view');
  for(const n of ['--pl-left','--pl-top','--pl-width','--pl-max-height','--pl-height'])el.style.removeProperty(n);
  delete el.dataset.layoutZone;delete el.dataset.layoutRole;delete el.dataset.layoutPriority;delete el.dataset.layoutFocus;delete el.dataset.effectsComposition;delete el.dataset.pathLayout;
  if(el.dataset.layoutFocusTab==='true'){el.removeAttribute('tabindex');el.removeAttribute('aria-expanded');delete el.dataset.layoutFocusTab;}
}
function setVar(el,name,value){const v=String(value);if(el.style.getPropertyValue(name)!==v)el.style.setProperty(name,v);}
const LAYOUT_MOTION_MS=220;
let activeLayoutMotion={epoch:0,elements:new Set(),resolve:null,timer:0};
function reducedMotion(){return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;}
function captureLayoutMotionRects(){
  const out=new Map();
  for(const el of document.querySelectorAll('.panel-layout-surface')){
    if(!visible(el))continue;const r=el.getBoundingClientRect();if(r.width>0&&r.height>0)out.set(el,{left:r.left,top:r.top,width:r.width,height:r.height});
  }
  const tabs=ensureUtilityTabbar?.();if(tabs&&!tabs.hidden){const r=tabs.getBoundingClientRect();if(r.width>0&&r.height>0)out.set(tabs,{left:r.left,top:r.top,width:r.width,height:r.height});}
  return out;
}
function cancelLayoutMotion(){
  activeLayoutMotion.epoch++;if(activeLayoutMotion.timer)clearTimeout(activeLayoutMotion.timer);
  for(const el of activeLayoutMotion.elements){el.classList.remove('panel-layout-motion');delete el.dataset.layoutMotionPhase;el.style.removeProperty('--pl-motion-transform');}
  activeLayoutMotion.elements.clear();document.body?.removeAttribute('data-layout-motion');const resolve=activeLayoutMotion.resolve;activeLayoutMotion.resolve=null;activeLayoutMotion.timer=0;resolve?.();
}
function runLayoutFlip(before){
  cancelLayoutMotion();if(reducedMotion()||!before?.size)return Promise.resolve();
  const entries=[];
  for(const [el,old] of before){if(!el.isConnected||(!el.classList.contains('panel-layout-surface')&&el.id!=='utility-stack-tabs'))continue;const r=el.getBoundingClientRect();if(!r.width||!r.height)continue;const dx=old.left-r.left,dy=old.top-r.top,sx=old.width/r.width,sy=old.height/r.height;const moved=Math.abs(dx)>1||Math.abs(dy)>1||Math.abs(sx-1)>.01||Math.abs(sy-1)>.01;if(!moved)continue;entries.push([el,`translate(${dx.toFixed(2)}px,${dy.toFixed(2)}px) scale(${sx.toFixed(4)},${sy.toFixed(4)})`]);}
  if(!entries.length)return Promise.resolve();
  const epoch=++activeLayoutMotion.epoch;document.body.dataset.layoutMotion='running';
  for(const [el,tr] of entries){activeLayoutMotion.elements.add(el);el.classList.add('panel-layout-motion');el.dataset.layoutMotionPhase='invert';el.style.setProperty('--pl-motion-transform',tr);}
  void document.body.offsetWidth;
  return new Promise(resolve=>{
    activeLayoutMotion.resolve=resolve;let remaining=entries.length;const done=()=>{if(epoch!==activeLayoutMotion.epoch)return;if(--remaining>0)return;cancelLayoutMotion();};
    for(const [el] of entries)el.addEventListener('transitionend',e=>{if(e.propertyName==='transform')done();},{once:true});
    requestAnimationFrame(()=>{if(epoch!==activeLayoutMotion.epoch)return;for(const [el] of entries){el.dataset.layoutMotionPhase='play';el.style.setProperty('--pl-motion-transform','none');}});
    activeLayoutMotion.timer=setTimeout(()=>{if(epoch===activeLayoutMotion.epoch)cancelLayoutMotion();},LAYOUT_MOTION_MS+120);
  });
}
function applyPlaced(placed,mode){
  const managed=new Set(placed.map(x=>x.item.id));
  for(const d of DEFINITIONS){const el=$(d.id);if(!el)continue;if(!managed.has(d.id)){clearManagedVars(el);continue;}}
  for(const entry of placed){
    const {item,rect:r}=entry,el=item.el;el.classList.add('panel-layout-surface');el.classList.toggle('criteria-right-rail',!!entry.criteriaRail);el.classList.toggle('panel-layout-focus-surface',mode==='focus');
    el.classList.toggle('effects-workspace-surface',!!entry.effectsWorkspace);el.classList.toggle('effects-workspace-edge-tab',!!entry.effectsEdgeTab);el.classList.toggle('effects-workspace-context-strip',!!entry.effectsContextStrip);el.classList.toggle('effects-workspace-context-tab',!!entry.effectsContextTab);
    if(entry.effectsWorkspace)el.dataset.effectsComposition=entry.effectsComposition;else delete el.dataset.effectsComposition;
    el.classList.toggle('panel-layout-focus-active',!!entry.focusActive);el.classList.toggle('panel-layout-focus-collapsed',!!entry.focusCollapsed);
    if(item.id==='path-variants-panel'){for(const k of ['side','bottom','tab','view'])el.classList.toggle(`path-layout-${k}`,entry.pathLayoutMode===k);el.dataset.pathLayout=entry.pathLayoutMode||'';}
    el.dataset.layoutZone=item.zone;el.dataset.layoutRole=item.role;el.dataset.layoutPriority=String(item.priority);
    if(entry.focusCollapsed){el.dataset.layoutFocus='collapsed';el.dataset.layoutFocusTab='true';el.tabIndex=0;el.setAttribute('aria-expanded','false');setVar(el,'--pl-height','44px');}
    else{el.dataset.layoutFocus=entry.focusActive?'active':'';el.style.removeProperty('--pl-height');if(el.dataset.layoutFocusTab==='true'){el.removeAttribute('tabindex');el.removeAttribute('aria-expanded');delete el.dataset.layoutFocusTab;}}
    setVar(el,'--pl-left',`${Math.round(r.left)}px`);setVar(el,'--pl-top',`${Math.round(r.top)}px`);setVar(el,'--pl-width',`${Math.round(r.width)}px`);setVar(el,'--pl-max-height',`${Math.max(44,Math.round(r.height))}px`);
  }
}
function ensureUtilityTabbar(){
  return $('utility-stack-tabs');
}
function utilityLabel(id){const meta=UTILITY_META[id];return meta?t(meta.labelKey):id;}
function renderUtilityTabbar(stack){
  const bar=ensureUtilityTabbar();if(!bar)return;bar.setAttribute('aria-label',t('utilityTabsLabel'));
  if(stack.mode!=='tabbed'||!stack.tabRect){bar.hidden=true;bar.replaceChildren();return;}
  const buttons=stack.members.map(id=>{
    const meta=UTILITY_META[id],btn=document.createElement('button');btn.type='button';btn.className='utility-stack-tab';btn.dataset.utilityTarget=id;btn.setAttribute('role','tab');btn.setAttribute('aria-controls',id);btn.setAttribute('aria-selected',String(id===stack.activeId));btn.tabIndex=id===stack.activeId?0:-1;
    if(meta)btn.appendChild(createIcon(meta.icon));const label=document.createElement('span');label.textContent=utilityLabel(id);btn.appendChild(label);btn.onclick=()=>setUtilityActive(id);
    return btn;
  });
  bar.replaceChildren(...buttons);bar.hidden=false;const r=stack.tabRect;setVar(bar,'--pl-utility-tabs-left',`${Math.round(r.left)}px`);setVar(bar,'--pl-utility-tabs-top',`${Math.round(r.top)}px`);setVar(bar,'--pl-utility-tabs-width',`${Math.round(r.width)}px`);setVar(bar,'--pl-utility-tabs-height',`${Math.round(r.height)}px`);
}
function applyUtilityStackUI(stack){
  utilityStackState={mode:stack.mode,activeId:stack.activeId,members:[...stack.members],tabRect:stack.tabRect?{...stack.tabRect}:null};
  document.body.dataset.utilityStackMode=stack.mode;document.body.dataset.utilityActive=stack.activeId||'';
  for(const id of UTILITY_IDS){const el=$(id);if(!el)continue;const member=stack.members.includes(id),inactive=stack.mode==='tabbed'&&member&&id!==stack.activeId;el.classList.toggle('utility-stack-member',stack.mode==='tabbed'&&member);el.classList.toggle('utility-stack-active',stack.mode==='tabbed'&&id===stack.activeId);el.classList.toggle('utility-stack-inactive',inactive);if(el.style.display!=='none')el.setAttribute('aria-hidden',inactive?'true':'false');}
  renderUtilityTabbar(stack);
}
function freeHorizontalIntervals(left,right,blocks){
  const clipped=blocks.map(([a,b])=>[Math.max(left,a),Math.min(right,b)]).filter(([a,b])=>b>a).sort((x,y)=>x[0]-y[0]||x[1]-y[1]);
  const merged=[];for(const cur of clipped){const prev=merged[merged.length-1];if(prev&&cur[0]<=prev[1])prev[1]=Math.max(prev[1],cur[1]);else merged.push([...cur]);}
  const free=[];let x=left;for(const [a,b] of merged){if(a>x)free.push([x,a]);x=Math.max(x,b);}if(x<right)free.push([x,right]);return free;
}
function chooseAmbientInterval(v,placed,{top,bottom,anchorLeft,anchorRight,minWidth=180}){
  const blocks=placed.filter(x=>x.rect.top<bottom-GAP&&x.rect.bottom>top+GAP).map(x=>[x.rect.left-GAP,x.rect.right+GAP]);
  const free=freeHorizontalIntervals(v.left,v.right,blocks).filter(([a,b])=>b-a>=minWidth);if(!free.length)return null;
  const anchored=free.map(([a,b])=>[Math.max(a,anchorLeft),Math.min(b,anchorRight)]).filter(([a,b])=>b-a>=minWidth);
  const pool=anchored.length?anchored:free;return pool.sort((a,b)=>(b[1]-b[0])-(a[1]-a[0])||Math.abs((a[0]+a[1])/2-v.width/2)-Math.abs((b[0]+b[1])/2-v.width/2))[0];
}

function computeWideMinimapBand(v,placed=[]){
  const entries=(placed||[]).filter(x=>x?.rect);
  const bottomContext=entries.filter(x=>(x.item?.role||x.role)==='context'&&x.rect.bottom>v.height*.72);
  const bottom=bottomContext.length?Math.max(WIDE_MINIMAP_BOTTOM,...bottomContext.map(x=>Math.ceil(v.height-x.rect.top+GAP))):WIDE_MINIMAP_BOTTOM;
  const availableH=Math.max(0,v.height-bottom-v.top);
  const height=Math.min(availableH,clamp(Math.round(v.height*WIDE_MINIMAP_RATIO),WIDE_MINIMAP_MIN_H,WIDE_MINIMAP_MAX_H));
  const bandBottom=v.height-bottom,bandTop=bandBottom-Math.max(0,height);
  return{entries,bottom,height,bandTop,bandBottom};
}

// A1 pure geometry helper: the docked map occupies the widest actually free
// horizontal interval in the lower work area. Only surfaces intersecting the
// map's vertical band can shorten it; bottom context rails lift it above them.
export function computeWideMinimapPlacement(v,placed=[]){
  const {entries,bottom,height,bandTop,bandBottom}=computeWideMinimapBand(v,placed);
  if(height<72)return{collapsed:true,left:v.left,top:v.height-bottom,width:0,height:0,bottom};
  const minWidth=Math.min(WIDE_MINIMAP_MIN_W,Math.max(120,Math.round(v.usableWidth*.45)));
  const interval=chooseAmbientInterval(v,entries,{top:bandTop,bottom:bandBottom,anchorLeft:v.left,anchorRight:v.right,minWidth});
  if(!interval)return{collapsed:true,left:v.left,top:bandTop,width:0,height,bottom};
  const left=interval[0],width=interval[1]-interval[0];
  return{collapsed:false,left,top:bandTop,width,height,bottom,right:left+width,bottomEdge:bandBottom};
}

export function computeDockedZoomBaseBottom(v,placed=[],dockIntentOpen=false){
  if(!dockIntentOpen)return ZOOM_EDGE;
  const reserveBand=computeWideMinimapBand(v,placed);
  const reserveTop=reserveBand.height>=72?reserveBand.bandTop:null;
  return reserveTop!=null?Math.max(ZOOM_EDGE,Math.ceil(v.height-reserveTop+GAP)):ZOOM_EDGE;
}

// A3 pure placement helper. The default is always the physical bottom-right
// ambient position; an open panel can move Zoom only if its occupied rect
// actually intersects that candidate (with GAP as the safety margin).
export function computeZoomPlacement(v,obstacles=[],{zoomWidth=48,zoomHeight=166,baseRight=ZOOM_EDGE,baseBottom=ZOOM_EDGE,hardObstacles=null}={}){
  const width=Math.max(36,finite(zoomWidth,48)),height=Math.max(72,finite(zoomHeight,166));
  const all=(obstacles||[]).filter(Boolean),hard=(hardObstacles||[]).filter(Boolean);
  const make=(right,bottom)=>rect(v.width-right-width,v.height-bottom-height,width,height);
  const inside=r=>r.left>=v.left&&r.right<=v.right&&r.top>=v.top&&r.bottom<=v.bottom;
  const collides=(r,list)=>list.some(o=>overlaps(r,o,0));
  const safeWithGap=(r,list)=>inside(r)&&!list.some(o=>overlaps(r,o,-GAP));
  const initialRect=make(baseRight,baseBottom);
  // A3 owner contract: mere proximity is not a reason to move Zoom. The
  // physical baseline stays put until there is an actual occupied-rect
  // intersection. GAP is applied only to the destination after a real move.
  if(inside(initialRect)&&!collides(initialRect,all))return{right:baseRight,bottom:baseBottom,rect:initialRect,moved:false};
  const candidatesFor=list=>{
    const candidates=[];
    for(const o of list){
      candidates.push([Math.max(ZOOM_EDGE,v.width-o.left+GAP),baseBottom]);
      candidates.push([baseRight,Math.max(ZOOM_EDGE,v.height-o.top+GAP)]);
      candidates.push([Math.max(ZOOM_EDGE,v.width-o.left+GAP),Math.max(ZOOM_EDGE,v.height-o.top+GAP)]);
    }
    candidates.push([Math.max(ZOOM_EDGE,v.width-v.left-width),baseBottom],[baseRight,Math.max(ZOOM_EDGE,v.height-v.top-height)]);
    const unique=[];const seen=new Set();for(const [right,bottom] of candidates){const key=`${Math.round(right)},${Math.round(bottom)}`;if(!seen.has(key)){seen.add(key);unique.push([right,bottom]);}}
    unique.sort((a,b)=>Math.hypot(a[0]-baseRight,a[1]-baseBottom)-Math.hypot(b[0]-baseRight,b[1]-baseBottom));
    return unique;
  };
  for(const [right,bottom] of candidatesFor(all)){const r=make(right,bottom);if(safeWithGap(r,all))return{right,bottom,rect:r,moved:true};}
  // On cramped Focus/Criteria layouts there may be no position that clears
  // every soft surface. Criteria and the wide Minimap are hard ambient
  // boundaries; prefer overlaying a lower-priority editor/utility over hiding
  // Zoom underneath those hard surfaces.
  if(hard.length){
    if(inside(initialRect)&&!collides(initialRect,hard))return{right:baseRight,bottom:baseBottom,rect:initialRect,moved:false,softOverlap:true};
    for(const [right,bottom] of candidatesFor(hard)){const r=make(right,bottom);if(safeWithGap(r,hard))return{right,bottom,rect:r,moved:true,softOverlap:true};}
  }
  return{right:baseRight,bottom:baseBottom,rect:initialRect,moved:false,unsafe:true};
}

function physicalAmbientRect(entry){
  const el=entry?.item?.el;if(!el||!visible(el))return entry?.rect||null;
  const r=el.getBoundingClientRect();
  return r.width>0&&r.height>0?rect(r.left,r.top,r.width,r.height):entry.rect;
}

function applyAmbient(v,placed,mode){
  const minimapDock=$('minimap-dock'),minimap=$('minimap-container'),zoom=$('zoom-control');
  if(!minimapDock||!minimap||!zoom)return;
  const floating=minimapDock.classList.contains('is-floating');
  const minimapOpen=minimapDock.classList.contains('is-open');
  const effectsActive=placed.some(x=>x.effectsWorkspace);
  if(floating){
    minimap.classList.remove('panel-layout-ambient');
    const anchor=floatingAnchorRect(v);
    const obstacles=placed.filter(x=>x.item.priority>PANEL_LAYOUT_PRIORITIES.ambient&&!x.focusCollapsed&&!x.effectsEdgeTab&&!x.effectsContextTab).map(x=>x.rect);
    const modalActive=!!S.uiEditorPanelsModal;
    const anchorBlocked=!!anchor&&obstacles.some(o=>overlaps(anchor,o,-1));
    const candidates=anchorBlocked&&!modalActive?floatingMinimapCandidates(v,anchor,obstacles):[];
    const visual=anchorBlocked?candidates[0]||null:anchor;
    const collapseAmbient=modalActive||!visual;
    const autoOffset=!!visual&&!!anchor&&(Math.round(visual.left)!==Math.round(anchor.left)||Math.round(visual.top)!==Math.round(anchor.top));
    S.fx.setMinimapLayoutOverride?.(autoOffset?{x:visual.left,y:visual.top,width:visual.width,height:visual.height}:null);
    minimapDock.classList.toggle('is-layout-collapsed',collapseAmbient);minimapDock.dataset.layoutCollapsed=collapseAmbient?'true':'false';minimapDock.dataset.layoutAutoOffset=autoOffset?'true':'false';
    minimap.setAttribute('aria-hidden',(collapseAmbient||!minimapOpen)?'true':'false');
    minimapLayoutState={mode:'floating',collapsed:collapseAmbient,autoOffset,wide:false,anchorRect:anchor?{...anchor}:null,visualRect:visual?{...visual}:null};
  }else{
    S.fx.setMinimapLayoutOverride?.(null);
    minimapDock.dataset.layoutAutoOffset='false';minimap.classList.add('panel-layout-ambient');
    // Use the actually painted panel rectangles for the lower Minimap band.
    // Auto-height inspectors that end well above the map must not shorten it.
    // Effects is special: when the user keeps the docked map open, the Effects
    // workspace yields vertically to the map instead of disabling it.
    const physicalEntries=placed.map(entry=>({...entry,rect:physicalAmbientRect(entry)})).filter(x=>x.rect);
    const wide=computeWideMinimapPlacement(v,physicalEntries.filter(x=>!x.effectsWorkspace));
    if(effectsActive&&!wide.collapsed){
      const fx=placed.find(x=>x.effectsWorkspace),fxEl=fx?.item?.el;
      if(fx&&fxEl){const safeH=Math.max(96,Math.floor(wide.top-GAP-fx.rect.top));setVar(fxEl,'--pl-max-height',`${Math.min(Math.round(fx.rect.height),safeH)}px`);}
    }
    const collapseAmbient=!!wide.collapsed;
    minimapDock.classList.toggle('is-layout-collapsed',collapseAmbient);
    minimapDock.dataset.layoutCollapsed=collapseAmbient?'true':'false';
    minimap.setAttribute('aria-hidden',(collapseAmbient||!minimapOpen)?'true':'false');
    setVar(minimap,'--pl-ambient-left',`${Math.round(wide.left)}px`);setVar(minimap,'--pl-ambient-width',`${Math.round(wide.width)}px`);setVar(minimap,'--pl-ambient-height',`${Math.round(wide.height)}px`);
    setVar(minimap,'--pl-ambient-bottom',`${Math.round(wide.bottom)}px`);
    const center=wide.width?wide.left+wide.width/2:v.width/2;setVar(minimapDock,'--pl-ambient-center',`${Math.round(center)}px`);setVar(minimapDock,'--pl-ambient-left',`${Math.round(wide.left)}px`);setVar(minimapDock,'--pl-ambient-width',`${Math.round(wide.width)}px`);
    const visual=collapseAmbient?null:{left:wide.left,top:wide.top,width:wide.width,height:wide.height,right:wide.right,bottom:wide.bottomEdge};
    minimapLayoutState={mode:'docked',collapsed:collapseAmbient,autoOffset:false,wide:true,anchorRect:null,visualRect:visual};
  }
  zoom.classList.add('panel-layout-ambient-control');
  const dockIntentOpen=minimapOpen&&!floating;
  const dockOpen=dockIntentOpen&&!minimapDock.classList.contains('is-layout-collapsed');
  // Docked Minimap has an opening transform. Geometry for Zoom must use the
  // committed layout rect, not a transient getBoundingClientRect() sampled
  // halfway through that animation, otherwise Zoom settles too low and then
  // overlaps the final wide map after the transform completes.
  const minimapRect=dockOpen&&minimapLayoutState.visualRect
    ?{...minimapLayoutState.visualRect}
    :(floating&&minimapOpen?minimap.getBoundingClientRect():null);
  const zoomRect=zoom.getBoundingClientRect();const zoomW=Math.max(40,zoomRect.width||48),zoomH=Math.max(84,zoomRect.height||166);
  const minimapObstacle=minimapRect?{left:minimapRect.left,top:minimapRect.top,right:minimapRect.right,bottom:minimapRect.bottom}:null;
  // A3/F3 uses the actual painted surface for ambient collision, not only the
  // manager's maximum allocation. Auto-height utilities such as Palette may
  // occupy only the top part of their managed slot and must not push Zoom when
  // the physical rectangles do not intersect.
  const physicalPlaced=placed.map(entry=>({entry,rect:physicalAmbientRect(entry)})).filter(x=>x.rect);
  const obstacles=[...physicalPlaced.map(x=>x.rect),...(minimapObstacle?[minimapObstacle]:[])];
  const hardObstacles=[...physicalPlaced.filter(x=>x.entry.criteriaRail).map(x=>x.rect),...(minimapObstacle?[minimapObstacle]:[])];
  // Keep the vertical Zoom baseline stable while a docked Minimap is user-open.
  // Side utilities may narrow or transiently collapse the map, but if they do
  // not touch Zoom themselves they must not make Zoom fall back to the bottom
  // edge. The reserved lower band only follows vertical context rails (Path),
  // so opening/closing a non-colliding side panel cannot cause a false shift.
  const baseBottom=computeDockedZoomBaseBottom(v,placed,dockIntentOpen);
  const chosen=computeZoomPlacement(v,obstacles,{zoomWidth:zoomW,zoomHeight:zoomH,baseRight:16,baseBottom,hardObstacles});
  setVar(zoom,'--pl-zoom-right',`${Math.round(chosen.right)}px`);
  setVar(zoom,'--pl-zoom-bottom',`${Math.round(chosen.bottom)}px`);
  zoom.dataset.layoutShifted=chosen.moved?'true':'false';
  document.body.dataset.layoutMode=mode;
}
function applyEffectsModalSafeLane(v,placed,{modal=false,effectsOpen=false}={}){
  const node=$('node-editor');if(!node)return;
  if(!modal||!effectsOpen){node.style.removeProperty('--effects-modal-center');node.style.removeProperty('--effects-modal-width');node.style.removeProperty('--effects-modal-max-height');return;}
  const inset=16,safeRight=Math.max(inset+280,v.width-inset),pathEntry=placed.find(x=>x.item?.id==='path-variants-panel'),pathEl=$('path-variants-panel'),nodeRect=node.getBoundingClientRect();
  const paintedPath=pathEl&&visible(pathEl)?pathEl.getBoundingClientRect():null,pathRect=paintedPath&&paintedPath.width>1&&paintedPath.height>1?paintedPath:pathEntry?.rect;
  const overlapsBand=!!pathRect&&pathRect.top<nodeRect.bottom-GAP&&pathRect.bottom>nodeRect.top+GAP;
  const canUseRightLane=overlapsBand&&pathRect.left<v.width*.55&&(safeRight-pathRect.right)>=360;
  let width=Math.min(1080,Math.max(280,v.width-inset*2)),center=v.width/2,maxHeight=Math.max(180,v.height-v.top-inset);
  if(canUseRightLane){const safeLeft=Math.min(safeRight-280,Math.max(inset,pathRect.right+GAP)),available=Math.max(280,safeRight-safeLeft);width=Math.min(1080,available);center=safeLeft+width/2;}
  else if(overlapsBand&&pathRect.top>v.top+180)maxHeight=Math.max(180,pathRect.top-v.top-GAP);
  setVar(node,'--effects-modal-center',`${Math.round(center)}px`);setVar(node,'--effects-modal-width',`${Math.round(width)}px`);setVar(node,'--effects-modal-max-height',`${Math.round(maxHeight)}px`);
}
function applyInspectorPairUI(pair,modal=false){
  for(const id of INSPECTOR_IDS){
    const el=$(id);if(!el)continue;const intent=inspectorIntentOpen(el);const inactive=pair.bothOpen&&pair.mode!=='paired'&&id!==pair.activeId;
    el.classList.toggle('inspector-pair-inactive',inactive);el.classList.toggle('inspector-pair-member',pair.bothOpen);el.classList.toggle('editor-modal-paired',modal&&pair.bothOpen&&pair.mode==='paired');
    if(intent)el.setAttribute('aria-hidden',inactive?'true':'false');else el.setAttribute('aria-hidden','true');
    el.querySelectorAll('[data-inspector-target]').forEach(btn=>{const selected=btn.dataset.inspectorTarget===pair.activeId;btn.setAttribute('aria-selected',String(selected));btn.tabIndex=selected?0:-1;btn.classList.toggle('is-active',selected);});
  }
}
export function setUtilityPanelOpen(id,open,{activate=true,request=true}={}){
  if(!UTILITY_IDS.has(id))return Promise.resolve(lastSnapshot);const el=$(id);if(!el)return Promise.resolve(lastSnapshot);const prefs=settings();
  if(open){el.style.display='flex';if(activate)prefs.selectedUtilityTab=id;}
  else{el.style.display='none';if(prefs.selectedUtilityTab===id){const next=DEFINITIONS.filter(d=>d.role==='utility'&&d.id!==id).map(d=>$(d.id)).find(visible);prefs.selectedUtilityTab=next?.id||null;}}
  return request?requestPanelLayout(`utility-intent:${id}:${open?'open':'closed'}`):Promise.resolve(lastSnapshot);
}
export function setUtilityActive(id,{request=true}={}){
  if(!UTILITY_IDS.has(id)||!visible($(id)))return Promise.resolve(lastSnapshot);settings().selectedUtilityTab=id;
  return request?requestPanelLayout(`utility-active:${id}`):Promise.resolve(lastSnapshot);
}
export function getUtilityStackState(){return{mode:utilityStackState.mode,activeId:utilityStackState.activeId,members:[...utilityStackState.members],tabRect:utilityStackState.tabRect?{...utilityStackState.tabRect}:null};}
export function setInspectorIntent(id,open,{activate=true,request=true}={}){
  if(!INSPECTOR_IDS.has(id))return Promise.resolve(lastSnapshot);const el=$(id);if(!el)return Promise.resolve(lastSnapshot);
  el.dataset.inspectorIntent=open?'open':'closed';
  if(!open)el.style.display='none';
  if(open&&activate)inspectorActiveId=id;
  if(!open&&inspectorActiveId===id){const other=id==='node-editor'?'conn-editor':'node-editor';if(inspectorIntentOpen($(other)))inspectorActiveId=other;}
  return request?requestPanelLayout(`inspector-intent:${id}:${open?'open':'closed'}`):Promise.resolve(lastSnapshot);
}
export function setInspectorActive(id,{request=true}={}){
  if(!INSPECTOR_IDS.has(id)||!inspectorIntentOpen($(id)))return Promise.resolve(lastSnapshot);inspectorActiveId=id;
  return request?requestPanelLayout(`inspector-active:${id}`):Promise.resolve(lastSnapshot);
}
export function getInspectorPairState(){return{...inspectorPairState,activeId:inspectorActiveId};}
export function getEffectsWorkspaceState(){return{active:effectsWorkspaceState.active,composition:effectsWorkspaceState.composition,restore:effectsWorkspaceState.restore?{...effectsWorkspaceState.restore}:null};}
export function getPathLayoutState(){return{mode:pathLayoutState.mode,rect:pathLayoutState.rect?{...pathLayoutState.rect}:null};}
export function getMinimapLayoutState(){return{mode:minimapLayoutState.mode,collapsed:minimapLayoutState.collapsed,autoOffset:minimapLayoutState.autoOffset,wide:!!minimapLayoutState.wide,anchorRect:minimapLayoutState.anchorRect?{...minimapLayoutState.anchorRect}:null,visualRect:minimapLayoutState.visualRect?{...minimapLayoutState.visualRect}:null};}
function geometrySignature(open,v,mode){return JSON.stringify({mode,v:[v.width,v.height,Math.round(v.dpr*100)/100,v.top],open:open.map(x=>[x.id,x.effects])});}
function layoutInputSignature(v=viewport(),open=collect(),modal=!!S.uiEditorPanelsModal){
  const minimapDock=$('minimap-dock'),zoom=$('zoom-control'),prefs=settings();
  return JSON.stringify({
    v:[v.width,v.height,Math.round(v.dpr*100)/100,v.top],modal,
    open:open.map(x=>[x.id,!!x.effects,Math.round(x.preferred)]),
    minimap:minimapDock?[minimapDock.classList.contains('is-floating'),minimapDock.classList.contains('is-open'),S.minimapSettings?.floating?.x,S.minimapSettings?.floating?.y,S.minimapSettings?.floating?.width,S.minimapSettings?.floating?.height]:null,
    zoom:zoom?[!!zoom.hidden,zoom.style.display||'']:null,
    focus:focusActiveExplicit?focusActiveId:null,
    inspectorActive:inspectorActiveId,
    prefs,
  });
}
function dispatchStable(mode,v,placed,reason,version,inputSig,motionPromise=Promise.resolve()){
  const criteriaEntry=placed.find(x=>x.criteriaRail);const details={sequence:sequence+1,mode,reason,viewport:{width:v.width,height:v.height,dpr:v.dpr},criteriaRail:criteriaEntry?{...criteriaEntry.rect}:null,inspectorPair:{...inspectorPairState},effectsWorkspace:{active:effectsWorkspaceState.active,composition:effectsWorkspaceState.composition},utilityStack:{mode:utilityStackState.mode,activeId:utilityStackState.activeId,members:[...utilityStackState.members],tabRect:utilityStackState.tabRect?{...utilityStackState.tabRect}:null},pathLayout:{mode:pathLayoutState.mode,rect:pathLayoutState.rect?{...pathLayoutState.rect}:null},minimapLayout:{mode:minimapLayoutState.mode,collapsed:minimapLayoutState.collapsed,autoOffset:minimapLayoutState.autoOffset,wide:!!minimapLayoutState.wide,anchorRect:minimapLayoutState.anchorRect?{...minimapLayoutState.anchorRect}:null,visualRect:minimapLayoutState.visualRect?{...minimapLayoutState.visualRect}:null},rects:Object.fromEntries(placed.map(x=>[x.item.id,{...x.rect,zone:x.item.zone,role:x.item.role,criteriaRail:!!x.criteriaRail,focusActive:!!x.focusActive,focusCollapsed:!!x.focusCollapsed,utilityStackActive:!!x.utilityStackActive,effectsEdgeTab:!!x.effectsEdgeTab,effectsContextStrip:!!x.effectsContextStrip,effectsContextTab:!!x.effectsContextTab}]))};
  lastSnapshot=details;
  Promise.resolve(motionPromise).then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    // Stability is based on semantic layout inputs, not on how many callers ask
    // for a layout. Repeated Minimap/Zoom requests with identical inputs must
    // not keep a pending Promise alive forever.
    const currentSig=layoutInputSignature();
    if(frame||currentSig!==inputSig){
      if(!frame)requestPanelLayout('stable-input-changed');
      return;
    }
    lastInputSignature=inputSig;pendingInputSignature='';
    sequence++;details.sequence=sequence;lastSnapshot=details;
    window.dispatchEvent(new CustomEvent(PANEL_LAYOUT_EVENT,{detail:details}));
    window.dispatchEvent(new CustomEvent('mindtree:editor-layout-changed',{detail:details}));
    const resolve=pendingStableResolve;pendingStableResolve=null;pendingStablePromise=null;
    stablePromise=Promise.resolve(details);resolve?.(details);
  })));
}
export function layoutPanelsNow(reason='sync'){
  if(!initialized)return null;
  const motionBefore=captureLayoutMotionRects();cancelLayoutMotion();
  const version=requestVersion;const v=viewport();const open=collect();const modal=!!S.uiEditorPanelsModal;
  const inputSig=layoutInputSignature(v,open,modal);pendingInputSignature=inputSig;
  const criteriaPlan=criteriaRailPlan(open,v);applyCriteriaRailContext(v,criteriaPlan);
  const workV=criteriaPlan.viewport,workOpen=criteriaPlan.open;
  const logicalOpen=modal?workOpen.filter(x=>!INSPECTOR_IDS.has(x.id)):workOpen;
  const classifyOpen=modal?logicalOpen:workOpen;
  const mode=classifyPanelLayout(workV,classifyOpen);
  const effectsOpen=open.some(x=>x.id==='node-editor'&&x.effects);
  if(effectsOpen&&!effectsWorkspaceState.active){effectsWorkspaceState={active:true,composition:'pending',restore:{focusActiveId,focusActiveExplicit,inspectorActiveId}};inspectorActiveId='node-editor';focusActiveId='node-editor';focusActiveExplicit=false;}
  else if(!effectsOpen&&effectsWorkspaceState.active){const restore=effectsWorkspaceState.restore||{};focusActiveId=restore.focusActiveId??null;focusActiveExplicit=!!restore.focusActiveExplicit;inspectorActiveId=restore.inspectorActiveId||inspectorActiveId;effectsWorkspaceState={active:false,composition:'closed',restore:null};}
  const pair=inspectorPairPlan(workOpen,workV,mode,{activeId:inspectorActiveId,modal});inspectorPairState={mode:pair.mode,activeId:pair.activeId,bothOpen:pair.bothOpen};
  document.body.classList.add('panel-layout-managed');document.body.dataset.inspectorPairMode=pair.mode;document.body.classList.toggle('effects-workspace-active',effectsOpen);
  for(const m of MODE_ORDER)document.body.classList.toggle(`panel-layout-${m}`,mode===m);
  const pairOpen=modal?logicalOpen:pair.open;const utilityStack=planUtilityStack(pairOpen,mode,{effects:effectsOpen,prefs:settings()});const layoutOpen=utilityStack.open;
  const sig=geometrySignature(layoutOpen,v,mode)+(modal?'|modal':'')+`|criteria:${criteriaPlan.entry?Math.round(criteriaPlan.entry.rect.width):0}|pair:${pair.mode}:${pair.activeId||''}|utility:${utilityStack.mode}:${utilityStack.activeId||''}:${utilityStack.members.join(',')}`;
  const workPlaced=constrainPathPlacement(attachUtilityStackGeometry(solve(layoutOpen,workV,mode),utilityStack),mode,workV);
  const placed=criteriaPlan.entry?[...workPlaced,criteriaPlan.entry]:workPlaced;
  const effectsEntry=placed.find(x=>x.effectsWorkspace);effectsWorkspaceState.composition=effectsEntry?.effectsComposition||'closed';document.body.dataset.effectsComposition=effectsWorkspaceState.composition;
  applyPlaced(placed,mode);applyEffectsModalSafeLane(v,placed,{modal,effectsOpen});applyInspectorPairUI(pair,modal);applyUtilityStackUI(utilityStack);applyAmbient(v,placed,mode);
  const motionPromise=runLayoutFlip(motionBefore);
  if(sig!==lastSignature||reason==='force')lastSignature=sig;
  dispatchStable(mode,v,placed,reason,version,inputSig,motionPromise);
  return lastSnapshot;
}
export function requestPanelLayout(reason='request'){
  if(!initialized)return Promise.resolve(lastSnapshot);
  const inputSig=layoutInputSignature();
  const force=reason==='force';
  if(!force&&!frame&&!pendingStablePromise&&lastSnapshot&&inputSig===lastInputSignature)return Promise.resolve(lastSnapshot);
  if(!force&&pendingStablePromise&&inputSig===pendingInputSignature)return pendingStablePromise;
  requestVersion++;pendingInputSignature=inputSig;
  if(!pendingStablePromise){
    pendingStablePromise=new Promise(resolve=>{pendingStableResolve=resolve;});
    stablePromise=pendingStablePromise;
  }
  if(frame)cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>{frame=0;layoutPanelsNow(reason);});
  return pendingStablePromise;
}
export function whenPanelLayoutStable(){return (pendingStablePromise||stablePromise).then(x=>x||lastSnapshot);}
export function prefersReducedMotion(){return reducedMotion();}
export function getPanelMotionState(){return{active:document.body?.dataset.layoutMotion==='running',reduced:reducedMotion(),elements:activeLayoutMotion.elements.size};}
export function getPanelLayoutSnapshot(){return lastSnapshot?structuredClone(lastSnapshot):null;}
export function panelRectsOverlap(){
  const snap=lastSnapshot;if(!snap)return[];const entries=Object.entries(snap.rects),pairs=[];
  for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++)if(overlaps(entries[i][1],entries[j][1],1))pairs.push([entries[i][0],entries[j][0]]);
  return pairs;
}

// Observe only *inputs* to layout. Manager-owned --pl-* styles/focus classes are
// outputs and must never schedule another layout generation, otherwise a long
// browser run can keep layoutStable pending indefinitely.
const observedLayoutInputs=new WeakMap();
function observedLayoutInputSignature(el){
  if(!el)return'';
  if(BY_ID.has(el.id)){
    const effects=el.id==='node-editor'&&el.classList.contains('node-effects-open')?'fx':'plain';
    return `${el.style.display}|${effects}`;
  }
  if(el.id==='minimap-dock')return `${el.classList.contains('is-floating')}|${el.classList.contains('is-open')}`;
  if(el.id==='zoom-control')return `${el.hidden}|${el.style.display}`;
  return'';
}
function observeLayoutInput(observer,el,options){
  if(!el)return;observedLayoutInputs.set(el,observedLayoutInputSignature(el));observer.observe(el,options);
}
export function initPanelLayoutManager(){
  if(initialized)return;initialized=true;
  document.querySelectorAll('[data-inspector-target]').forEach(btn=>{
    btn.addEventListener('click',()=>setInspectorActive(btn.dataset.inspectorTarget));
    btn.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const next=btn.dataset.inspectorTarget==='node-editor'?'conn-editor':'node-editor';setInspectorActive(next).then(()=>$(next)?.querySelector(`[data-inspector-target="${next}"]`)?.focus());});
  });settings();
  const observer=new MutationObserver(records=>{
    let changed=false;
    for(const record of records){
      const el=record.target,prev=observedLayoutInputs.get(el),next=observedLayoutInputSignature(el);
      if(prev!==next){observedLayoutInputs.set(el,next);changed=true;}
    }
    if(changed)requestPanelLayout('mutation-input');
  });
  for(const d of DEFINITIONS)observeLayoutInput(observer,$(d.id),{attributes:true,attributeFilter:['class','style']});
  observeLayoutInput(observer,$('minimap-dock'),{attributes:true,attributeFilter:['class']});
  observeLayoutInput(observer,$('zoom-control'),{attributes:true,attributeFilter:['style','hidden']});
  window.addEventListener('resize',()=>requestPanelLayout('resize'),{passive:true});
  window.visualViewport?.addEventListener('resize',()=>requestPanelLayout('visual-viewport'),{passive:true});
  window.addEventListener('mindtree:panel-layout-request',e=>requestPanelLayout(e.detail?.reason||'event'));
  const activateFocusSurface=e=>{const panel=e.target instanceof Element?e.target.closest('.panel-layout-focus-collapsed'):null;if(!panel)return;if(e.type==='keydown'&&!['Enter',' '].includes(e.key))return;if(e.type==='click'&&e.target.closest('button,input,select,textarea,a'))return;e.preventDefault();focusActiveId=panel.id;focusActiveExplicit=true;requestPanelLayout('focus-activate');};
  document.addEventListener('click',activateFocusSurface);document.addEventListener('keydown',activateFocusSurface);
  ensureUtilityTabbar()?.addEventListener('keydown',e=>{const btn=e.target.closest?.('.utility-stack-tab');if(!btn)return;const tabs=[...ensureUtilityTabbar().querySelectorAll('.utility-stack-tab')];const i=tabs.indexOf(btn);let next=null;if(e.key==='ArrowRight')next=tabs[(i+1)%tabs.length];else if(e.key==='ArrowLeft')next=tabs[(i-1+tabs.length)%tabs.length];else if(e.key==='Home')next=tabs[0];else if(e.key==='End')next=tabs.at(-1);if(next){e.preventDefault();setUtilityActive(next.dataset.utilityTarget).then(()=>next.focus());}});
  S.fx.requestPanelLayout=requestPanelLayout;S.fx.updateEditorSideLayout=requestPanelLayout;S.fx.whenLayoutStable=whenPanelLayoutStable;S.fx.getPanelLayoutSnapshot=getPanelLayoutSnapshot;S.fx.prefersReducedMotion=reducedMotion;S.fx.getEffectsWorkspaceState=getEffectsWorkspaceState;S.fx.getPathLayoutState=getPathLayoutState;S.fx.getMinimapLayoutState=getMinimapLayoutState;S.fx.setUtilityPanelOpen=setUtilityPanelOpen;S.fx.setUtilityActive=setUtilityActive;S.fx.getUtilityStackState=getUtilityStackState;
  requestPanelLayout('init');
}
