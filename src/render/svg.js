// src/render/svg.js — SVG-рендеринг графа: render, renderChapterFrames, renderConnections, renderNodes
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {getNode,getInConns,getOutConns} from '../model/livegraph.js';
import {svgEl,measureText,getWrappedLines} from '../ui/dom.js';
import {viewport} from '../ui/dom.js';
import {getChapterColorsByIndex,getPaletteForTheme,getChapterNodePalette,_resolveNodeColor,DEFAULT_PALETTE_DARK,DEFAULT_PALETTE_LIGHT} from '../ui/palette.js';
import {renderFieldsOnCanvas} from '../ui/nodefields.js';
import {estimateConnUiMetrics} from './layout.js';
import {formatRequirements} from '../model/stats.js';

// Вызывается извне через S.fx.render
export function render(toggleChapterCollapse,showPathVariants,_resetHighlightVisuals,scheduleMinimap,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm){
  S._connUIBounds=[];
  viewport.innerHTML='';
  // DocumentFragment: одна вставка в DOM вместо сотен appendChild в живое дерево
  const frag=document.createDocumentFragment();
  const allCh=[...new Set(S.nodes.map(n=>n.chapter))];
  const defs=svgEl('defs');
  const marker=svgEl('marker',{id:'arrow',viewBox:'0 0 10 10',refX:'8',refY:'5',markerWidth:'6',markerHeight:'6',orient:'auto-start-reverse'});
  const arrowP=svgEl('path',{d:'M 0 1 L 10 5 L 0 9 z',fill:S.isDarkMode?'#aaa':'#444'});
  marker.appendChild(arrowP);defs.appendChild(marker);frag.appendChild(defs);
  const connUiGroups=[];
  renderConnections(frag,connUiGroups,autoLayout);
  renderChapterFrames(allCh,frag,toggleChapterCollapse);
  renderNodes(allCh,frag,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm);
  for(let i=0;i<connUiGroups.length;i++)frag.appendChild(connUiGroups[i]);
  viewport.appendChild(frag);
  if(S.selectedNodeId!==null){
    S._suppressNavReset=true;
    showPathVariants(S.selectedNodeId,S._lastForceConnId||null);
    S._suppressNavReset=false;}else {
    _resetHighlightVisuals();}
  scheduleMinimap();}

function renderChapterFrames(allCh,frag,toggleChapterCollapse){
  const host=frag||viewport;
  const chapData=new Map();
  S.nodes.forEach(node=>{
    const ch=node.chapter;
    if(!chapData.has(ch))chapData.set(ch,{minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,count:0});
    const m=chapData.get(ch);
    if(node.x<m.minX)m.minX=node.x;if(node.x+node.width>m.maxX)m.maxX=node.x+node.width;
    if(node.y<m.minY)m.minY=node.y;if(node.y+node.height>m.maxY)m.maxY=node.y+node.height;
    m.count++;});
  S._connUIBounds.forEach(b=>{
    const m=chapData.get(b.chapter);if(!m)return;
    if(b.minX<m.minX)m.minX=b.minX;if(b.maxX>m.maxX)m.maxX=b.maxX;
    if(b.minY<m.minY)m.minY=b.minY;if(b.maxY>m.maxY)m.maxY=b.maxY;});
  for(let i=0;i<S.connections.length;i++){
    const conn=S.connections[i];
    const fr=getNode(conn.from),to=getNode(conn.to);if(!fr||!to)continue;
    const fch=fr.chapter,tch=to.chapter;if(fch!==tch)continue;
    const m=chapData.get(fch);if(!m)continue;
    const sx0=fr.x+fr.width,ex0=to.x;
    if(sx0>m.maxX)m.maxX=sx0;if(ex0<m.minX)m.minX=ex0;}
  chapData.forEach((m,chName)=>{
    if(!m.count)return;
    const clr=getChapterColorsByIndex(chName,allCh),pad=40;
    const x=m.minX-pad,y=m.minY-pad-20,w=(m.maxX-m.minX)+pad*2,h=(m.maxY-m.minY)+pad*2+20;
    const g=svgEl('g');
    const fr=svgEl('rect',{x,y,width:w,height:h,rx:'14',fill:clr.bg,stroke:clr.border,'stroke-width':'2.5','stroke-dasharray':'6 4'});
    g.appendChild(fr);
    const maxBadgeW=Math.min(w-40,Math.max(chName.length*9+24,110));
    const tBadge=svgEl('rect',{x:x+20,y:y-14,width:maxBadgeW,height:'28',rx:'6',fill:clr.border});
    g.appendChild(tBadge);
    const maxChars=Math.floor((maxBadgeW-16)/7.5);
    const displayName=chName.length>maxChars?(chName.slice(0,Math.max(1,maxChars-1))+'…'):chName;
    const tText=svgEl('text',{x:x+20+maxBadgeW/2,y:y+4,fill:clr.text,'font-size':'13','font-weight':'bold','text-anchor':'middle'});
    tText.textContent=displayName;
    g.appendChild(tText);
    const isCollapsed=S.collapsedChapters.has(chName);
    const cbX=x+20+maxBadgeW+8;
    const colBtn=svgEl('g');colBtn.classList.add('chapter-collapse-btn');
    const cbColor=isCollapsed?'#6ee73a':clr.border;
    const cbFill=isCollapsed?'rgba(52,211,153,0.25)':`${clr.border.replace(/,[^,)]+\)$/,',0.2)')}`;
    const cbBg=svgEl('rect',{x:cbX,y:y-14,width:'28',height:'28',rx:'6',fill:cbFill,stroke:cbColor,'stroke-width':'1.5'});
    const cbTxt=svgEl('text',{x:cbX+14,y:y+4,'text-anchor':'middle','font-size':'16','font-weight':'bold',fill:cbColor});
    cbTxt.textContent=isCollapsed?'+':'−';
    colBtn.appendChild(cbBg);colBtn.appendChild(cbTxt);
    colBtn.addEventListener('click',e=>{e.stopPropagation();toggleChapterCollapse(chName);});
    g.appendChild(colBtn);
    if(isCollapsed){
      const collBtn=svgEl('g');collBtn.classList.add('collapsed-chapter-btn');
      collBtn.addEventListener('click',e=>{e.stopPropagation();toggleChapterCollapse(chName);});
      const bW=Math.max(chName.length*10+100,240),bH=56,bX=x+w/2-bW/2,bY=y+h/2-bH/2;
      const cR=svgEl('rect',{x:bX,y:bY,width:bW,height:bH,rx:'12',fill:clr.border.replace('0.75','0.9'),stroke:clr.border,'stroke-width':'2'});
      const cT=svgEl('text',{x:bX+bW/2,y:bY+24,'text-anchor':'middle','font-size':'14','font-weight':'bold',fill:'#ffffff'});
      cT.textContent=chName;
      const cT2=svgEl('text',{x:bX+bW/2,y:bY+42,'text-anchor':'middle','font-size':'12',fill:'rgba(255,255,255,0.8)'});
      cT2.textContent=t('collapsedBlocks',{n:S.nodes.filter(n=>(n.chapter)===chName).length});
      collBtn.appendChild(cR);collBtn.appendChild(cT);collBtn.appendChild(cT2);
      g.appendChild(collBtn);}
    host.appendChild(g);});}

function renderConnections(frag,connUiGroups,autoLayout){
  const host=frag||viewport;
  const uiHost=connUiGroups||[];
  const pairMap=new Map();
  // Межглавные связи со свёрнутой главой (Проблемы4 п.8): не пропадают,
  // а рисуются пунктиром до плашки свёрнутой главы — иначе блоки соседней
  // главы «левитируют» без входящих стрелок
  const collapsedLinks=[];
  for(let i=0;i<S.connections.length;i++){
    const conn=S.connections[i];
    const fr=getNode(conn.from),to=getNode(conn.to);
    if(!fr||!to)continue;
    const frCol=S.collapsedChapters.has(fr.chapter),toCol=S.collapsedChapters.has(to.chapter);
    if(frCol&&toCol)continue; // обе главы свёрнуты — рисовать некуда
    if(frCol||toCol){collapsedLinks.push({conn,fr,to,frCol});continue;}
    const pair=`${conn.from}-${conn.to}`;
    let arr=pairMap.get(pair);
    if(!arr){arr=[];pairMap.set(pair,arr);}
    arr.push(conn);}
  if(collapsedLinks.length){
    // Центр свёрнутой главы = центр её плашки (bbox узлов главы, как в renderChapterFrames)
    const chCenter=new Map();
    const centerOf=ch=>{
      if(chCenter.has(ch))return chCenter.get(ch);
      let mi=Infinity,mx=-Infinity,miY=Infinity,mxY=-Infinity;
      S.nodes.forEach(n=>{
        if(n.chapter!==ch)return;
        if(n.x<mi)mi=n.x;if(n.x+n.width>mx)mx=n.x+n.width;
        if(n.y<miY)miY=n.y;if(n.y+n.height>mxY)mxY=n.y+n.height;});
      const c={x:(mi+mx)/2,y:(miY+mxY)/2};
      chCenter.set(ch,c);
      return c;};
    // Одна пунктирная стрелка на пару «свёрнутая глава ↔ блок» (без дублей)
    const seen=new Set();
    collapsedLinks.forEach(({conn,fr,to,frCol})=>{
      const visible=frCol?to:fr;
      const collapsedCh=frCol?fr.chapter:to.chapter;
      const key=collapsedCh+'→'+visible.id+'→'+frCol;
      if(seen.has(key))return;
      seen.add(key);
      const c=centerOf(collapsedCh);
      const vx=frCol?visible.x:visible.x+visible.width;
      const vy=visible.y+Math.max(visible.height,46)/2;
      const g=svgEl('g');g.classList.add('connection-group');g.dataset.connId=String(conn.id);
      const d=frCol
        ?`M ${c.x},${c.y}L ${(c.x+vx)/2},${c.y}L ${(c.x+vx)/2},${vy}L ${vx},${vy}`
        :`M ${vx},${vy}L ${(vx+c.x)/2},${vy}L ${(vx+c.x)/2},${c.y}L ${c.x},${c.y}`;
      const p=svgEl('path',{d,stroke:S.isDarkMode?'#6b74a0':'#9aa3c7','stroke-width':'2.5','stroke-dasharray':'8 5','stroke-linejoin':'round',fill:'none','marker-end':'url(#arrow)'});
      g.appendChild(p);
      host.appendChild(g);});}
  const uniqueXs=[...new Set(S.nodes.map(n=>n.x))].sort((a,b)=>a-b);
  const colIndex=x=>{
    let best=0,bestD=Infinity;
    for(let i=0;i<uniqueXs.length;i++){const d=Math.abs(uniqueXs[i]-x);if(d<bestD){bestD=d;best=i;}}
    return best;};
  const allBundles=[];
  pairMap.forEach((conns)=>{
    const from=getNode(conns[0].from),to=getNode(conns[0].to);
    const sx0=from.x+from.width,sy0=from.y+46+(from.height-46)/2,ex0=to.x,ey0=to.y+46+(to.height-46)/2;
    const fromCol=colIndex(from.x),toCol=colIndex(to.x);
    const isBackwards=toCol<=fromCol;
    const isAdjacent=!isBackwards &&(toCol===fromCol+1);
    const isCustomOrSkipping=!isAdjacent;
    const connData=conns.map(conn=>{
      const m=estimateConnUiMetrics(conn);
      return{conn,topOffset:m.topOffset,bottomOffset:m.bottomOffset,uiHeight:m.uiHeight,validEffs:m.validEffs,groupedStats:m.groupedStats,uiWidth:m.uiWidth,rowY:0};});
    allBundles.push({conns,from,to,sx0,sy0,ex0,ey0,connData,isCustomOrSkipping,isBackwards,fromCol,toCol,lane:0});});
  const STACK_GAP=20;
  // Высота элемента стека — с учётом topOffset (чип требований поднимает верх, П6 v3 п.1)
  const layoutH=d=>d.bottomOffset-d.topOffset;
  allBundles.forEach(bundle=>{
    const{sy0,ey0,connData}=bundle;
    connData.forEach(d=>{d.sy=sy0;d.ey=ey0;});
    const base=(sy0+ey0)/2;
    bundle._idealMid=base;
    const tot=connData.reduce((s,d)=>s+layoutH(d),0)+STACK_GAP*Math.max(0,connData.length-1);
    if(connData.length===1){connData[0].rowY=base;connData[0]._relY=0;return;}
    let cur=base-tot/2;
    connData.forEach(d=>{
      d.rowY=cur-d.topOffset;
      d._relY=d.rowY-base;
      cur+=layoutH(d)+STACK_GAP;});
    const base0=connData[0].rowY;
    connData.forEach(d=>{d._relY=d.rowY-base0;});});
  const fromGroups=new Map();
  allBundles.forEach(b=>{
    const k=b.from.id;if(!fromGroups.has(k))fromGroups.set(k,[]);fromGroups.get(k).push(b);});
  fromGroups.forEach(bundles=>{
    bundles.sort((a,b)=>{
      const dy=(a.ey0)-(b.ey0);if(Math.abs(dy)>1)return dy;
      return (a.to.id||0)-(b.to.id||0);});
    const n=bundles.length;
    // Веер выходов (Проблемы6 кр.1,4): точки выхода распределяются по правой
    // грани блока-источника, шаг сжимается так, чтобы даже 10+ стрелок остались
    // в пределах высоты блока и не сливались в одну точку
    const fh=Math.max(bundles[0].from.height||100,60);
    const exitStep=n>1?Math.min(14,Math.max(7,(fh-28)/n)):0;
    bundles.forEach((b,i)=>{
      b.lane=i;
      b._nFrom=n;
      b.leaveYOff=n>1?(i-(n-1)/2)*exitStep:0;});
    for(let i=1;i<bundles.length;i++){
      const prev=bundles[i-1],cur=bundles[i];
      if(!prev.isCustomOrSkipping||!cur.isCustomOrSkipping)continue;
      if(prev.to.id===cur.to.id)continue;
      const pl=prev.connData[prev.connData.length-1];
      const pb=(pl.rowY+pl.bottomOffset)+STACK_GAP;
      const cf=cur.connData[0];
      const cfTop=cf.rowY+cf.topOffset;
      if(cfTop<pb){
        const sh=Math.min(pb-cfTop,48);
        cur.connData.forEach(d=>d.rowY+=sh);}}});
  const toGroups=new Map();
  allBundles.forEach(b=>{
    const k=b.to.id;if(!toGroups.has(k))toGroups.set(k,[]);toGroups.get(k).push(b);});
  toGroups.forEach(bundles=>{
    bundles.sort((a,b)=>{
      const dy=(a.sy0)-(b.sy0);if(Math.abs(dy)>1)return dy;
      return (a.from.id||0)-(b.from.id||0);});
    const n=bundles.length;
    // Веер входов (кр.2): все стрелки входят в ЛЕВУЮ грань, распределяясь по её
    // высоте — при множестве входящих с разных сторон точки входа различимы
    const th=Math.max(bundles[0].to.height||100,60);
    const enterStep=n>1?Math.min(14,Math.max(7,(th-28)/n)):0;
    bundles.forEach((b,i)=>{
      b._toLane=i;
      b.enterYOff=n>1?(i-(n-1)/2)*enterStep:0;});});
  const UI_PAD=16;
  allBundles.forEach(b=>{
    b.connData.forEach(d=>{d._sx=b.sx0;d._ex=b.ex0;d._fromId=b.from.id;d._toId=b.to.id;});});
  const getUiBox=d=>({
    x0:(d._sx+d._ex)/2-d.uiWidth/2-UI_PAD,
    x1:(d._sx+d._ex)/2+d.uiWidth/2+UI_PAD,
    y0:d.rowY+d.topOffset-UI_PAD,
    y1:d.rowY+d.bottomOffset+UI_PAD  });
  const getBundleBox=b=>{
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    b.connData.forEach(d=>{
      const box=getUiBox(d);
      x0=Math.min(x0,box.x0);x1=Math.max(x1,box.x1);
      y0=Math.min(y0,box.y0);y1=Math.max(y1,box.y1);});
    return{x0,x1,y0,y1};};
  const boxesOverlap=(a,b)=>a.x0<b.x1&&a.x1>b.x0&&a.y0<b.y1&&a.y1>b.y0;
  const shiftBundle=(b,dy)=>{b.connData.forEach(d=>{d.rowY+=dy;});};
  const reLockRel=b=>{
    if(b.connData.length<=1)return;
    const base=b.connData[0].rowY-b.connData[0]._relY;
    b.connData.forEach(d=>{d.rowY=base+d._relY;});};
  allBundles.forEach(b=>{
    if(b.isCustomOrSkipping)return;
    const curMid=(Math.min(...b.connData.map(d=>d.rowY+d.topOffset))+Math.max(...b.connData.map(d=>d.rowY+d.bottomOffset)))/2;
    const dy=b._idealMid-curMid;
    if(Math.abs(dy)>0.5){shiftBundle(b,dy);reLockRel(b);}});
  // Проблемы9.2 п.1: стопки РАЗНЫХ пар от одного источника (31→33 и 31→34 на last3)
  // перемежались — разводка выше работает только для custom/skipping, а обычные
  // (adjacent) пары после центрирования могли лечь друг на друга. Разводим их
  // здесь, ПОСЛЕ центрирования (иначе оно вернёт наложение): сортировка по верху,
  // нижняя стопка сдвигается вниз до чистоты. Порядок сверху-вниз сохраняется.
  {
    const adj=allBundles.filter(b=>!b.isCustomOrSkipping);
    for(let pass=0;pass<4;pass++){
      let moved=false;
      adj.sort((a,b)=>getBundleBox(a).y0-getBundleBox(b).y0);
      for(let i=0;i<adj.length;i++){
        const b=adj[i];
        let box=getBundleBox(b);
        for(let j=0;j<i;j++){
          const ob=getBundleBox(adj[j]);
          if(!boxesOverlap(box,ob))continue;
          const need=ob.y1-box.y0+4;
          if(need>0){shiftBundle(b,need);reLockRel(b);box=getBundleBox(b);moved=true;}}}
      if(!moved)break;}}
  const skipBundles=allBundles.filter(b=>b.isCustomOrSkipping);
  skipBundles.sort((a,b)=>getBundleBox(a).y0-getBundleBox(b).y0);
  for(let pass=0;pass<4;pass++){
    let moved=false;
    skipBundles.sort((a,b)=>getBundleBox(a).y0-getBundleBox(b).y0);
    for(let i=0;i<skipBundles.length;i++){
      const b=skipBundles[i];
      let box=getBundleBox(b);
      const ideal=b._idealMid;
      for(let j=0;j<i;j++){
        const ob=getBundleBox(skipBundles[j]);
        if(!boxesOverlap(box,ob))continue;
        const need=ob.y1-box.y0+4;
        const curMid=(box.y0+box.y1)/2;
        if(need>0&&(curMid+need-ideal)<100){
          shiftBundle(b,need);reLockRel(b);box=getBundleBox(b);moved=true;}}}
    if(!moved)break;}
  const claimedBands=[];
  const claimBand=(x0,x1,y,half)=>{claimedBands.push({x0,x1,y,half});};
  const bandConflicts=(x0,x1,y,half)=>claimedBands.some(b=>{
    if(Math.max(b.x0,x0)>Math.min(b.x1,x1))return false;
    return Math.abs(b.y-y)<b.half+half;});
  const isBandBlocked=(from,to,xMin,xMax,yMid,halfH,checkSource)=>S.nodes.some(n=>{
    if(n.id===to.id)return false;
    if(!checkSource&&n.id===from.id)return false;
    if(n.x+n.width<xMin-10||n.x>xMax+10)return false;
    if(n.y+n.height<yMid-halfH||n.y>yMid+halfH)return false;
    return true;});
  allBundles.forEach(be=>{
    if(be.isCustomOrSkipping)return;
    be._routeMode='adjacent';
    const midX=(be.sx0+be.ex0)/2;
    const forkX=Math.min(be.sx0+30,midX-5),mergeX=Math.max(be.ex0-30,midX+5);
    be.connData.forEach(d=>{
      claimBand(Math.min(forkX,mergeX),Math.max(forkX,mergeX),d.rowY,Math.max(22,layoutH(d)/2+6));});});
  allBundles.forEach(be=>{
    if(!be.isCustomOrSkipping)return;
    const{from,to,sx0,sy0,ex0,ey0,connData,isBackwards}=be;
    const corridorMinX=Math.min(sx0,ex0),corridorMaxX=Math.max(sx0,ex0);
    const stackTop=Math.min(...connData.map(d=>d.rowY+d.topOffset));
    const stackBot=Math.max(...connData.map(d=>d.rowY+d.bottomOffset));
    const stackMid=(stackTop+stackBot)/2;
    const stackHalf=Math.max(28,(stackBot-stackTop)/2+8);
    const midPY=(sy0+ey0)/2;
    const tryPlace=y=>{
      const checkSource=isBackwards||from.x>=to.x;
      if(isBandBlocked(from,to,corridorMinX,corridorMaxX,y,stackHalf,checkSource))return false;
      if(bandConflicts(corridorMinX,corridorMaxX,y,stackHalf))return false;
      return true;};
    let chosen=null,mode='forward';
    if(isBackwards||from.x>=to.x){
      let aboveY=Math.min(from.y,to.y)-50-(be.lane||0)*28;
      let belowY=Math.max(from.y+from.height,to.y+to.height)+50+(be.lane||0)*28;
      let guard=0;
      while(!tryPlace(aboveY)&&guard++<12)aboveY-=36;
      guard=0;
      while(!tryPlace(belowY)&&guard++<12)belowY+=36;
      const aOk=tryPlace(aboveY),bOk=tryPlace(belowY);
      if(aOk&&bOk)chosen=Math.abs(aboveY-midPY)<=Math.abs(belowY-midPY)?aboveY:belowY;
      else if(aOk)chosen=aboveY;
      else if(bOk)chosen=belowY;
      else chosen=belowY;
      mode='bypass';}else {
      if(tryPlace(stackMid)){chosen=stackMid;mode='forward';}
      else {
        for(let step=1;step<=8&&chosen==null;step++){
          const up=stackMid-step*36,dn=stackMid+step*36;
          if(tryPlace(up)){chosen=up;mode='forward';break;}
          if(tryPlace(dn)){chosen=dn;mode='forward';break;}}
        if(chosen==null){
          let aboveY=Math.min(from.y,to.y)-50-(be.lane||0)*28;
          let guard=0;
          while(!tryPlace(aboveY)&&guard++<10)aboveY-=36;
          if(tryPlace(aboveY)){chosen=aboveY;mode='bypass';}
          else {
            let belowY=Math.max(from.y+from.height,to.y+to.height)+50+(be.lane||0)*28;
            guard=0;
            while(!tryPlace(belowY)&&guard++<10)belowY+=36;
            chosen=belowY;mode='bypass';}}}}
    let _best=chosen,_bestD=Math.abs(chosen-midPY);
    for(let _t=0;_t<=260;_t+=12){
      const _up=midPY-_t,_dn=midPY+_t;
      if(tryPlace(_up)&&_t<_bestD){_best=_up;_bestD=_t;}
      if(tryPlace(_dn)&&_t<_bestD){_best=_dn;_bestD=_t;}}
    chosen=_best;
    claimBand(corridorMinX,corridorMaxX,chosen,stackHalf);
    const dy=chosen-stackMid;
    if(Math.abs(dy)>0.5)connData.forEach(d=>{d.rowY+=dy;});
    reLockRel(be);
    be._routeMode=mode;
    be._bypassY=chosen;});
  const skipToTarget=new Map();
  allBundles.forEach(be=>{
    if(!be.isCustomOrSkipping)return;
    const tid=be.to.id;
    if(!skipToTarget.has(tid))skipToTarget.set(tid,[]);
    skipToTarget.get(tid).push(be);});
  skipToTarget.forEach(bundles=>{
    if(bundles.length<2)return;
    const sorted=[...bundles].sort((a,b)=>a.connData[0].rowY-b.connData[0].rowY);
    const MIN_SEP=44;
    let prevBot=-Infinity;
    sorted.forEach((be,i)=>{
      const top=be.connData[0].rowY+be.connData[0].topOffset;
      if(i>0&&top<prevBot+MIN_SEP){
        const dy=(prevBot+MIN_SEP)-top;
        be.connData.forEach(d=>{d.rowY+=dy;});
        reLockRel(be);}
      const bot=be.connData[0].rowY+be.connData[0].bottomOffset;
      if(bot>prevBot)prevBot=bot;});});
  const PARALLEL_SEP=16;
  allBundles.forEach(be=>{
    const{from,to,sx0,sy0,ex0,ey0,connData,isCustomOrSkipping}=be;
    const midX=(sx0+ex0)/2;
    const leaveYOff=be.leaveYOff||0;
    const enterYOff=be.enterYOff||0;
    const tipY=ey0+enterYOff;
    const nEdges=connData.length;
    const extraSpan=nEdges>2?Math.min((nEdges-2)*14,50):0;
    const approachX=Math.min(ex0-36-extraSpan,midX+(ex0-midX)*0.55);
    const forkX=Math.min(sx0+30+extraSpan,midX-5-extraSpan);
    const mergeX=Math.max(approachX-8,midX+5);
    connData.forEach((data,ci)=>{
      const{conn,validEffs,groupedStats,rowY}=data;
      // Параллельные связи одной пары (П6 v2): общий ствол — выходят из ОДНОЙ точки
      // источника и входят в ОДНУ точку цели; расходятся только в середине,
      // на вертикалях fork/merge (multiOff), где у каждой своя плашка
      const sy=sy0+leaveYOff;
      const tipYi=tipY;
      const multiOff=nEdges>1?(ci-(nEdges-1)/2)*PARALLEL_SEP:0;
      const laneOff=(be.lane||0)*Math.max(10,PARALLEL_SEP*0.75);
      let pathD,alX=midX,alY=rowY,edgeFork=forkX,edgeApproach=mergeX,extraPathX=[];
      if(isCustomOrSkipping){
        const baseCf=sx0+50,baseCm=ex0-50;
        let uox=multiOff+laneOff;
        const gapSpan=Math.abs(ex0-sx0);
        const maxRight=Math.max(20,gapSpan*0.3);
        if(uox>maxRight)uox=maxRight;
        if(uox<-maxRight)uox=-maxRight;
        let cfX=Math.max(sx0+5,baseCf+uox);
        let cmX=Math.min(ex0-5,baseCm+uox);
        alY=rowY;
        // П6 v2 (сценарий 9.2): вертикальные сегменты обходной стрелки не должны
        // протыкать блоки — сдвигаем стойки в свободный коридор (источник — вправо,
        // цель — влево), с жёстким лимитом попыток
        const vClear=(x,y1,y2)=>{
          const lo=Math.min(y1,y2)-4,hi=Math.max(y1,y2)+4;
          for(let ni=0;ni<S.nodes.length;ni++){
            const n=S.nodes[ni];
            if(n.id===from.id||n.id===to.id)continue;
            if(x<n.x-6||x>n.x+n.width+6)continue;
            if(n.y+n.height<lo||n.y>hi)continue;
            return false;}
          return true;};
        let g1=0;
        while(!vClear(cfX,sy,alY)&&g1++<10)cfX+=26;
        let g2=0;
        while(!vClear(cmX,alY,tipYi)&&g2++<10)cmX-=26;
        cfX=Math.max(sx0+5,cfX);
        edgeFork=cfX;edgeApproach=cmX;extraPathX=[cfX,cmX];
        alX=(cfX+cmX)/2;
        pathD=`M ${sx0},${sy}L ${cfX},${sy}L ${cfX},${alY}L ${cmX},${alY}L ${cmX},${tipYi}L ${ex0},${tipYi}`;}else {
        const sibOff=(be.lane||0)*10;
        const fx=Math.max(sx0+5,forkX+multiOff+sibOff);
        const ax=Math.min(ex0-5,approachX+multiOff-sibOff);
        edgeFork=fx;edgeApproach=ax;extraPathX=[fx,ax];
        alX=midX+multiOff;alY=rowY;
        pathD=`M ${sx0},${sy}L ${fx},${sy}L ${fx},${rowY}L ${ax},${rowY}L ${ax},${tipYi}L ${ex0},${tipYi}`;}
      const connGroup=svgEl('g');connGroup.classList.add('connection-group');connGroup.dataset.connId=String(conn.id);
      // Межглавная связь (Проблемы4 п.7): пунктир — стрелка «делится» на границе глав,
      // а рамки глав она не растягивает (см. фильтр в _connUIBounds ниже)
      const isCross=from.chapter!==to.chapter;
      connGroup.dataset.cross=isCross?'1':'0';
      const path=svgEl('path',{d:pathD,stroke:S.isDarkMode?'#888':'#555','stroke-width':'3','stroke-linejoin':'round',fill:'none','marker-end':'url(#arrow)'});
      if(isCross)path.setAttribute('stroke-dasharray','10 6');
      connGroup.appendChild(path);
      if(!(to.isSpoiler&&!S.allSpoilersVisible)){
        const uiGroup=svgEl('g');uiGroup.classList.add('conn-ui-group');uiGroup.dataset.connId=String(conn.id);
        uiGroup.style.cursor='pointer';uiGroup.style.pointerEvents='auto';
        let rW=Math.max(measureText(conn.label1,'bold 13px "Segoe UI",Arial,sans-serif'),80)+40;
        let reqText='';
        if(S.allReqsVisible&&conn.requirements&&conn.requirements.length>0){
          // Пробелы вокруг знака и после «Требования:» (П6 v3 п.2, полное слово — Проблемы9.2 п.2);
          // формат — formatRequirements (П3)
          reqText='[Требования: '+formatRequirements(conn.requirements)+']';
          rW=Math.max(rW,measureText(reqText,'bold 11px "Segoe UI",Arial,sans-serif')+20);}
        const gapLeft=isCustomOrSkipping?Math.min(edgeFork,ex0-30):edgeFork;
        const gapRight=isCustomOrSkipping?Math.max(edgeApproach,sx0+30):edgeApproach;
        const minPad=Math.max(14,rW*0.08);
        let lx=alX-rW/2;
        if(gapRight-gapLeft>rW+minPad*2){
          lx=Math.max(gapLeft+minPad,Math.min(lx,gapRight-rW-minPad));}else {
          lx=Math.max(gapLeft+minPad,gapLeft+(gapRight-gapLeft-rW)/2);}
        if(reqText){
          // П6 v2/v3: требования — чип с фоном, поднят над плашкой варианта
          // с зазором 12px (alY-52..-32 при верхе плашки alY-18) — ничего не касается
          const reqW=measureText(reqText,'600 11px "Segoe UI",Arial,sans-serif')+20;
          const reqX=lx+rW/2;
          const reqBg=svgEl('rect',{x:reqX-reqW/2,y:alY-52,width:reqW,height:'20',rx:'10',
            fill:S.isDarkMode?'rgba(217,43,58,.16)':'rgba(217,43,58,.09)',
            stroke:S.isDarkMode?'rgba(233,90,103,.55)':'rgba(217,43,58,.45)','stroke-width':'1'});
          uiGroup.appendChild(reqBg);
          const reqEl=svgEl('text',{x:reqX,y:alY-38,'text-anchor':'middle','font-size':'11',
            fill:S.isDarkMode?'#f2909a':'#b81f2d','font-weight':'600'});
          reqEl.textContent=reqText;uiGroup.appendChild(reqEl);}
        const bg=svgEl('rect',{x:lx,y:alY-18,width:rW,height:'36',rx:'6',fill:S.isDarkMode?'#1e2440':'#ffffff',stroke:S.isDarkMode?'#3d4570':'#999','stroke-width':'1.5'});
        uiGroup.appendChild(bg);
        const t1=svgEl('text',{x:lx+rW/2-14,y:alY+4,'text-anchor':'middle','font-weight':'bold',fill:S.isDarkMode?'#f2f0e9':'#141931','font-size':'13'});
        t1.textContent=conn.label1;uiGroup.appendChild(t1);
        const btnG=svgEl('g');btnG.classList.add('conn-stats-btn');
        btnG.setAttribute('transform',`translate(${lx+rW-28},${alY-12})`);
        btnG.onclick=e=>{e.stopPropagation();conn.showStats=!conn.showStats;autoLayout();};
        const btnR=svgEl('rect',{width:'24',height:'24',rx:'4'});
        const btnT=svgEl('text',{x:'12',y:'16','text-anchor':'middle'});btnT.textContent='📊';
        btnG.appendChild(btnR);btnG.appendChild(btnT);uiGroup.appendChild(btnG);
        let maxW=rW;
        if((conn.showStats||S.showAllStats)&&validEffs.length>0){
          const statGrp=svgEl('g');
          let sY=alY+22;maxW=Math.max(rW,180);
          const sBox=svgEl('rect',{x:lx,y:sY,rx:'6',fill:S.isDarkMode?'#1e2440':'#ffffff',stroke:S.isDarkMode?'#3d4570':'#999','stroke-width':'1.5'});
          statGrp.appendChild(sBox);sY+=16;
          Object.keys(groupedStats).forEach(cat=>{
            const catL=svgEl('text',{x:lx+10,y:sY,'font-size':'11','font-weight':'bold',fill:S.isDarkMode?'#6b74a0':'#9aa3c7'});
            catL.textContent=cat.toUpperCase();statGrp.appendChild(catL);sY+=16;
            groupedStats[cat].forEach(eff=>{
              const ht=eff.text&&eff.text.trim()!=='';
              const hn=eff.value!==undefined&&eff.value!==null&&eff.value!==''&&eff.value!==0;
              if(ht){
                const ls=`${eff.stat}: ${eff.text}`;
                const t=svgEl('text',{x:lx+15,y:sY,'font-size':'12',fill:S.isDarkMode?'#fcd34d':'#d97706'});
                t.textContent=ls;statGrp.appendChild(t);maxW=Math.max(maxW,ls.length*7+30);sY+=16;}
              if(hn){
                const ns=`${eff.stat}: ${(eff.value>0?'+':'')+eff.value}`;
                const col=eff.value>0?'#6ee73a':(eff.value<0?'#f2707e':(S.isDarkMode?'#e3e6f0':'#2e3556'));
                const t2=svgEl('text',{x:lx+15,y:sY,'font-size':'12',fill:col});
                t2.textContent=ns;statGrp.appendChild(t2);maxW=Math.max(maxW,ns.length*7+30);sY+=16;}
              if(!ht&&!hn){
                const ls=`${eff.stat}: —`;
                const t=svgEl('text',{x:lx+15,y:sY,'font-size':'12',fill:S.isDarkMode?'#6b74a0':'#9aa3c7'});
                t.textContent=ls;statGrp.appendChild(t);maxW=Math.max(maxW,ls.length*7+30);sY+=16;}});
            sY+=4;});
          sBox.setAttribute('width',maxW);sBox.setAttribute('height',sY-(alY+22));
          if(maxW>rW){
            let nlx=alX-maxW/2;
            const stMinPad=Math.max(12,maxW*0.06);
            if(gapRight-gapLeft>maxW+stMinPad*2)nlx=Math.max(gapLeft+stMinPad,Math.min(nlx,gapRight-maxW-stMinPad));
            else nlx=Math.max(gapLeft+stMinPad,gapLeft+(gapRight-gapLeft-maxW)/2);
            sBox.setAttribute('x',nlx);bg.setAttribute('x',nlx);bg.setAttribute('width',maxW);
            btnG.setAttribute('transform',`translate(${nlx+maxW-28},${alY-12})`);
            t1.setAttribute('x',nlx+maxW/2-14);
            lx=nlx;}
          uiGroup.appendChild(statGrp);}
        uiHost.push(uiGroup);
        // Границы рамки главы: межглавная связь не должна растягивать рамку
        // источника до чужого блока (Проблемы4 п.7) — её подпись и путь
        // в рамку не включаются, главы чётко разграничены
        if(!isCross){
        const chapter=(from.chapter);
        const uiMinX=lx-5,uiMaxX=lx+(maxW>rW?maxW:rW)+5;
        let uiMinY=alY-40,uiMaxY=alY+40;
        if((conn.showStats||S.showAllStats)&&validEffs.length>0){
          let sYEst=alY+22;
          Object.keys(groupedStats).forEach(cat=>{
            sYEst+=20;
            groupedStats[cat].forEach(e=>{
              const ht=e.text&&e.text.trim()!=='',hn=e.value!==undefined&&e.value!==null&&e.value!==''&&e.value!==0;
              if(ht)sYEst+=16;if(hn)sYEst+=16;if(!ht&&!hn)sYEst+=16;});});
          uiMaxY=Math.max(uiMaxY,sYEst+10);}
        S._connUIBounds.push({chapter,minX:uiMinX,maxX:uiMaxX,minY:uiMinY,maxY:uiMaxY});}}
      if(!isCross){
        const chapter=(from.chapter);
        const pathYs=[sy,ey0,alY];
        const pathXs=[sx0,ex0,alX,...extraPathX];
        S._connUIBounds.push({
          chapter,
          minX:Math.min(...pathXs)-5,
          maxX:Math.max(...pathXs)+5,
          minY:Math.min(...pathYs)-50,
          maxY:Math.max(...pathYs)+50        });}
      host.appendChild(connGroup);});});}

function renderNodes(allCh,frag,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm){
  const host=frag||viewport;
  S.nodes.forEach(node=>{
    if(S.collapsedChapters.has(node.chapter))return;
    const clr=getChapterColorsByIndex(node.chapter,allCh);
    const g=svgEl('g');g.classList.add('node-group');g.dataset.nodeId=node.id;
    g.setAttribute('transform',`translate(${node.x},${node.y})`);
    const rect=svgEl('rect',{width:node.width,height:node.height,rx:'10'});
    rect.classList.add('node-rect');
    const curPal=getPaletteForTheme(S.isDarkMode?'dark':'light');
    const defPal=S.isDarkMode?DEFAULT_PALETTE_DARK:DEFAULT_PALETTE_LIGHT;
    const chPal=getChapterNodePalette(node.chapter);
    const rc=(key,fallback)=>_resolveNodeColor(node,key,fallback);
    const palNodeBg  =rc('nodeBg',    S.isDarkMode?'#1e2440':'#ffffff');
    const chPalStroke=chPal.nodeStroke&&chPal.nodeStroke!==''?chPal.nodeStroke:null;
    const themePalStroke=(()=>{const v=curPal.nodeStroke;return v&&v!==''?v:null;})();
    const finalNodeBg  =palNodeBg;
    const finalNodeStroke=chPalStroke||themePalStroke||clr.nodeBorder;
    const palImpBg   =rc('nodeImportantBg',   S.isDarkMode?'#5c4610':'#fffde7');
    const palImpStr  =rc('nodeImportantStroke','#f59e0b');
    const palAchBg   =rc('nodeAchBg',   S.isDarkMode?'#2d2a1a':'#fef3c7');
    const palAchStr  =rc('nodeAchStroke',S.isDarkMode?'#92400e':'#f59e0b');
    const palTxtId   =rc('txtNodeId',   S.isDarkMode?'#9aa3c7':'#6b74a0');
    const palTxtTitle=rc('txtNodeTitle',S.isDarkMode?'#f2f0e9':'#151a31');
    const palTxtDesc =rc('txtNodeDesc',S.isDarkMode?'#9aa3c7':'#3d4570');
    const palTxtAch  =rc('txtNodeAch',  S.isDarkMode?'#fcd34d':'#92400e');
    if(node.isSpoiler&&!S.allSpoilersVisible)rect.setAttribute('fill',S.isDarkMode?'#1a1f2e':'#f0f4ff'),rect.setAttribute('stroke',S.isDarkMode?'#4a5568':'#93c5fd'),rect.setAttribute('stroke-width','2'),rect.setAttribute('stroke-dasharray','5 3');
    else if(node.isImportant)rect.setAttribute('fill',palImpBg),rect.setAttribute('stroke',palImpStr),rect.setAttribute('stroke-width','2.5');
    else rect.setAttribute('fill',finalNodeBg),rect.setAttribute('stroke',finalNodeStroke),rect.setAttribute('stroke-width','2.5');
    g.appendChild(rect);
    if(S.allReqsVisible&&node.requirements&&node.requirements.length>0){
      // Чип требований блока (П6 v3) — как у связей: плашка с фоном под блоком
      const reqStr='[Требования: '+formatRequirements(node.requirements)+']';
      const reqW=measureText(reqStr,'600 11px "Segoe UI",Arial,sans-serif')+20;
      const reqBg=svgEl('rect',{x:node.width/2-reqW/2,y:String(node.height+6),width:reqW,height:'20',rx:'10',
        fill:S.isDarkMode?'rgba(217,43,58,.16)':'rgba(217,43,58,.09)',
        stroke:S.isDarkMode?'rgba(233,90,103,.55)':'rgba(217,43,58,.45)','stroke-width':'1'});
      g.appendChild(reqBg);
      const reqL=svgEl('text',{x:node.width/2,y:String(node.height+20),'text-anchor':'middle','font-size':'11',
        fill:S.isDarkMode?'#f2909a':'#b81f2d','font-weight':'600'});
      reqL.textContent=reqStr;
      g.appendChild(reqL);}
    if(!S.uiHideTop){
      const idLabel=svgEl('text',{x:'14',y:'24','font-size':'12','font-weight':'bold',fill:palTxtId});
      idLabel.classList.add('node-id-label');
      if(!S.uiHideId)idLabel.textContent=`ID:${node.id}`;
      g.appendChild(idLabel);
      const line=svgEl('line',{x1:'2',y1:'36',x2:node.width-2,y2:'36',stroke:S.isDarkMode?'#2e3556':'#e3e6f0','stroke-width':'1.5'});
      g.appendChild(line);
      if(!S.uiHideBtns){
        const btnData=[
          {text:node.showDescription?'↑':'↓',cls:'btn-desc',palKey:'btnDescBg',x:230,click:()=>{node.showDescription=!node.showDescription;autoLayout();commitHistory(node.showDescription?'Показать описание':'Скрыть описание');}},
          {text:'+',cls:'btn-add',palKey:'btnAddBg',x:202,click:()=>createChildNode(node)},
          {text:'🔗',cls:'btn-link',palKey:'btnLinkBg',x:174,click:()=>connectById(node)},
          {text:'★',cls:'btn-star'+(node.isImportant?' active':''),palKey:'btnImportantBg',x:146,click:()=>{node.isImportant=!node.isImportant;S.fx.render();commitHistory(node.isImportant?'Важный блок':'Снять важность');}},
          {text:node.isSpoiler?'🙈':'👁',cls:'btn-spoiler'+(node.isSpoiler?' active':''),palKey:'btnSpoilerBg',x:118,click:()=>{node.isSpoiler=!node.isSpoiler;autoLayout();commitHistory(node.isSpoiler?'Спойлер':'Снять спойлер');}}];
        if(node.id!==S.nodes[0].id)btnData.unshift({text:'✕',cls:'btn-del',palKey:'btnDeleteBg',x:258,click:()=>deleteNodeConfirm(node)});
        const btnPalKeyMap={
          'btn-desc':'btnDescBg','btn-add':'btnAddBg','btn-link':'btnLinkBg',
          'btn-star':'btnImportantBg','btn-spoiler':'btnSpoilerBg','btn-del':'btnDeleteBg',        };
        btnData.forEach(b=>{
          const bg=svgEl('g');bg.classList.add('node-icon-btn',...b.cls.split(' '));
          bg.onclick=e=>{e.stopPropagation();b.click();};
          const br=svgEl('rect',{x:b.x,y:'8',width:'24',height:'22',rx:'4'});
          const baseKey=b.cls.split(' ')[0];
          const palKey=btnPalKeyMap[baseKey];
          if(palKey){
            const fillColor=_resolveNodeColor(node,palKey,null);
            br.style.fill=fillColor||'';}
          const bt=svgEl('text',{x:b.x+12,y:'24','text-anchor':'middle','font-size':['🔗','★','☆','👁','🙈'].includes(b.text)?'12':'14'});
          if(baseKey==='btn-star'&&node.isImportant){
            const activeFill=_resolveNodeColor(node,'btnImportantActiveBg','#f59e0b');
            br.style.fill=activeFill;
            br.style.stroke='#d97706';
            bt.style.fill='#fff';}
          bt.textContent=b.text;bg.appendChild(br);bg.appendChild(bt);g.appendChild(bg);});}}
    let textY=60;
    if(node.isSpoiler&&!S.allSpoilersVisible){
      const sl=svgEl('text',{x:'16',y:String(textY),'font-size':'13','font-weight':'bold',fill:S.isDarkMode?'#6b74a0':'#9aa3c7'});
      sl.textContent=t('spoilerHidden');g.appendChild(sl);}else {
      // Защита: рендер до первого autoLayout (не успел посчитать строки) не должен падать
      (node.titleLines||getWrappedLines(node.title,34)).forEach(lt=>{
        const t=svgEl('text',{x:'16',y:String(textY),'font-size':'15.5','font-weight':'bold',fill:palTxtTitle});
        t.textContent=lt;g.appendChild(t);textY+=20;});
      (node.chapterLines||getWrappedLines(node.chapter,36)).forEach(lt=>{
        const ch=svgEl('text',{x:'16',y:String(textY),'font-weight':'bold','font-size':'11.5',fill:clr.nodeBorder});
        ch.textContent=lt;g.appendChild(ch);textY+=16;});
      textY+=4;
      if(node.showDescription&&(node.descLines||[]).length>0){
        textY+=5;
        node.descLines.forEach(lt=>{
          const d=svgEl('text',{x:'16',y:String(textY),'font-size':'13',fill:palTxtDesc});
          d.textContent=lt;g.appendChild(d);textY+=16;});}
      // Подключаемые поля узла (этап 5.4): достижения и будущие типы данных
      textY=renderFieldsOnCanvas(g,node,textY,{svgEl,achBg:palAchBg,achStroke:palAchStr,txtAch:palTxtAch});}
    host.appendChild(g);});}

export function _resetHighlightVisuals(){
  // Снять затемнение фокусировки: focus-dimmed даёт pointer-events:none,
  // без этого блоки остаются некликабельными после сброса подсветки (Проблемы2 п.1)
  viewport.querySelectorAll('.focus-dimmed').forEach(g=>{g.classList.remove('focus-dimmed');g.style.opacity='';});
  viewport.querySelectorAll('g.node-group,.connection-group,.conn-ui-group').forEach(g=>{if(g.style.opacity!=='')g.style.opacity='';});
  S.nodes.forEach(n=>{
    const g=viewport.querySelector(`g.node-group[data-node-id="${n.id}"]`);
    if(!g)return;
    const r=g.querySelector('.node-rect');
    if(!r)return;
    const chClr=getChapterColorsByIndex(n.chapter,[...new Set(S.nodes.map(nd=>nd.chapter))]);
    const curPal=getPaletteForTheme(S.isDarkMode?'dark':'light');
    const chPal=getChapterNodePalette(n.chapter);
    const rc=(key,fallback)=>_resolveNodeColor(n,key,fallback);
    const palNodeBg=rc('nodeBg',S.isDarkMode?'#1e2440':'#ffffff');
    const chPalStroke=chPal.nodeStroke&&chPal.nodeStroke!==''?chPal.nodeStroke:null;
    const themePalStroke=(()=>{const v=curPal.nodeStroke;return v&&v!==''?v:null;})();
    const finalNodeStroke=chPalStroke||themePalStroke||chClr.nodeBorder;
    const palImpBg=rc('nodeImportantBg',S.isDarkMode?'#5c4610':'#fffde7');
    const palImpStr=rc('nodeImportantStroke','#f59e0b');
    if(n.isSpoiler&&!S.allSpoilersVisible){
      r.setAttribute('fill',S.isDarkMode?'#1a1f2e':'#f0f4ff');
      r.setAttribute('stroke',S.isDarkMode?'#4a5568':'#93c5fd');
      r.setAttribute('stroke-width','2');
      r.setAttribute('stroke-dasharray','5 3');}
    else if(n.isImportant){
      r.setAttribute('fill',palImpBg);
      r.setAttribute('stroke',palImpStr);
      r.setAttribute('stroke-width','2.5');
      r.removeAttribute('stroke-dasharray');}
    else {
      r.setAttribute('fill',palNodeBg);
      r.setAttribute('stroke',finalNodeStroke);
      r.setAttribute('stroke-width','2.5');
      r.removeAttribute('stroke-dasharray');}});
  S.connections.forEach(c=>{
    const cg=viewport.querySelector(`.connection-group[data-conn-id="${CSS.escape(String(c.id))}"]`);
    if(cg){
      const path=cg.querySelector('path');
      if(path){
        path.setAttribute('stroke',S.isDarkMode?'#888':'#555');
        path.setAttribute('stroke-width','3');}}});}
