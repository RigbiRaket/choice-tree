// Юнит-тест конверта формата (этап 3.1): node tests/envelope.cjs
(async () => {
  const { wrapProject, unwrapProject, TOOL_ID, FORMAT_VERSION } = await import('../src/model/envelope.js');
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };
  const throws = (fn, msg) => { try { fn(); fails.push(msg); } catch (e) { /* ожидаемо */ } };

  const data = { nodes: [{ id: 1, t: 'x' }], connections: [], settings: {} };

  // Обёртка: текущая версия, savedAt — ISO, data не искажается
  const env = wrapProject(data);
  ok(env.tool === TOOL_ID, 'wrap: tool id');
  ok(env.formatVersion === FORMAT_VERSION, 'wrap: current version');
  ok(!isNaN(Date.parse(env.savedAt)), 'wrap: savedAt parses');
  ok(env.data === data, 'wrap: data by reference');

  // Round-trip через JSON
  const back = unwrapProject(JSON.parse(JSON.stringify(env)));
  ok(back.sourceVersion === FORMAT_VERSION, 'unwrap: version from envelope');
  ok(JSON.stringify(back.data) === JSON.stringify(data), 'unwrap: data intact');

  // Файл без конверта = v1, тело в корне
  const legacy = unwrapProject(JSON.parse(JSON.stringify(data)));
  ok(legacy.sourceVersion === 1, 'legacy: detected as v1');
  ok(JSON.stringify(legacy.data) === JSON.stringify(data), 'legacy: body passthrough');

  // Реальный старый example.json открывается как v1
  const fs = require('fs');
  const path = require('path');
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'example.json'), 'utf8'));
  const exampleUnwrapped = unwrapProject(example);
  ok(exampleUnwrapped.sourceVersion === 1, 'example.json: v1');
  ok((exampleUnwrapped.data.nodes || []).length === (example.nodes || []).length, 'example.json: nodes preserved');

  // Отказы: чужой инструмент, версия новее, мусор
  throws(() => unwrapProject({ tool: 'other-tool', formatVersion: 2, data: {} }), 'foreign tool accepted');
  throws(() => unwrapProject({ tool: TOOL_ID, formatVersion: FORMAT_VERSION + 1, data: {} }), 'future version accepted');
  throws(() => unwrapProject(null), 'null accepted');
  throws(() => unwrapProject('str'), 'string accepted');
  throws(() => unwrapProject({ tool: TOOL_ID, formatVersion: 0, data: {} }), 'version 0 accepted');

  if (fails.length) { console.error('FAIL:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('PASS: envelope 14 checks');
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
