// @ts-check
// Асинхронная обёртка для поиска путей через Web Worker.
// Fallback на синхронный collectPaths, если worker не доступен.
/** @import {PathCtx} from './pathfinder.js' */
/** @import {PathList} from './types.js' */

/**
 * @typedef {Window & {__TEST_MODE__?: boolean}} TestWindow
 */

// Глобальная переменная времени сборки (esbuild define)
/** @type {string} */
// @ts-ignore - __WORKER_CODE__ заменяется esbuild через define
const __WORKER_CODE__ = '';

let worker = null;
let fallbackMode = false;
let requestId = 0;
const pendingRequests = new Map();

/**
 * Инициализация worker (вызывается при старте приложения).
 * Код worker инлайнится сборкой через define __WORKER_CODE__.
 * В тестовом режиме (window.__TEST_MODE__) использует fallback.
 */
export function initPathfinderWorker() {
  if (typeof window !== 'undefined' && /** @type {TestWindow} */(window).__TEST_MODE__) {
    console.log('[pathfinder-async] Test mode detected, using fallback');
    fallbackMode = true;
    return;
  }
  if (fallbackMode) return;
  try {
    // __WORKER_CODE__ заменяется сборкой на строку с кодом worker
    const workerCode = typeof __WORKER_CODE__ !== 'undefined' ? __WORKER_CODE__ : '';
    if (!workerCode) {
      console.warn('Worker code not available, using fallback');
      fallbackMode = true;
      return;
    }
    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const workerUrl = URL.createObjectURL(blob);
    worker = new Worker(workerUrl);
    worker.onmessage = (e) => {
      const { id, result, error } = e.data;
      const pending = pendingRequests.get(id);
      if (!pending) return;
      pendingRequests.delete(id);
      if (error) pending.reject(new Error(error));
      else pending.resolve(result);
    };
    worker.onerror = (err) => {
      console.warn('pathfinder worker error:', err);
      fallbackMode = true;
      worker = null;
      // Отклоняем все ожидающие запросы
      for (const [id, pending] of pendingRequests) {
        pending.reject(new Error('Worker crashed'));
      }
      pendingRequests.clear();
    };
  } catch (err) {
    console.warn('Failed to initialize pathfinder worker, using fallback:', err);
    fallbackMode = true;
  }
}

/**
 * Асинхронный поиск путей (через worker или fallback).
 * @param {PathCtx} ctx
 * @param {number|string|null} targetNodeId
 * @param {string|null} targetConnKey
 * @returns {Promise<PathList>}
 */
export async function collectPathsAsync(ctx, targetNodeId, targetConnKey) {
  // Fallback: синхронный вызов
  if (fallbackMode || !worker) {
    const { collectPaths } = await import('./pathfinder.js');
    return collectPaths(ctx, targetNodeId, targetConnKey);
  }

  // Worker: асинхронный вызов
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    worker.postMessage({ id, ctx, targetNodeId, targetConnKey });
  });
}
