// src/core/share.js — шаринг состояния через URL-hash (этап 7.2).
// Ядро без предметных знаний: объект → JSON → lz-string → '#s=…' и обратно.
// compressToEncodedURIComponent даёт URL-safe алфавит — hash не требует encodeURI.
import LZString from 'lz-string';

const PREFIX = '#s=';

/** Объект состояния → значение location.hash ('#s=…'). */
export function encodeStateToHash(obj) {
  return PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify(obj));
}

/** location.hash → объект состояния; null, если это не share-hash или он повреждён. */
export function decodeStateFromHash(hash) {
  if (!hash || !hash.startsWith(PREFIX)) return null;
  try {
    const json = LZString.decompressFromEncodedURIComponent(hash.slice(PREFIX.length));
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

/** Полная ссылка: href без прежнего hash/query-мусора + свежий share-hash. */
export function buildShareUrl(href, obj) {
  return href.replace(/#.*$/, '') + encodeStateToHash(obj);
}
