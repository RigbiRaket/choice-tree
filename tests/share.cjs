// Юнит-тест core/share.js: node tests/share.cjs
// Round-trip через lz-string, устойчивость к мусору в hash, сборка ссылки.
const fs = require('fs');
const path = require('path');

(async () => {
  const { encodeStateToHash, decodeStateFromHash, buildShareUrl } =
    await import('../src/core/share.js');
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };

  // Round-trip простого объекта
  const obj = { a: 1, b: 'текст с юникодом 🌲', c: [1, 2, 3], d: { nested: true } };
  const hash = encodeStateToHash(obj);
  ok(hash.startsWith('#s='), 'hash prefix');
  ok(/^#s=[A-Za-z0-9+\-$]*$/.test(hash), 'hash is URL-safe (no % encoding needed)');
  ok(JSON.stringify(decodeStateFromHash(hash)) === JSON.stringify(obj), 'round-trip simple');

  // Round-trip реального проекта (example.json) + сжатие даёт выигрыш
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'example.json'), 'utf8'));
  const exHash = encodeStateToHash(example);
  ok(JSON.stringify(decodeStateFromHash(exHash)) === JSON.stringify(example), 'round-trip example.json');
  ok(exHash.length < JSON.stringify(example).length, 'compression shrinks example.json');
  console.log('example.json: ' + JSON.stringify(example).length + ' B → hash ' + exHash.length + ' B');

  // Не-share и повреждённые hash → null, без исключений
  ok(decodeStateFromHash('') === null, 'empty hash → null');
  ok(decodeStateFromHash('#other') === null, 'foreign hash → null');
  ok(decodeStateFromHash('#s=') === null, 'empty payload → null');
  ok(decodeStateFromHash('#s=!!!не-lz-мусор!!!') === null, 'garbage payload → null');

  // buildShareUrl: прежний hash отбрасывается, query остаётся
  const url = buildShareUrl('https://ex.com/tool/index.html?v=1#old-hash', obj);
  ok(url === 'https://ex.com/tool/index.html?v=1' + hash, 'buildShareUrl replaces hash, keeps query');

  if (fails.length) {
    console.error('FAIL:\n  ' + fails.join('\n  '));
    process.exit(1);
  }
  console.log('PASS: core/share 9 checks');
})();
