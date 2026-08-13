// @ts-check
/** Экспорт дерева в GraphML */
import { formatRequirements } from '../model/stats.js';

/**
 * Экспортирует дерево в GraphML-формат yFiles for HTML 2.0+ (П9.4/П9.5 п.2).
 * Структура выверена по образцу vьюера yfiles.com/demos/view/graphml
 * (yWorks/yfiles-for-html-demos → demos/view/graphml/resources/sample-graph.graphml):
 * — геометрия узла: <data NodeGeometry><y:RectD X Y Width Height/></data>;
 * — подпись узла: NodeLabels → x:List → y:Label с ИНЛАЙН-стилем
 *   (yjs:LabelStyle в y:Label.Style — П9.5: подпись через GraphMLReference на
 *   стиль из SharedData вьюер НЕ отображал, у блоков «ничего не было»);
 * — стиль узла/ребра: ИНЛАЙН yjs:ShapeNodeStyle / yjs:PolylineEdgeStyle
 *   (как у простого узла n1 образца), НЕ ссылки на SharedData;
 * — рёбра: y:Bend-путь в EdgeGeometry (d7) — колени в серединном коридоре
 *   между колонками, разнесённые по вертикали (П9.5: без bends вьюер вёл ВСЕ
 *   параллельные рёбра пары по одной прямой — «связи превращаются в одну»);
 * — простые data-ключи label/description/chapter/x/y — для Gephi/generic.
 * @param {import('../model/types.js').TreeNode[]} nodes
 * @param {import('../model/types.js').TreeConnection[]} connections
 * @returns {string}
 */
export function exportToGraphML(nodes, connections) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    '<graphml xsi:schemaLocation="http://graphml.graphdrawing.org/xmlns http://www.yworks.com/xml/schema/graphml.html/2.0/ygraphml.xsd " xmlns="http://graphml.graphdrawing.org/xmlns" xmlns:yx="http://www.yworks.com/xml/yfiles-common/4.0" xmlns:y="http://www.yworks.com/xml/yfiles-common/3.0" xmlns:x="http://www.yworks.com/xml/yfiles-common/markup/3.0" xmlns:yjs="http://www.yworks.com/xml/yfiles-for-html/3.0/xaml" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    '  <key id="d1" for="node" attr.name="NodeLabels" y:attr.uri="http://www.yworks.com/xml/yfiles-common/2.0/NodeLabels"/>',
    '  <key id="d2" for="node" attr.name="NodeGeometry" y:attr.uri="http://www.yworks.com/xml/yfiles-common/2.0/NodeGeometry"/>',
    '  <key id="d4" for="node" attr.name="NodeStyle" y:attr.uri="http://www.yworks.com/xml/yfiles-common/2.0/NodeStyle"/>',
    '  <key id="d6" for="edge" attr.name="EdgeLabels" y:attr.uri="http://www.yworks.com/xml/yfiles-common/2.0/EdgeLabels"/>',
    '  <key id="d7" for="edge" attr.name="EdgeGeometry" y:attr.uri="http://www.yworks.com/xml/yfiles-common/2.0/EdgeGeometry"/>',
    '  <key id="d8" for="edge" attr.name="EdgeStyle" y:attr.uri="http://www.yworks.com/xml/yfiles-common/2.0/EdgeStyle"/>',
    '  <key id="a0" for="node" attr.name="label" attr.type="string"/>',
    '  <key id="a1" for="node" attr.name="description" attr.type="string"/>',
    '  <key id="a2" for="node" attr.name="chapter" attr.type="string"/>',
    '  <key id="a3" for="node" attr.name="x" attr.type="double"/>',
    '  <key id="a4" for="node" attr.name="y" attr.type="double"/>',
    '  <key id="a5" for="edge" attr.name="label" attr.type="string"/>',
    '  <key id="a6" for="edge" attr.name="description" attr.type="string"/>',
    '  <key id="a7" for="node" attr.name="achievements" attr.type="string"/>',
    '  <graph id="G" edgedefault="directed">',
  ];

  // id узла числовой — в XML-id префиксуем букву (NCName не может начинаться с цифры)
  const xmlId = id => 'n' + String(id);
  const geo = new Map(); // id -> {x,y,w,h} для расчёта путей рёбер
  nodes.forEach(node => {
    const x = Number(node.x) || 0, y = Number(node.y) || 0;
    const w = Number(node.width) || 320, h = Number(node.height) || 100;
    geo.set(node.id, { x, y, w, h });
    const plainLabel=escapeXml(String(node.title||''));
    const labelParts=[String(node.title||'')];
    (node.achievements||[]).forEach(ach=>{if(ach?.text){let line='🏆 '+ach.text;if(ach.requirements?.length)line+=' | Требования: '+formatRequirements(ach.requirements);labelParts.push(line);}});
    const label = escapeXml(labelParts.join('\n')).replace(/\n/g,'&#10;');
    lines.push(`    <node id="${escapeXml(xmlId(node.id))}">`);
    lines.push(`      <data key="d2">`);
    lines.push(`        <y:RectD X="${x}" Y="${y}" Width="${w}" Height="${h}"/>`);
    lines.push(`      </data>`);
    if (label) {
      // П9.7: LayoutParameter обязателен — без него вьюер кладёт подпись по
      // дефолтной модели (за пределами тёмного блока текст чёрный и «не виден»).
      // StretchNodeLabelModel.Center растягивает подпись НА блок — фон блока
      // тёмный, поэтому textFill светлый.
      lines.push(`      <data key="d1">`);
      lines.push(`        <x:List>`);
      lines.push(`          <y:Label Text="${label}" LayoutParameter="{x:Static yx:StretchNodeLabelModel.Center}">`);
      lines.push(`            <y:Label.Style>`);
      lines.push(`              <yjs:LabelStyle textFill="#FFF2F0E9" verticalTextAlignment="CENTER" horizontalTextAlignment="CENTER" wrapping="WRAP_WORD">`);
      lines.push(`                <yjs:LabelStyle.font>`);
      // П9.7.1: 16px — заголовок блока читаем на обзорном масштабе (12px терялся)
      lines.push(`                  <yjs:Font fontSize="16"/>`);
      lines.push(`                </yjs:LabelStyle.font>`);
      lines.push(`              </yjs:LabelStyle>`);
      lines.push(`            </y:Label.Style>`);
      lines.push(`          </y:Label>`);
      lines.push(`        </x:List>`);
      lines.push(`      </data>`);
    }
    lines.push(`      <data key="d4">`);
    lines.push(`        <yjs:ShapeNodeStyle shape="ROUND_RECTANGLE" fill="#FF1E2440" stroke="#FF3D4570"/>`);
    lines.push(`      </data>`);
    lines.push(`      <data key="a0">${plainLabel}</data>`);
    if (node.description) {
      lines.push(`      <data key="a1">${escapeXml(node.description)}</data>`);
    }
    if (node.chapter !== undefined && node.chapter !== null && node.chapter !== '') {
      lines.push(`      <data key="a2">${escapeXml(node.chapter)}</data>`);
    }
    const achData=(node.achievements||[]).filter(a=>a?.text).map(a=>a.text+(a.requirements?.length?' | Требования: '+formatRequirements(a.requirements):'')).join('\n');
    if(achData)lines.push(`      <data key="a7">${escapeXml(achData)}</data>`);
    lines.push(`      <data key="a3">${x}</data>`);
    lines.push(`      <data key="a4">${y}</data>`);
    lines.push(`    </node>`);
  });

  // Параллельные рёбра одной пары нумеруем, чтобы развести их пути по вертикали
  const pairSeq = new Map();
  const pairTotal = new Map();
  connections.forEach(c => {
    const k = String(c.from) + '>' + String(c.to);
    pairTotal.set(k, (pairTotal.get(k) || 0) + 1);
  });

  connections.forEach((conn, idx) => {
    const edgeId = `e${idx + 1}`;
    // П9.7: подпись ребра несёт и требования/эффекты (как чипы на канвасе)
    const parts = [];
    if (conn.label1) parts.push(String(conn.label1));
    if (conn.description && String(conn.description).trim()) parts.push('Описание: ' + String(conn.description).trim());
    if (conn.requirements && conn.requirements.length)
      parts.push('Требования: ' + formatRequirements(conn.requirements));
    const effs = formatConsequences(conn.consequences);
    if (effs) parts.push(effs);
    // Перенос строки в XML-атрибуте нормализуется парсером в пробел — кодируем &#10;
    const label = parts.length ? escapeXml(parts.join('\n')).replace(/\n/g, '&#10;') : '';
    lines.push(`    <edge id="${edgeId}" source="${escapeXml(xmlId(conn.from))}" target="${escapeXml(xmlId(conn.to))}">`);
    // Путь ребра (П9.5 п.2): Z-образный, как на канвасе — выход вправо, вилка,
    // средний горизонтальный сегмент (на нём подпись), слияние, вход слева.
    // Параллельные рёбра пары получают РАЗНЫЙ y среднего сегмента (offset) —
    // без этого вьюер вёл их по одной прямой и «все связи превращались в одну».
    const g1 = geo.get(conn.from), g2 = geo.get(conn.to);
    if (g1 && g2) {
      const k = String(conn.from) + '>' + String(conn.to);
      const i = pairSeq.get(k) || 0;
      pairSeq.set(k, i + 1);
      const n = pairTotal.get(k) || 1;
      // П9.7.1: шаг разброса 90px — подписи с требованиями/эффектами занимают
      // 2–3 строки (~50px высотой), при 40px они заходили под соседние блоки
      const off = n > 1 ? (i - (n - 1) / 2) * 90 : 0;
      const sx = g1.x + g1.w, sy = g1.y + g1.h / 2;
      const tx = g2.x, ty = g2.y + g2.h / 2;
      const forkX = sx + Math.max(24, (tx - sx) * 0.18);
      const mergeX = tx - Math.max(24, (tx - sx) * 0.18);
      const midY = (sy + ty) / 2 + off;
      lines.push(`      <data key="d7">`);
      lines.push(`        <x:List>`);
      lines.push(`          <y:Bend Location="${forkX},${sy}"/>`);
      lines.push(`          <y:Bend Location="${forkX},${midY}"/>`);
      lines.push(`          <y:Bend Location="${mergeX},${midY}"/>`);
      lines.push(`          <y:Bend Location="${mergeX},${ty}"/>`);
      lines.push(`        </x:List>`);
      lines.push(`      </data>`);
    }
    if (label) {
      // П9.7: без LayoutParameter вьюер кладёт ВСЕ подписи в начало ребра —
      // у пары с параллельными связями они смешивались в одну кучу у источника.
      // CenterCentered ставит подпись на середину пути (средний сегмент,
      // который у параллельных рёбер разнесён по вертикали — подписи различимы).
      lines.push(`      <data key="d6">`);
      lines.push(`        <x:List>`);
      lines.push(`          <y:Label Text="${label}" LayoutParameter="{x:Static yx:NinePositionsEdgeLabelModel.CenterCentered}">`);
      lines.push(`            <y:Label.Style>`);
      lines.push(`              <yjs:LabelStyle backgroundFill="#FFF4F2EA" textFill="#FF333333">`);
      lines.push(`                <yjs:LabelStyle.font>`);
      lines.push(`                  <yjs:Font fontSize="11"/>`);
      lines.push(`                </yjs:LabelStyle.font>`);
      lines.push(`              </yjs:LabelStyle>`);
      lines.push(`            </y:Label.Style>`);
      lines.push(`          </y:Label>`);
      lines.push(`        </x:List>`);
      lines.push(`      </data>`);
      lines.push(`      <data key="a5">${label}</data>`);
    }
    if (conn.description && String(conn.description).trim()) lines.push(`      <data key="a6">${escapeXml(conn.description)}</data>`);
    lines.push(`      <data key="d8">`);
    if (conn.isCustomLink) {
      lines.push(`        <yjs:PolylineEdgeStyle>`);
      lines.push(`          <yjs:PolylineEdgeStyle.stroke>`);
      lines.push(`            <yjs:Stroke fill="#FF6B74A0" thickness="2">`);
      lines.push(`              <yjs:Stroke.dashStyle>`);
      lines.push(`                <yjs:DashStyle dashes="3 2" offset="0"/>`);
      lines.push(`              </yjs:Stroke.dashStyle>`);
      lines.push(`            </yjs:Stroke>`);
      lines.push(`          </yjs:PolylineEdgeStyle.stroke>`);
      lines.push(`          <yjs:PolylineEdgeStyle.targetArrow>`);
      lines.push(`            <yjs:Arrow fill="#FF6B74A0" type="TRIANGLE"/>`);
      lines.push(`          </yjs:PolylineEdgeStyle.targetArrow>`);
      lines.push(`        </yjs:PolylineEdgeStyle>`);
    } else {
      lines.push(`        <yjs:PolylineEdgeStyle stroke="2px #FF9AA3C7">`);
      lines.push(`          <yjs:PolylineEdgeStyle.targetArrow>`);
      lines.push(`            <yjs:Arrow fill="#FF9AA3C7" type="TRIANGLE"/>`);
      lines.push(`          </yjs:PolylineEdgeStyle.targetArrow>`);
      lines.push(`        </yjs:PolylineEdgeStyle>`);
    }
    lines.push(`      </data>`);
    lines.push(`    </edge>`);
  });

  lines.push('  </graph>');
  lines.push('</graphml>');

  return lines.join('\n');
}

/**
 * Короткая сводка эффектов связи: «Эффекты: Стат: +5, Стат: текст» (как в Mermaid)
 * @param {import('../model/types.js').Consequence[]|undefined|null} cs
 * @returns {string}
 */
function formatConsequences(cs) {
  if (!cs || !cs.length) return '';
  const parts = [];
  cs.forEach(e => {
    if (!e || !e.stat) return;
    const num = (typeof e.value === 'number' && e.value !== 0) ? (e.value > 0 ? '+' + e.value : String(e.value)) : '';
    const txt = (e.text && String(e.text).trim()) ? String(e.text).trim() : '';
    if (num) parts.push(`${e.stat}: ${num}`);
    if (txt) parts.push(`${e.stat}: ${txt}`);
  });
  return parts.length ? 'Эффекты: ' + parts.join(', ') : '';
}

/**
 * Экранирует спецсимволы для XML. Принимает любое значение: id узлов числовые,
 * а `Number.replace` не существует — это и был краш из отчёта владельца
 * (Проблемы9 з.8: «TypeError: text.replace is not a function»).
 * @param {unknown} text
 * @returns {string}
 */
function escapeXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
