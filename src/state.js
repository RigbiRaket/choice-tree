// Общее мутируемое состояние приложения (этап 1.3).
// Все модули читают и пишут состояние только через этот объект.
// S.fx — поздние ссылки на функции app-уровня (заполняются в app.js),
// чтобы модули могли вызывать autoLayout/commitHistory без циклических импортов.
export const S = {
  nodes: [],
  connections: [],
  canvasOffsetX: 0,
  canvasOffsetY: 0,
  scale: 1,
  isDraggingCanvas: false,
  isDarkMode: true,
  _currentConnIdx: 0,
  _suppressNavReset: false,
  allDescExpanded: false,
  allSpoilersVisible: false,
  showAllStats: false,
  achsHidden: false, // П6 v3 п.7: скрыть плашки достижений на канвасе
  allReqsVisible: true,
  selectedNodeId: null,
  activePathHash: null,
  _lastForceConnId: null,
  collapsedChapters: new Set(),
  chapterSettings: {},
  // Термины предметной области (этап 5.1): переопределения пользователя,
  // сохраняются в файл проекта; дефолты — src/i18n/ru.js DEFAULT_TERMS
  projectTerms: {},
  initialStats: {},
  currentEditingNode: null,
  currentEditingConn: null,
  // Стек undo/redo живёт в core/history (этап 2.1) — см. ui/history.js
  nodeById: new Map(),
  connById: new Map(),
  outConnsMap: new Map(),
  inConnsMap: new Map(),
  treeChildrenMap: new Map(),
  _pathStructSig: '',
  uiHideId: false,
  uiHideBtns: false,
  uiHideTop: false,
  pathFilterAvailable: false,
  pathFilterUnavailable: false,
  pathKeyFilters: [],
  excludedAchievements: [], // ключи "nodeId::achIdx" (Проблемы4 п.3-5: адресуют конкретное достижение)
  includedAchievements: [], // ключи "nodeId::achIdx" — пути обязаны содержать эти достижения
  showKeyEventSearch: false,
  showExcludeAchSearch: false,
  showIncludeAchSearch: false,
  _connUIBounds: [],
  _clipboard: null,
  // Палитра: наполняется в app.js после определения DEFAULT_PALETTE_* (см. initPaletteState)
  paletteData: null,
  paletteEditTheme: 'dark',
  chapterNodePalettes: {dark:{},light:{}},
  chapterHueOverrides: {dark:{},light:{}},
  paletteChapterSel: null,
  paletteNodeChapterSel: null,
  paletteNodeInheritSel: null,
  paletteNodeInheritActive: false,
  fx: {},   // {autoLayout, render, commitHistory, showPathVariants, clearHighlight, ...}
};

// Хелперы, зависящие только от S (используются несколькими модулями)
export const getChapterList = () => [...new Set(S.nodes.map(n => n.chapter))];
