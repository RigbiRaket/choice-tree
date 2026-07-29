// Подготавливает песочницу для тестов логики путей (tests/run.cjs).
// После этапа 1.2: прямой импорт из src/model/ вместо regex-извлечения из HTML.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Динамический импорт ES-модулей
async function importModules() {
  const rootDir = path.join(__dirname, '..');
  const graph = await import('file:///' + path.join(rootDir, 'src/model/graph.js').replace(/\\/g, '/'));
  const stats = await import('file:///' + path.join(rootDir, 'src/model/stats.js').replace(/\\/g, '/'));
  const pathfinder = await import('file:///' + path.join(rootDir, 'src/model/pathfinder.js').replace(/\\/g, '/'));
  return { graph, stats, pathfinder };
}

// Преобразует JSON-файл дерева (формат экспорта) во внутренние структуры
function loadTree(jsonPath) {
  const d = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const ctx = {
    nodes: (d.nodes || []).map(n => ({
      id: n.id, title: n.t || '', chapter: n.c || '',
      requirements: n.rq || [], achievements: n.acs || [],
    })),
    connections: (d.connections || []).map((c, i) => ({
      id: 'c' + i, from: c.f, to: c.t, label1: c.l1 || '',
      isCustomLink: c.cl || false, consequences: c.cs || [], requirements: c.rq || [],
    })),
    initialStats: {},
    chapterSettings: d.settings || {},
  };
  Object.values(d.settings || {}).forEach(cs => {
    (cs.categories || []).forEach(cat => {
      (cat.stats || []).forEach(st => {
        const s = typeof st === 'string' ? { name: st } : st;
        const key = (cat.category || '') + '/' + (s.name || '');
        if (s.derived) { ctx.initialStats[key] = 0; return; } // производные посчитает compileDerived ниже
        const iv = (s.initial && typeof s.initial === 'object') ? s.initial : { value: 0 };
        ctx.initialStats[key] = Number(iv.value) || 0;
        if (iv.text) ctx.initialStats[key + '_txt'] = String(iv.text);
      });
    });
  });
  return ctx;
}

export async function createSandbox(htmlPath, treeJsonPath) {
  const modules = await importModules();
  const ctx = loadTree(treeJsonPath);
  // Производные начальные значения (Проблемы9 задача 1) — как rebuildInitialStats
  const derived = modules.stats.compileDerived(ctx.chapterSettings);
  for (let it = 0; it < 10 && derived.length; it++) {
    const before = derived.map(dd => ctx.initialStats[dd.key]);
    modules.stats.applyDerivedStats(ctx.initialStats, derived);
    if (derived.every((dd, i) => before[i] === ctx.initialStats[dd.key])) break;
  }

  // Строим индексы
  const idx = modules.graph.buildIndexes(ctx.nodes, ctx.connections);
  const { nodeById, connById, outConnsMap, inConnsMap } = idx;

  // Кэш путей (аналог _pathsCache из app.js)
  const _pathsCache = new Map();

  // Обёртки getPathsToNode/getPathsToConn с кэшированием
  const pathCtx = { nodes: ctx.nodes, connections: ctx.connections, initialStats: ctx.initialStats, nodeById, outConnsMap, inConnsMap, chapterSettings: ctx.chapterSettings };

  function getPathsToNode(targetId) {
    const ck = 'n' + targetId;
    let r = _pathsCache.get(ck);
    if (!r) {
      r = modules.pathfinder.collectPaths(pathCtx, targetId, null);
      _pathsCache.set(ck, r);
    }
    return r;
  }

  function getPathsToConn(targetConnId) {
    const ck = 'c' + String(targetConnId);
    let r = _pathsCache.get(ck);
    if (!r) {
      if (!connById.get(String(targetConnId))) return [];
      r = modules.pathfinder.collectPaths(pathCtx, null, String(targetConnId));
      _pathsCache.set(ck, r);
    }
    return r;
  }

  return {
    ctx: { ...ctx, nodeById, connById, outConnsMap, inConnsMap },
    getPathsToNode,
    getPathsToConn,
  };
}
