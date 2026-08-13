// src/core/canvas.js — переиспользуемая механика канваса (этап 2.2):
// pan/zoom мышью, координатные преобразования миникарты, экспорт SVG-области
// в PNG/JPEG. О предметной области не знает: работает с прямоугольниками,
// трансформом {x, y, scale} и переданными DOM-элементами.

export const CANVAS_MIN_SCALE = 0.05;
export const CANVAS_MAX_SCALE = 6;
export const CANVAS_SCALE_STEP = 0.05;
export const CANVAS_CONTROL_SCALE_STEP = 0.25;
export const CANVAS_ZOOM_IN_FACTOR = 1.12;
export const CANVAS_ZOOM_OUT_FACTOR = 0.88;

/** Единое ограничение масштаба для wheel, мини-карты и UI-контролов. */
export function clampCanvasScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.max(CANVAS_MIN_SCALE, Math.min(CANVAS_MAX_SCALE, n));
}

/** Следующий дискретный zoom для кнопок «+»/«−» через общие границы. */
export function stepCanvasScale(value, direction, step = CANVAS_CONTROL_SCALE_STEP) {
  const dir = Number(direction) < 0 ? -1 : 1;
  return clampCanvasScale(clampCanvasScale(value) + dir * Math.max(0, Number(step) || 0));
}

/**
 * Панорамирование pointer-жестом + зум колесом к точке под курсором.
 * Нажатие начинает только отслеживание: настоящий pan включается после
 * превышения dragThreshold в экранных пикселях. Это позволяет вызывающему
 * коду отличить обычный клик по фону от перетаскивания без предметных знаний.
 * @param {{
 *   element: HTMLElement,
 *   get: () => {x:number, y:number, scale:number},
 *   set: (t: {x:number, y:number, scale:number}) => void,
 *   minScale?: number, maxScale?: number,
 *   zoomInFactor?: number, zoomOutFactor?: number,
 *   dragThreshold?: number,
 *   shouldStartPan?: (e: PointerEvent) => boolean,
 *   onPanStart?: (e: PointerEvent) => void,
 *   onPanEnd?: (e: PointerEvent) => void,
 *   onTap?: (e: PointerEvent) => void,
 *   onChange?: () => void,
 * }} opts
 */
export function attachPanZoom(opts) {
  const el = opts.element;
  const minScale = opts.minScale ?? CANVAS_MIN_SCALE, maxScale = opts.maxScale ?? CANVAS_MAX_SCALE;
  const zin = opts.zoomInFactor ?? CANVAS_ZOOM_IN_FACTOR, zout = opts.zoomOutFactor ?? CANVAS_ZOOM_OUT_FACTOR;
  const dragThreshold = Math.max(0, opts.dragThreshold ?? 6);
  let tracking = false, panning = false, pointerId = null;
  let startX = 0, startY = 0, lastX = 0, lastY = 0;

  const finishPointer = (e, cancelled = false) => {
    if (!tracking || e.pointerId !== pointerId) return;
    const wasPanning = panning;
    tracking = false;
    panning = false;
    pointerId = null;
    el.style.cursor = 'grab';
    try {
      if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
    } catch (_) { /* capture уже снят браузером */ }
    if (wasPanning) {
      if (opts.onPanEnd) opts.onPanEnd(e);
    } else if (!cancelled && opts.onTap) opts.onTap(e);
  };

  el.addEventListener('pointerdown', e => {
    if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (opts.shouldStartPan && !opts.shouldStartPan(e)) return;
    tracking = true;
    panning = false;
    pointerId = e.pointerId;
    startX = lastX = e.clientX;
    startY = lastY = e.clientY;
    try { el.setPointerCapture?.(pointerId); } catch (_) { /* synthetic event/test */ }
    e.preventDefault();
  });
  el.addEventListener('pointermove', e => {
    if (!tracking || e.pointerId !== pointerId) return;
    if (!panning) {
      const distance = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (distance < dragThreshold) return;
      panning = true;
      el.style.cursor = 'grabbing';
      if (opts.onPanStart) opts.onPanStart(e);
    }
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (dx || dy) {
      const t = opts.get();
      opts.set({ x: t.x + dx, y: t.y + dy, scale: t.scale });
      if (opts.onChange) opts.onChange();
    }
    e.preventDefault();
  });
  el.addEventListener('pointerup', e => finishPointer(e));
  el.addEventListener('pointercancel', e => finishPointer(e, true));
  el.addEventListener('lostpointercapture', e => finishPointer(e, true));
  el.addEventListener('wheel', e => {
    e.preventDefault();
    const r = el.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const t = opts.get();
    const ns = Math.max(minScale, Math.min(maxScale, t.scale * (e.deltaY < 0 ? zin : zout)));
    opts.set({ x: mx - (mx - t.x) * (ns / t.scale), y: my - (my - t.y) * (ns / t.scale), scale: ns });
    if (opts.onChange) opts.onChange();
  }, { passive: false });
  return { isPanning: () => panning, isTracking: () => tracking };
}

/**
 * Общий прямоугольник, охватывающий все элементы, с полем pad.
 * @param {Array<{x:number, y:number, width:number, height:number}>} items
 * @param {number} [pad]
 * @returns {{minX:number, minY:number, maxX:number, maxY:number}|null} null, если items пуст
 */
export function computeContentBounds(items, pad = 0) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const it of items) {
    if (it.x < minX) minX = it.x;
    if (it.y < minY) minY = it.y;
    if (it.x + it.width > maxX) maxX = it.x + it.width;
    if (it.y + it.height > maxY) maxY = it.y + it.height;
  }
  if (!isFinite(minX)) return null;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/**
 * Отображение мировых координат в окно миникарты viewW×viewH (вписывание
 * с сохранением пропорций и центрированием) и обратно.
 * @param {{minX:number, minY:number, maxX:number, maxY:number}} bounds
 * @param {number} viewW
 * @param {number} viewH
 */
export function createMiniMapping(bounds, viewW, viewH) {
  const cW = bounds.maxX - bounds.minX, cH = bounds.maxY - bounds.minY;
  const scale = Math.min(viewW / cW, viewH / cH);
  const ox = (viewW - cW * scale) / 2, oy = (viewH - cH * scale) / 2;
  return {
    scale, ox, oy,
    minMiniX: ox, minMiniY: oy,
    maxMiniX: ox + cW * scale, maxMiniY: oy + cH * scale,
    contentWidth: cW * scale, contentHeight: cH * scale,
    toMiniX: x => ox + (x - bounds.minX) * scale,
    toMiniY: y => oy + (y - bounds.minY) * scale,
    toWorldX: mx => (mx - ox) / scale + bounds.minX,
    toWorldY: my => (my - oy) / scale + bounds.minY,
  };
}

/** Мировой прямоугольник, видимый в viewport при текущем pan/zoom. */
export function computeWorldViewport(transform, viewW, viewH) {
  const scale = Math.max(Number(transform.scale) || 1, 1e-9);
  return {
    x: -(Number(transform.x) || 0) / scale,
    y: -(Number(transform.y) || 0) / scale,
    width: Math.max(0, Number(viewW) || 0) / scale,
    height: Math.max(0, Number(viewH) || 0) / scale,
  };
}

/**
 * Прямоугольник viewport в координатах мини-карты. Результат всегда ограничен
 * видимой областью карты, в том числе когда основной viewport больше контента.
 */
export function computeMiniViewportRect(mapping, worldViewport, viewW, viewH, minSize = 4) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const minX = Number.isFinite(mapping.minMiniX) ? mapping.minMiniX : 0;
  const minY = Number.isFinite(mapping.minMiniY) ? mapping.minMiniY : 0;
  const maxX = Number.isFinite(mapping.maxMiniX) ? mapping.maxMiniX : viewW;
  const maxY = Number.isFinite(mapping.maxMiniY) ? mapping.maxMiniY : viewH;
  const x1 = clamp(mapping.toMiniX(worldViewport.x), minX, maxX);
  const y1 = clamp(mapping.toMiniY(worldViewport.y), minY, maxY);
  const x2 = clamp(mapping.toMiniX(worldViewport.x + worldViewport.width), minX, maxX);
  const y2 = clamp(mapping.toMiniY(worldViewport.y + worldViewport.height), minY, maxY);
  let x = Math.min(x1, x2), y = Math.min(y1, y2);
  let width = Math.abs(x2 - x1), height = Math.abs(y2 - y1);
  if (width < minSize) {
    const cx = (x1 + x2) / 2;
    // The mapped content can be thinner than the draggable viewport marker
    // (e.g. a very wide graph in the final 240×160 Minimap). Keep the marker
    // at the requested visual minimum and allow it to extend outside the
    // content band, but never outside the Minimap viewport itself.
    const contentWidth=Math.max(0,maxX-minX);
    width = Math.min(minSize, Math.max(0, Number(viewW) || 0));
    if(contentWidth>=width)x=clamp(cx-width/2,minX,Math.max(minX,maxX-width));
    else x = clamp(cx - width / 2, 0, Math.max(0, viewW - width));
  }
  if (height < minSize) {
    const cy = (y1 + y2) / 2;
    const contentHeight=Math.max(0,maxY-minY);
    height = Math.min(minSize, Math.max(0, Number(viewH) || 0));
    if(contentHeight>=height)y=clamp(cy-height/2,minY,Math.max(minY,maxY-height));
    else y = clamp(cy - height / 2, 0, Math.max(0, viewH - height));
  }
  return { x, y, width, height };
}

/** Центр видимой области в мировых координатах. */
export function getWorldViewportCenter(worldViewport) {
  return {
    x: worldViewport.x + worldViewport.width / 2,
    y: worldViewport.y + worldViewport.height / 2,
  };
}

/**
 * Новый transform для zoom вокруг мировой точки. Точка сохраняет своё текущее
 * экранное положение, а если она лежит вне viewport — привязывается к ближайшему
 * краю, чтобы wheel на мини-карте всегда давал видимый результат.
 * @param {{x:number,y:number,scale:number}} transform
 * @param {{x:number,y:number}} worldPoint
 * @param {number} nextScale
 * @param {number} viewW
 * @param {number} viewH
 */
export function zoomTransformAtWorldPoint(transform,worldPoint,nextScale,viewW,viewH){
  const oldScale=Math.max(Number(transform.scale)||1,1e-9);
  const ns=Math.max(1e-9,Number(nextScale)||oldScale);
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const sx=clamp((Number(transform.x)||0)+(Number(worldPoint.x)||0)*oldScale,0,Math.max(0,Number(viewW)||0));
  const sy=clamp((Number(transform.y)||0)+(Number(worldPoint.y)||0)*oldScale,0,Math.max(0,Number(viewH)||0));
  return{x:sx-(Number(worldPoint.x)||0)*ns,y:sy-(Number(worldPoint.y)||0)*ns,scale:ns};
}

/** Pan-transform, центрирующий основной viewport в мировой точке без смены zoom. */
export function transformForWorldCenter(point, viewW, viewH, scale) {
  return {
    x: (Number(viewW) || 0) / 2 - point.x * scale,
    y: (Number(viewH) || 0) / 2 - point.y * scale,
    scale,
  };
}

/**
 * Ограничивает центр viewport так, чтобы его мини-прямоугольник не выходил за
 * границы контента. Если viewport больше контента, используется центр контента.
 */
export function clampWorldViewportCenter(point, worldViewport, bounds) {
  const clampAxis = (value, size, min, max) => {
    const content = max - min;
    if (!isFinite(value) || size >= content) return (min + max) / 2;
    return Math.max(min + size / 2, Math.min(max - size / 2, value));
  };
  return {
    x: clampAxis(point.x, worldViewport.width, bounds.minX, bounds.maxX),
    y: clampAxis(point.y, worldViewport.height, bounds.minY, bounds.maxY),
  };
}

/**
 * Нормализация плавающего окна мини-карты при загрузке на другом разрешении.
 * Заголовок и рамка всегда остаются в доступной части viewport.
 */
export function normalizeFloatingRect(rect, viewportW, viewportH) {
  const margin = 12;
  const vw = Math.max(80, Number(viewportW) || 1280), vh = Math.max(100, Number(viewportH) || 800);
  // На очень низком viewport уменьшаем верхний inset, но сохраняем видимой
  // как минимум шапку окна; на обычном экране окно начинается ниже toolbar.
  const topInset = Math.min(76, Math.max(margin, vh - margin - 130));
  const availableW = Math.max(56, vw - margin * 2);
  const availableH = Math.max(54, vh - topInset - margin);
  const minW = Math.min(200, availableW), minH = Math.min(132, availableH);
  const maxW = Math.max(minW, availableW), maxH = Math.max(minH, availableH);
  const num = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  const width = Math.max(minW, Math.min(maxW, num(rect && rect.width, Math.min(280, maxW))));
  const height = Math.max(minH, Math.min(maxH, num(rect && rect.height, Math.min(190, maxH))));
  const maxX = Math.max(margin, vw - width - margin);
  const maxY = Math.max(topInset, vh - height - margin);
  const x = Math.max(margin, Math.min(maxX, num(rect && rect.x, maxX)));
  const y = Math.max(topInset, Math.min(maxY, num(rect && rect.y, topInset + 24)));
  return { x, y, width, height };
}

async function inlineImages(root) {
  await Promise.all([...root.querySelectorAll('image')].map(async im => {
    const href = im.getAttribute('href') || im.getAttribute('xlink:href');
    if (!href || href.startsWith('data:')) return;
    try {
      const r = await fetch(href), b = await r.blob();
      const d = await new Promise(res => { const fr = new FileReader(); fr.onloadend = () => res(fr.result); fr.readAsDataURL(b); });
      im.setAttribute('href', d);
    } catch (e) { /* картинка недоступна — экспортируем без неё */ }
  }));
}

/**
 * Готовит самодостаточную SVG-разметку области: клон svgNode с инлайн-стилями
 * документа, встроенными <image> и заданным viewBox. Общая часть растрового
 * (exportSvgRegion) и векторного (exportSvgVector) экспорта.
 * @param {SVGSVGElement} svgNode
 * @param {{x:number, y:number, width:number, height:number}} region
 * @param {{extraCss?:string, resetTransformId?:string, background?:string, noSize?:boolean}} [opts]
 * @returns {Promise<string>} сериализованный SVG
 */
async function buildSvgMarkup(svgNode, region, opts = {}) {
  const { x, y, width, height } = region;
  const cs = svgNode.cloneNode(true);
  if (opts.noSize) {
    // П9.3–9.5 п.1: файл должен занимать ВСЁ окно просмотра. Атрибутов
    // width/height="100%" мало: в файл копируются CSS-правила документа
    // (например #svg{...}), а CSS перебивает атрибуты презентации — поэтому
    // размер задаём inline-style (высший приоритет) в единицах окна (100vw/vh),
    // плюс position:fixed прижимает к краям без полей.
    cs.setAttribute('width', '100%');
    cs.setAttribute('height', '100%');
    cs.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    cs.setAttribute('style', 'position:fixed;top:0;left:0;width:100vw;height:100vh;margin:0;padding:0;display:block');
  } else {
    cs.setAttribute('width', width);
    cs.setAttribute('height', height);
  }
  cs.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
  cs.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const se = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  let css = opts.extraCss ? opts.extraCss + '\n' : '';
  for (const ss of document.styleSheets) {
    try { for (const r of ss.cssRules) css += r.cssText + '\n'; } catch (e) { /* чужой origin */ }
  }
  se.textContent = css;
  cs.insertBefore(se, cs.firstChild);
  // Фон — прямоугольник в мировых координатах с большим запасом вокруг области:
  // при панораме внутри экспортированного SVG (П9.4 п.1) края не «дырявятся»
  if (opts.background) {
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    const PAD = Math.max(width, height) * 4;
    bg.setAttribute('x', String(x - PAD)); bg.setAttribute('y', String(y - PAD));
    bg.setAttribute('width', String(width + PAD * 2)); bg.setAttribute('height', String(height + PAD * 2));
    bg.setAttribute('fill', opts.background);
    cs.insertBefore(bg, se.nextSibling);
  }
  if (opts.resetTransformId) {
    const vp = cs.getElementById(opts.resetTransformId);
    if (vp) vp.removeAttribute('transform');
  }
  await inlineImages(cs);
  return new XMLSerializer().serializeToString(cs);
}

/**
 * Векторный экспорт области SVG в самодостаточный .svg-файл (Проблемы9.2 п.5):
 * без лимитов canvas, открывается в браузере двойным кликом при любом размере.
 * П9.4 п.1: в файл встраивается пан/зум-скрипт (драг мышью, колесо, +/-, 0 — сброс):
 * SVG, открытый в браузере напрямую, выполняет скрипты — файл остаётся обычной
 * картинкой .svg, но им можно «двигать влево» как в программе. В просмотрщиках
 * без скриптов (Photos и т.п.) показывается статичный стартовый вид.
 * @param {SVGSVGElement} svgNode
 * @param {{x:number, y:number, width:number, height:number}} region — полные границы контента
 * @param {{extraCss?:string, resetTransformId?:string, background?:string, download?:string,
 *   initialView?:{x:number,y:number,width:number,height:number}}} [opts]
 *   initialView — стартовый viewBox (например, окно 1600×900 вокруг корневого блока);
 *   без него старт = вся область (на больших деревьях всё «мелкое»).
 * @returns {Promise<string>} SVG-разметка
 */
export async function exportSvgVector(svgNode, region, opts = {}) {
  // П9.3 п.4: noSize — у векторного файла НЕ должно быть width/height в мировых
  // единицах: браузер рендерит документ огромным, вписывает в окно и зум упирается.
  let markup = await buildSvgMarkup(svgNode, region, { ...opts, noSize: true });
  const iv = opts.initialView || region;
  // Стартовый вид — окно вокруг корня (масштаб ~1:1), полные границы — в data-атрибутах для скрипта
  markup = markup.replace(/viewBox="[^"]*"/,
    `viewBox="${iv.x} ${iv.y} ${iv.width} ${iv.height}" data-full="${region.x} ${region.y} ${region.width} ${region.height}"`);
  const panZoom = `\n<script><![CDATA[\n(function(){\nvar svg=document.rootElement||document.documentElement;\nvar vb=svg.viewBox.baseVal;\nvar home={x:vb.x,y:vb.y,w:vb.width,h:vb.height};\nfunction pt(e){var r=svg.getBoundingClientRect();return{x:vb.x+(e.clientX-r.left)/r.width*vb.width,y:vb.y+(e.clientY-r.top)/r.height*vb.height};}\nvar drag=null;\nsvg.addEventListener('mousedown',function(e){drag={x:e.clientX,y:e.clientY,vx:vb.x,vy:vb.y};e.preventDefault();});\nwindow.addEventListener('mousemove',function(e){if(!drag)return;var r=svg.getBoundingClientRect();vb.x=drag.vx-(e.clientX-drag.x)/r.width*vb.width;vb.y=drag.vy-(e.clientY-drag.y)/r.height*vb.height;});\nwindow.addEventListener('mouseup',function(){drag=null;});\nsvg.addEventListener('wheel',function(e){e.preventDefault();var p=pt(e);var k=e.deltaY>0?1.2:1/1.2;vb.x=p.x-(p.x-vb.x)*k;vb.y=p.y-(p.y-vb.y)*k;vb.width*=k;vb.height*=k;},{passive:false});\nwindow.addEventListener('keydown',function(e){\nif(e.key==='0'){vb.x=home.x;vb.y=home.y;vb.width=home.w;vb.height=home.h;return;}\nvar k=e.key==='-'?1.2:(e.key==='+'||e.key==='=')?1/1.2:0;\nif(!k)return;\nvar cx=vb.x+vb.width/2,cy=vb.y+vb.height/2;\nvb.width*=k;vb.height*=k;vb.x=cx-vb.width/2;vb.y=cy-vb.height/2;});\nsvg.style.cursor='grab';\n})();\n]]></script>`;
  markup = '<?xml version="1.0" encoding="UTF-8"?>\n' + markup.replace(/<\/svg>\s*$/, panZoom + '\n</svg>');
  if (opts.download) {
    const blob = new Blob([markup], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = opts.download;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return markup;
}

/**
 * Экспорт области SVG в PNG/JPEG. Клонирует svgNode, инлайнит стили документа
 * и внешние <image>, растеризует через canvas.
 * @param {SVGSVGElement} svgNode
 * @param {{x:number, y:number, width:number, height:number}} region — мировые координаты
 * @param {{
 *   format?: 'png'|'jpeg',
 *   pixelRatio?: number,          — множитель разрешения (по умолчанию 3)
 *   background?: string,          — заливка фона (для jpeg обязательна — формат без прозрачности)
 *   extraCss?: string,            — CSS, добавляемый перед стилями документа (скрыть кнопки и т.п.)
 *   resetTransformId?: string,    — id элемента, с которого снять transform (панорамный viewport)
 *   download?: string,            — имя файла; если задано — сразу скачивает
 * }} [opts]
 * @returns {Promise<string>} dataURL изображения
 */
export function exportSvgRegion(svgNode, region, opts = {}) {
  const format = opts.format || 'png';
  const pixelRatio = opts.pixelRatio || 3;
  const { width, height } = region;
  // Фон растрового формата заливается на canvas (не в разметке) — как раньше
  return buildSvgMarkup(svgNode, region, { extraCss: opts.extraCss, resetTransformId: opts.resetTransformId }).then(markup => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = width * pixelRatio;
        cv.height = height * pixelRatio;
        const ctx = cv.getContext('2d');
        // Canvas сверх лимита браузера (~16384px/сторона в Chrome) молча даёт
        // пустой контекст/пустой toDataURL — превращаем тишину в ошибку (Проблемы9 з.6.2)
        if (!ctx) { reject(new Error(`canvas ${cv.width}x${cv.height} not supported`)); return; }
        if (opts.background) { ctx.fillStyle = opts.background; ctx.fillRect(0, 0, cv.width, cv.height); }
        ctx.scale(pixelRatio, pixelRatio);
        ctx.drawImage(img, 0, 0);
        const url = cv.toDataURL(`image/${format}`, format === 'jpeg' ? 0.98 : undefined);
        if (!url || url === 'data:,') { reject(new Error(`canvas ${cv.width}x${cv.height} exceeds browser limit`)); return; }
        if (opts.download) {
          const dl = document.createElement('a');
          dl.href = url; dl.download = opts.download;
          document.body.appendChild(dl); dl.click(); document.body.removeChild(dl);
        }
        resolve(url);
      } catch (e) { reject(e); }
    };
    // Раньше onerror не было — при сбое загрузки SVG промис висел вечно (тишина)
    img.onerror = () => reject(new Error('SVG rasterization failed'));
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(markup)));
  }));
}
