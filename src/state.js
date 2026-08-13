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
  // Сохраняемый вид управления масштабом (задачи 4.2–4.3). Сам текущий
  // zoom остаётся состоянием камеры и в проект не записывается.
  zoomControlSettings: { mode: 'slider', visible: true },
  // Phase 5: only explicit Panel/Layout user intent is persisted. Computed geometry is transient.
  panelLayoutSettings: { density: 'regular', preferredWidths: {}, dockSides: {}, collapsed: {}, selectedUtilityTab: null, floatingAnchors: {} },
  // Сохраняемые настройки мини-карты (задачи 3.2–3.5). Кратковременная
  // открытость по hover/focus сюда не входит и остаётся сеансовной.
  minimapSettings: {
    mode: 'docked',
    pinned: false,
    hoverEnabled: true,
    floating: {x: 760, y: 100, width: 280, height: 190},
  },
  isDraggingCanvas: false,
  isDarkMode: true,
  _currentConnIdx: 0,
  _suppressNavReset: false,
  allDescExpanded: false,
  // Сеансовное массовое раскрытие описаний связей. Не сериализуется в JSON:
  // кнопка меняет только представление SVG и не запускает autoLayout.
  allConnDescExpanded: false,
  allSpoilersVisible: false,
  showAllStats: false,
  // Задача 9.5: видимость блока «Текущие эффекты» в режиме прохождения.
  // Это пользовательская настройка проекта, участвует в JSON и undo/redo.
  walkthroughStatsVisible: true,
  // v53: the Tree toolbar mirrors Kanban with a home action + tool brand.
  // The brand title can be hidden independently; the home action/icon remain visible.
  toolbarToolNameVisible: true,
  // Post-master E5: compact toolbar labels are OFF by default; persisted per project.
  toolbarLabelsVisible: false,
  // Package-2 follow-up: framed toolbar groups keep captions by default, but the
  // owner can hide only the captions while preserving the visual group frames.
  toolbarGroupCaptionsVisible: true,
  // Одноразовый флаг для чисто визуального раскрытия эффектов: модель и
  // автосохранение получают событие, но координаты блоков не пересчитываются.
  _connectionPresentationOnly:false,
  // Presentation-only undo/redo не должен сбрасывать активное прохождение.
  _preserveWalkthroughOnce:false,
  achsHidden: false, // П6 v3 п.7: скрыть плашки достижений на канвасе
  allReqsVisible: true,
  selectedNodeId: null,
  // Phase 10: transient graph visual channels. They are presentation-only and
  // deliberately never serialized into project JSON/history. Selection remains
  // the semantic state; keyboard focus/problem overlays are independent layers.
  graphKeyboardFocusNodeId: null,
  graphKeyboardFocusConnId: null,
  graphProblemSeverityByNodeId: new Map(),
  graphSelectedProblemNodeId: null,
  activePathHash: null,
  // Сеансовный визуальный тон выбранного маршрута: обычный, поиск по эффектам
  // или максимум достижений. В json и историю не входит.
  activePathTone: 'default',
  // Последний фактически выбранный объект пути. Нужен, когда специализированный
  // поиск эффекта нашёл маршрут за пределами обрезанного общего списка путей.
  // Состояние сеансовное: не сериализуется и не входит в undo/redo.
  activePathSnapshot: null,
  // Post-master D3: transient Path presentation mode. Never serialized/history.
  // 'neutral' = ordinary specific path, 'all' = all matching paths,
  // 'maxAchievements' = one best achievement route.
  pathDisplayMode: 'neutral',
  // Именованные маршруты проекта (задача 5.5). В отличие от активной подсветки,
  // сохраняются в JSON, share, autosave и снимках истории.
  favoritePaths: [],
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
  // Post-master C1: individual description expansion recenters the block by default.
  // Project setting; camera coordinates themselves remain session-only.
  centerNodeOnDescriptionExpand: true,
  // Задача 11.1: редакторы блока/связи/критериев могут работать как
  // центрированные окна поверх холста. Настройка является частью проекта.
  uiEditorPanelsModal: false,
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
