// Юнит-тест core/history.js: node tests/core-history.cjs
// Ядро не знает о DOM/дереве — тестируем на простом счётчике.
(async () => {
  const { createHistory } = await import('../src/core/history.js');
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };

  // Снимковая команда над примитивом
  let state = 0;
  const snap = (before, after) => ({
    before, after,
    apply() { state = after; },
    revert() { state = before; },
    goto() { state = after; },
    merge(next) { return snap(before, next.after); },
  });
  let events = 0;
  const h = createHistory({ limit: 5, coalesceMs: 600, onChange: () => events++ });

  h.reset(snap(0, 0), 'init');
  ok(h.pointer() === 0 && !h.canUndo() && !h.canRedo(), 'reset: one entry, no undo/redo');

  state = 1; h.push(snap(0, 1), 'a');
  state = 2; h.push(snap(1, 2), 'b');
  ok(h.entries().length === 3 && h.pointer() === 2, 'push: 3 entries');
  ok(h.canUndo() && !h.canRedo(), 'push: can undo, no redo');

  ok(h.undo() && state === 1, 'undo -> 1, got ' + state);
  ok(h.undo() && state === 0, 'undo -> 0, got ' + state);
  ok(!h.undo(), 'undo at bottom refused');
  ok(h.redo() && state === 1, 'redo -> 1, got ' + state);
  ok(h.redo() && state === 2, 'redo -> 2, got ' + state);
  ok(!h.redo(), 'redo at top refused');

  // Отрезание redo-хвоста
  h.undo(); // state 1, ptr 1
  state = 10; h.push(snap(1, 10), 'c');
  ok(h.entries().length === 3 && !h.canRedo(), 'push after undo cuts redo tail');
  ok(h.undo() && state === 1, 'undo after cut -> 1, got ' + state);
  h.redo();

  // Коалесценция: та же метка в окне -> одна запись, before сохраняется от старой
  state = 11; h.push(snap(10, 11), 'typing', { coalesce: true });
  const lenBefore = h.entries().length;
  state = 12; h.push(snap(11, 12), 'typing', { coalesce: true });
  ok(h.entries().length === lenBefore, 'coalesce: entry count unchanged');
  ok(h.undo() && state === 10, 'coalesce keeps original before (10), got ' + state);
  h.redo();
  ok(state === 12, 'coalesce redo -> merged after (12), got ' + state);

  // jumpTo через goto
  ok(h.jumpTo(0) && state === 0, 'jumpTo(0) -> 0, got ' + state);
  ok(h.jumpTo(h.entries().length - 1) && state === 12, 'jumpTo(last) -> 12, got ' + state);
  ok(!h.jumpTo(99), 'jumpTo out of range refused');

  // jumpTo без goto — цепочкой apply/revert
  const h2 = createHistory({});
  let s2 = 0;
  const cmd = (b, a) => ({ apply() { s2 = a; }, revert() { s2 = b; } });
  h2.reset(cmd(0, 0), 'init');
  s2 = 1; h2.push(cmd(0, 1), 'a');
  s2 = 2; h2.push(cmd(1, 2), 'b');
  h2.jumpTo(0);
  ok(s2 === 0, 'chain jumpTo(0) -> 0, got ' + s2);
  h2.jumpTo(2);
  ok(s2 === 2, 'chain jumpTo(2) -> 2, got ' + s2);

  // Лимит: старые записи вытесняются
  const h3 = createHistory({ limit: 3 });
  let s3 = 0;
  h3.reset(cmd(0, 0), 'init');
  for (let i = 1; i <= 5; i++) { s3 = i; h3.push(cmd(i - 1, i), 'n' + i); }
  ok(h3.entries().length === 3, 'limit: capped at 3, got ' + h3.entries().length);
  ok(h3.pointer() === 2, 'limit: pointer at top');

  ok(events > 0, 'onChange fired');

  if (fails.length) { console.error('FAIL:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('PASS: core/history ' + 22 + ' checks');
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
