// @ts-check
// Web Worker для асинхронного поиска путей (этап 6.3).
// Импортирует collectPaths из pathfinder.js и выполняет его в отдельном потоке.

import {collectPaths} from '../model/pathfinder.js';

self.onmessage = (e) => {
  const {id, ctx, targetNodeId, targetConnKey} = e.data;
  try {
    const result = collectPaths(ctx, targetNodeId, targetConnKey);
    self.postMessage({id, result});
  } catch (error) {
    self.postMessage({id, error: error.message});
  }
};
