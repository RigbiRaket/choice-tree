// Тест реестра миграций (этап 3.2): node tests/migrations.cjs
// Цепочка unwrap → migrate на legacy-образцах tests/golden/legacy/ и на
// реальном example.json (открытие без потерь: миграция не искажает данные).
(async () => {
  const fs = require('fs');
  const path = require('path');
  const { unwrapProject, wrapProject, FORMAT_VERSION } = await import('../src/model/envelope.js');
  const { migrateData, MIGRATIONS } = await import('../src/model/migrations.js');
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };
  const load = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'golden', 'legacy', f), 'utf8'));

  ok(MIGRATIONS.length === FORMAT_VERSION - 1, `registry covers v1..v${FORMAT_VERSION}: expected ${FORMAT_VERSION - 1} migrations, got ${MIGRATIONS.length}`);

  // v1 c древними полями достижений a/ai → v2: acs-массив, легаси-полей нет
  {
    const raw = load('v1-old-achievement.json');
    const { data, sourceVersion } = unwrapProject(raw);
    ok(sourceVersion === 1, 'old-ach: detected v1');
    const m = migrateData(data, sourceVersion);
    const n2 = m.nodes.find(n => n.id === 2);
    ok(n2.a === undefined && n2.ai === undefined, 'old-ach: legacy fields removed');
    ok(Array.isArray(n2.acs) && n2.acs.length === 1, 'old-ach: acs array created');
    ok(n2.acs[0].text === 'Достижение-легаси' && n2.acs[0].imgUrl === 'img.png', 'old-ach: values carried over');
    ok(n2.rq.length === 1 && n2.i === true, 'old-ach: unrelated fields intact');
    ok(m.connections.length === 1 && m.connections[0].cs[0].stat === 'Сила', 'old-ach: connections intact');
    ok(raw.nodes.find(n => n.id === 2).a === 'Достижение-легаси', 'old-ach: source object not mutated');
  }

  // v1 современного тела → актуальная версия: v2 не меняет, v3 добавляет id/varId
  {
    const raw = load('v1-modern-body.json');
    const { data, sourceVersion } = unwrapProject(raw);
    const m = migrateData(data, sourceVersion);
    ok(m !== data, 'modern: result is a clone');
    ok(m.nodes.length === data.nodes.length && m.connections.length === data.connections.length, 'modern: counts preserved');
  }

  // Конверт последней версии → миграция ничего не делает
  {
    const env = wrapProject({ nodes: [{ id: 1, t: 'x', acs: [] }], connections: [] });
    const { data, sourceVersion } = unwrapProject(JSON.parse(JSON.stringify(env)));
    ok(sourceVersion === FORMAT_VERSION, 'latest: version detected');
    const m = migrateData(data, sourceVersion);
    ok(JSON.stringify(m) === JSON.stringify(data), 'latest: untouched');
  }

  // v2 → v3 (этап 5.2): статы схемы получают стабильные id, требования/эффекты — varId
  {
    const v2 = {
      nodes: [
        { id: 1, t: 'Старт', c: 'Гл', rq: [] },
        { id: 2, t: 'Финал', c: 'Гл', rq: [{ category: 'Осн', stat: 'Сила', operator: '>=', value: 1 }] }],
      connections: [
        { f: 1, t: 2, l1: 'Вперёд', cs: [{ category: 'Осн', stat: 'Сила', value: 1 }], rq: [{ category: 'Осн', stat: 'Ум', operator: '>=', value: 0 }] }],
      settings: { 'Гл': { categories: [{ category: 'Осн', stats: [
        { name: 'Сила', type: 'number', initial: { value: 0, text: '' } },
        'Ум'] }] } } };
    const m = migrateData(v2, 2);
    const stats = m.settings['Гл'].categories[0].stats;
    ok(stats.every(s => typeof s === 'object' && /^v\d+$/.test(s.id)), 'v3: every schema stat got id');
    ok(new Set(stats.map(s => s.id)).size === stats.length, 'v3: ids unique');
    ok(stats[1].name === 'Ум' && stats[1].type === 'both', 'v3: string stat normalized to object');
    const idSila = stats.find(s => s.name === 'Сила').id;
    const idUm = stats.find(s => s.name === 'Ум').id;
    ok(m.nodes.find(n => n.id === 2).rq[0].varId === idSila, 'v3: node requirement linked');
    ok(m.connections[0].cs[0].varId === idSila, 'v3: consequence linked');
    ok(m.connections[0].rq[0].varId === idUm, 'v3: conn requirement linked (target chapter)');
    ok(v2.settings['Гл'].categories[0].stats[1] === 'Ум', 'v3: source not mutated');
    // Повторный прогон v3→v3 идемпотентен
    const m2 = migrateData(m, 3);
    ok(JSON.stringify(m2) === JSON.stringify(m), 'v3: idempotent');
  }

  // v3 → v4 (Проблемы9 задача 1): производные статы. Миграция тождественная
  // (derived — новое необязательное поле), старый v3-файл открывается без потерь.
  {
    const raw = load('v3-pre-derived.json');
    const { data, sourceVersion } = unwrapProject(raw);
    ok(sourceVersion === 3, 'v3-pre-derived: detected v3');
    const m = migrateData(data, sourceVersion);
    ok(JSON.stringify(m) === JSON.stringify(data), 'v3→v4: identity on pre-derived file');
    // Файл v4 с derived проходит миграцию нетронутым
    const withDerived = { settings: { 'Гл': { categories: [{ category: 'Осн', stats: [
      { id: 'v1', name: 'Сила', type: 'number', initial: { value: 0, text: '' } },
      { id: 'v2', name: 'Итог', type: 'number', initial: { value: 0, text: '' },
        derived: { op: 'sum', operands: [{ varId: 'v1', category: 'Осн', stat: 'Сила' }] } }] }] } }, nodes: [], connections: [] };
    const m4 = migrateData(withDerived, 4);
    ok(JSON.stringify(m4) === JSON.stringify(withDerived), 'v4: derived preserved untouched');
  }

  // Реальный example.json: unwrap как v1, цепочка до v3 без потерь содержимого
  {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'example.json'), 'utf8'));
    const { data, sourceVersion } = unwrapProject(raw);
    ok(sourceVersion === 1, 'example: v1');
    const m = migrateData(data, sourceVersion);
    ok(m.nodes.length === raw.nodes.length && m.connections.length === raw.connections.length, 'example: counts preserved');
    // без varId-полей данные совпадают с исходником (миграция только добавляет ссылки)
    const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (k === 'varId' || k === 'id' && typeof v === 'string' && /^v\d+$/.test(v)) ? undefined : v));
    ok(JSON.stringify(strip(m.nodes)) === JSON.stringify(strip(data.nodes)), 'example: nodes content preserved');
    ok(JSON.stringify(strip(m.connections)) === JSON.stringify(strip(data.connections)), 'example: connections content preserved');
    // каждый rq/cs с непустой существующей парой category/stat получил varId
    // (пустое имя стата не связывается — ссылаться не на что)
    const schema = m.settings;
    const known = new Set();
    Object.values(schema).forEach(cs => (cs.categories || []).forEach(c => (c.stats || []).forEach(s => known.add(`${c.category}/${s.name}`))));
    let missing = 0;
    m.connections.forEach(c => (c.cs || []).forEach(e => { if (e.category && e.stat && known.has(`${e.category}/${e.stat}`) && !e.varId) missing++; }));
    ok(missing === 0, 'example: all matching consequences got varId, missing=' + missing);
  }

  if (fails.length) { console.error('FAIL:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('PASS: migrations 27 checks');
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
