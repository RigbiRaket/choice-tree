// @ts-check
// src/model/events.js — подписка на изменения модели (этап 1.4).
// Мутировал nodes/connections/schema → emitModelChange(); подписчики
// (autoLayout → render → панели путей) обновляются синхронно.
/** @type {Set<() => void>} */
const _listeners=new Set();
/** @param {() => void} fn @returns {() => void} отписка */
export function onModelChange(fn){_listeners.add(fn);return ()=>_listeners.delete(fn);}
export function emitModelChange(){for(const fn of _listeners)fn();}
