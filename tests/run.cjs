// Golden-тесты логики путей: node tests/run.cjs [--update] [--index=path/to/tree.html]
// Для каждого tests/golden/*.json считает метрики по каждому узлу и сверяет
// с tests/golden/expected.json. --update перезаписывает эталон.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const GOLDEN_DIR = path.join(__dirname, 'golden');
const EXPECTED_FILE = path.join(GOLDEN_DIR, 'expected.json');
const indexArg = process.argv.find(a => a.startsWith('--index='));
const INDEX_HTML = indexArg
  ? path.resolve(ROOT, indexArg.slice('--index='.length))
  : path.join(ROOT, 'dist', 'tree.html');
const UPDATE = process.argv.includes('--update');

// Реальный проект тоже входит в набор
const CASES = fs.readdirSync(GOLDEN_DIR)
  .filter(f => f.endsWith('.json') && f !== 'expected.json')
  .map(f => ({ name: f.replace(/\.json$/, ''), file: path.join(GOLDEN_DIR, f) }));
const realJson = path.join(ROOT, 'example.json');
if (fs.existsSync(realJson)) CASES.push({ name: 'example', file: realJson });

function metricsFor(sb) {
  const out = { nodes: {}, conns: {} };
  for (const n of sb.ctx.nodes) {
    const paths = sb.getPathsToNode(n.id);
    const valid = paths.filter(p => p.isFullyValid);
    const m = {
      total: paths.length,
      valid: valid.length,
      truncated: !!paths.truncated,
      reachable: paths.length > 0,
      shortestValidLen: valid.length ? Math.min(...valid.map(p => p.steps.length)) : null,
    };
    // finalStats кратчайшего доступного пути — фиксирует накопление эффектов
    if (valid.length) {
      const shortest = valid.reduce((a, b) => a.steps.length <= b.steps.length ? a : b);
      const nz = {};
      for (const [k, v] of Object.entries(shortest.finalStats)) if (v) nz[k] = v;
      m.shortestValidStats = nz;
    }
    // при усечении точное число путей недетерминировано — фиксируем только инварианты
    if (m.truncated) { delete m.total; m.validAtLeastOne = m.valid > 0; delete m.valid; }
    out.nodes[String(n.id)] = m;
  }
  for (const c of sb.ctx.connections) {
    const paths = sb.getPathsToConn(c.id);
    const m = { total: paths.length, valid: paths.filter(p => p.isFullyValid).length };
    if (paths.truncated) { m.validAtLeastOne = m.valid > 0; delete m.total; delete m.valid; }
    out.conns[String(c.id)] = m;
  }
  return out;
}

(async function main() {
  const { createSandbox } = await import('./_extract.mjs');
  const actual = {};
  for (const c of CASES) {
    process.stdout.write('case ' + c.name + ' ... ');
    const t0 = Date.now();
    const sb = await createSandbox(INDEX_HTML, c.file);
    actual[c.name] = metricsFor(sb);
    console.log((Date.now() - t0) + 'ms');
  }

  if (UPDATE) {
    fs.writeFileSync(EXPECTED_FILE, JSON.stringify(actual, null, 1));
    console.log('expected.json updated (' + CASES.length + ' cases)');
    process.exit(0);
  }

  if (!fs.existsSync(EXPECTED_FILE)) {
    console.error('FAIL: no expected.json — run: node tests/run.js --update');
    process.exit(1);
  }
  const expected = JSON.parse(fs.readFileSync(EXPECTED_FILE, 'utf8'));

  let fails = 0;
  function diff(pathStr, exp, act) {
    const keys = new Set([...Object.keys(exp || {}), ...Object.keys(act || {})]);
    for (const k of keys) {
      const e = exp ? exp[k] : undefined, a = act ? act[k] : undefined;
      if (e && typeof e === 'object') { diff(pathStr + '.' + k, e, a); continue; }
      if (JSON.stringify(e) !== JSON.stringify(a)) {
        fails++;
        console.error('  MISMATCH ' + pathStr + '.' + k + ': expected ' + JSON.stringify(e) + ', got ' + JSON.stringify(a));
      }
    }
  }
  for (const name of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    if (!expected[name]) { console.error('NEW CASE (no baseline): ' + name + ' — run --update'); fails++; continue; }
    if (!actual[name]) { console.error('MISSING CASE: ' + name); fails++; continue; }
    diff(name, expected[name], actual[name]);
  }

  if (fails) { console.error('FAIL: ' + fails + ' mismatches'); process.exit(1); }
  console.log('PASS: ' + CASES.length + ' cases, all metrics match');
})().catch(err => { console.error(err); process.exit(1); });
