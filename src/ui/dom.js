// DOM-утилиты и ссылки на корневые элементы страницы (этап 1.3).
import { S } from '../state.js';
// debounce переехал в core/ui (этап 2.4); реэкспорт сохраняет старые импорты
export { debounce } from '../core/ui.js';

export const $ = id => document.getElementById(id);
export const canvas = $('canvas');
export const svg = $('svg');
export const viewport = $('viewport');
export const nodeEditor = $('node-editor');
export const connEditor = $('conn-editor');
export const settingsEditor = $('settings-editor');

/* ===== Оптимизация: измерение текста через canvas вместо вставки <text> в DOM ===== */
const _measureCtx = document.createElement('canvas').getContext('2d');
const _measureCache = new Map();
export function measureText(text, font) {
  const key = font + '|' + text;
  let w = _measureCache.get(key);
  if (w === undefined) {
    _measureCtx.font = font;
    w = _measureCtx.measureText(text).width;
    if (_measureCache.size > 8000) _measureCache.clear();
    _measureCache.set(key, w);
  }
  return w;
}

export function svgEl(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
}

export function getWrappedLines(text, maxChars) {
  if (!text) return [];
  const lines = [];
  text.split('\n').forEach(para => {
    if (!para.trim()) { lines.push(''); return; }
    let cur = '';
    para.split(/\s+/).forEach(word => {
      if (cur.length + word.length + 1 > maxChars) { if (cur) lines.push(cur); cur = word; }
      else cur += (cur ? ' ' : '') + word;
    });
    if (cur) lines.push(cur);
  });
  return lines;
}

export function updateTransform() {
  viewport.setAttribute('transform', `translate(${S.canvasOffsetX},${S.canvasOffsetY})scale(${S.scale})`);
  if(S.fx.scheduleMinimap)S.fx.scheduleMinimap();
  if(S.fx.syncZoomControl)S.fx.syncZoomControl();
}

export function isEditingField() {
  const ae = document.activeElement;
  return ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT');
}
