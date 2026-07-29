// Тест экспорта в Mermaid, GraphML, Twine (CSV удалён — Проблемы7 п.4)
const fs = require('fs');
const path = require('path');

// Проверяем что модули существуют и имеют корректный формат
const mermaidPath = path.join(__dirname, '../src/export/mermaid.js');
const graphMLPath = path.join(__dirname, '../src/export/graphml.js');
const twinePath = path.join(__dirname, '../src/export/twine.js');

if (!fs.existsSync(mermaidPath)) throw new Error('mermaid.js not found');
if (!fs.existsSync(graphMLPath)) throw new Error('graphml.js not found');
if (!fs.existsSync(twinePath)) throw new Error('twine.js not found');
// CSV удалён: модуля быть не должно
if (fs.existsSync(path.join(__dirname, '../src/export/csv.js'))) {
  throw new Error('csv.js should be removed (Проблемы7 п.4)');
}

const mermaidCode = fs.readFileSync(mermaidPath, 'utf8');
const graphMLCode = fs.readFileSync(graphMLPath, 'utf8');
const twineCode = fs.readFileSync(twinePath, 'utf8');

// Проверяем что модули экспортируют нужные функции
if (!mermaidCode.includes('export function exportToMermaid')) {
  throw new Error('mermaid.js: missing exportToMermaid export');
}
if (!graphMLCode.includes('export function exportToGraphML')) {
  throw new Error('graphml.js: missing exportToGraphML export');
}
if (!twineCode.includes('export function exportToTwine')) {
  throw new Error('twine.js: missing exportToTwine export');
}

// Проверяем базовую структуру кода
console.log('Checking Mermaid export structure...');
if (!mermaidCode.includes('flowchart TD')) {
  throw new Error('Mermaid: missing flowchart declaration template');
}
console.log('✓ Mermaid module OK');

console.log('Checking GraphML export structure...');
if (!graphMLCode.includes('<?xml version="1.0"')) {
  throw new Error('GraphML: missing XML declaration template');
}
if (!graphMLCode.includes('<graphml')) {
  throw new Error('GraphML: missing graphml root template');
}
console.log('✓ GraphML module OK');

console.log('Checking Twine export structure...');
if (!twineCode.includes(':: StoryTitle')) {
  throw new Error('Twine: missing StoryTitle template');
}
console.log('✓ Twine module OK');

// Функциональные проверки (Проблемы9 з.7/з.8): реальный прогон всех трёх
// экспортов с числовыми id, спецсимволами, дублями заголовков и custom-связью
(async () => {
  const { exportToMermaid } = await import('../src/export/mermaid.js');
  const { exportToGraphML } = await import('../src/export/graphml.js');
  const { exportToTwine } = await import('../src/export/twine.js');
  const nodes = [
    { id: 1, title: 'Старт "в кавычках"', chapter: 'Гл' },
    { id: 2, title: 'Блок <и> & многострочный\nтекст', chapter: 'Гл' },
    { id: 3, title: '', chapter: 'Гл' },
  ];
  const conns = [
    { id: 'c1', from: 1, to: 2, label1: 'Вариант "1"', isCustomLink: false },
    { id: 'c2', from: 2, to: 3, label1: '', isCustomLink: false },
    { id: 'c3', from: 1, to: 3, label1: 'Назад <к> старту', isCustomLink: true },
  ];
  const mmd = exportToMermaid(nodes, conns);
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };
  ok(mmd.startsWith('flowchart TD'), 'mermaid: flowchart header');
  ok(mmd.includes('n1[["Старт #quot;в кавычках#quot;<br/><i>Гл</i>"]]'), 'mermaid: root double-border + title + quotes escaped + chapter');
  ok(mmd.includes('n2["Блок &lt;и&gt; &amp; многострочный<br/>текст<br/><i>Гл</i>"]'), 'mermaid: html-escape + <br/> for newline');
  ok(mmd.includes('n3["Без названия<br/><i>Гл</i>"]'), 'mermaid: empty title fallback');
  ok(mmd.includes('n1 -->|"Вариант #quot;1#quot;"| n2'), 'mermaid: edge label with escaped quotes');
  ok(mmd.includes('n2 --> n3'), 'mermaid: edge without label');
  ok(mmd.includes('n1 -.->|"Назад &lt;к&gt; старту"| n3'), 'mermaid: custom link dashed');
  ok(!mmd.includes('label || '), 'mermaid: no leftover source artifacts');
  // Ни одна строка не должна содержать сырую кавычку внутри "..."-подписи
  ok(!/\["[^"\]]*"[^"\]]*"\]/.test(mmd.replace(/#quot;/g, '')), 'mermaid: no unescaped quotes inside labels');
  // П9.2 п.4: требования и эффекты попадают в диаграмму
  const rich = exportToMermaid(
    [{ id: 1, title: 'А', chapter: 'Гл', requirements: [{ category: 'К', stat: 'Сила', type: 'number', operator: '>=', value: 5 }] },
     { id: 2, title: 'Б', chapter: 'Гл' }],
    [{ id: 'r1', from: 1, to: 2, label1: 'Шаг',
       requirements: [{ category: 'К', stat: 'Ум', type: 'number', operator: '>=', value: 2 }],
       consequences: [{ category: 'К', stat: 'Сила', value: 3 }, { category: 'К', stat: 'Дух', text: 'бодрость' }] }]);
  ok(rich.includes('Требования: Сила ≥ 5'), 'mermaid: node requirements in label');
  ok(rich.includes('Требования: Ум ≥ 2'), 'mermaid: edge requirements in label');
  ok(rich.includes('Эффекты: Сила: +3, Дух: бодрость'), 'mermaid: edge effects in label');

  // GraphML (з.8/П9.5): числовые id не роняют escapeXml; формат yFiles for HTML
  const gnodes = [
    { id: 1, title: 'Узел "A" & <b>', description: 'Опис <тест>', chapter: 'Глава 1. Детство', x: 100, y: 250, width: 320, height: 100 },
    { id: 2, title: 'Узел Б', chapter: '', x: 900, y: 250, width: 320, height: 100 },
  ];
  const gconns = [
    { id: 'x1', from: 1, to: 2, label1: 'Выбор & <путь>',
      requirements: [{ category: 'К', stat: 'Сила', type: 'number', operator: '>=', value: 5 }],
      consequences: [{ category: 'К', stat: 'Сила', value: 3 }, { category: 'К', stat: 'Дух', text: 'бодрость' }] },
    { id: 'x2', from: 1, to: 2, label1: 'Параллельный' }, // параллельное ребро — пути обязаны разойтись
  ];
  let gml = null;
  try { gml = exportToGraphML(gnodes, gconns); } catch (e) { fails.push('graphml: threw ' + e.message); }
  if (gml) {
    ok(gml.includes('<node id="n1">'), 'graphml: numeric id prefixed (NCName)');
    ok(gml.includes('<y:RectD X="100" Y="250" Width="320" Height="100"/>'), 'graphml: NodeGeometry RectD (yFiles for HTML)');
    ok(gml.includes('attr.name="NodeGeometry"') && gml.includes('yfiles-common/2.0/NodeGeometry'), 'graphml: NodeGeometry key with y:attr.uri');
    ok(gml.includes('xmlns:yjs="http://www.yworks.com/xml/yfiles-for-html/3.0/xaml"'), 'graphml: yfiles-for-html namespace');
    // П9.7: подпись узла размещается НА блоке (иначе чёрный текст вне тёмного блока «не виден»)
    ok(gml.includes('<y:Label Text="Узел &quot;A&quot; &amp; &lt;b&gt;" LayoutParameter="{x:Static yx:StretchNodeLabelModel.Center}">'), 'graphml: node label with Center layout');
    // П9.7: подпись ребра — на середине пути, не в начале
    ok(gml.includes('LayoutParameter="{x:Static yx:NinePositionsEdgeLabelModel.CenterCentered}"'), 'graphml: edge label CenterCentered');
    // П9.7: требования и эффекты в подписи ребра (переносы — &#10;)
    ok(gml.includes('Требования: Сила ≥ 5'), 'graphml: edge requirements in label');
    ok(gml.includes('Эффекты: Сила: +3, Дух: бодрость'), 'graphml: edge effects in label');
    ok(gml.includes('&#10;'), 'graphml: newlines encoded as &#10;');
    // П9.5: стиль подписи и узла — ИНЛАЙН (ссылки на SharedData вьюер не показывал)
    ok(!gml.includes('SharedData') && !gml.includes('GraphMLReference'), 'graphml: no SharedData/references — inline styles only');
    ok(gml.includes('<yjs:LabelStyle textFill="#FFF2F0E9"'), 'graphml: inline node label style');
    ok(gml.includes('<yjs:ShapeNodeStyle shape="ROUND_RECTANGLE"'), 'graphml: inline node style');
    ok(gml.includes('<yjs:PolylineEdgeStyle stroke="2px #FF9AA3C7">'), 'graphml: inline edge style with arrow');
    // П9.5: параллельные рёбра — разные пути (bends с разным y среднего сегмента)
    const bendYs = [...gml.matchAll(/<y:Bend Location="[0-9.]+,(-?[0-9.]+)"\/>/g)].map(m => m[1]);
    ok(bendYs.length === 8, 'graphml: both edges have 4 bends each');
    ok(new Set(bendYs).size > 2, 'graphml: parallel edges diverge (different bend y)');
    ok(gml.includes('<data key="a0">Узел &quot;A&quot; &amp; &lt;b&gt;</data>'), 'graphml: plain label attr for generic tools');
    ok(gml.includes('<data key="a1">Опис &lt;тест&gt;</data>'), 'graphml: description field');
    ok(gml.includes('<data key="a2">Глава 1. Детство</data>'), 'graphml: chapter value');
    ok(gml.includes('source="n1" target="n2"'), 'graphml: edge endpoints prefixed');
    ok(gml.includes('<data key="a3">100</data>') && gml.includes('<data key="a4">250</data>'), 'graphml: plain x/y for Gephi');
    ok(gml.split('\n').every(l => !l.includes('undefined')), 'graphml: no undefined leaks');
  }

  // Twine (з.8): числовые id, дубли заголовков → уникальные пассажи, ссылки совпадают с заголовками
  const tnodes = [
    { id: 1, title: 'Сцена', chapter: 'Глава 1. Детство', description: 'Начало', achievements: [{ text: 'Ачивка' }] },
    { id: 2, title: 'Сцена', chapter: 'Глава 1. Детство' }, // дубль имени
    { id: 3, title: '[Финал] с|палками', chapter: '' },
  ];
  const tconns = [
    { id: 't1', from: 1, to: 2, label1: 'Дальше' },
    { id: 't1b', from: 1, to: 2, label1: 'Дальше' }, // дубль варианта (параллельная связь)
    { id: 't2', from: 2, to: 3, label1: '' },
  ];
  let twee = null;
  try { twee = exportToTwine(tnodes, tconns, 'Тест'); } catch (e) { fails.push('twine: threw ' + e.message); }
  if (twee) {
    ok(twee.includes(':: StoryTitle'), 'twine: StoryTitle');
    ok(twee.includes(':: Сцена [chapter-Глава-1.-Детство]'), 'twine: passage + tag without spaces');
    ok(twee.includes(':: Сцена (2) [chapter-Глава-1.-Детство]'), 'twine: duplicate title got unique name');
    ok(twee.includes('[[Дальше|Сцена (2)]]'), 'twine: link targets the unique passage name');
    ok((twee.match(/\[\[Дальше\|Сцена \(2\)\]\]/g) || []).length === 1, 'twine: parallel links deduplicated (П9.2 п.7)');
    ok(twee.includes(":: Финал спалками"), 'twine: passage name sanitized ([]| removed)');
    ok(twee.includes("''Сцена''"), 'twine: title in passage body (П9.2 п.7)');
    ok(twee.includes('* Ачивка'), 'twine: achievement text field');
    ok(twee.includes('//Конец пути//'), 'twine: dead-end marker');
    // Каждая ссылка [[..|имя]] ведёт на существующий пассаж
    const passages = new Set([...twee.matchAll(/^:: (.+?)(?: \[.*\])?$/gm)].map(m => m[1]));
    const links = [...twee.matchAll(/\[\[[^\]|]*\|([^\]]+)\]\]/g)].map(m => m[1]);
    ok(links.every(l => passages.has(l)), 'twine: every link resolves to a passage');
  }

  if (fails.length) { console.error('FAIL:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('✓ Mermaid functional OK (12 checks)');
  console.log('✓ GraphML functional OK (21 checks)');
  console.log('✓ Twine functional OK (10 checks)');
  console.log('\nPASS: export modules structure + functional');
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
