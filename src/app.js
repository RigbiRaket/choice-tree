// src/app.js — точка входа: склейка модулей и инициализация (этап 1.3)
import {installErrorHandler} from './core/errors.js';
import {computeContentBounds,exportSvgVector} from './core/canvas.js';
import {applyStaticTexts} from './i18n/ru.js';
import {Node,Connection} from './model/entities.js';
import {rebuildInitialStats,getStatSchemaForChapter} from './model/schema.js';
import {getPathsToNode,getPathsToNodeAsync,getInConnsOrdered,getOutConnsOrdered} from './model/livegraph.js';
import {initPathfinderWorker} from './model/pathfinder-async.js';
import {onModelChange,emitModelChange} from './model/events.js';
import {autoLayout} from './render/layout.js';
import {render as _render,_resetHighlightVisuals,syncGraphVisualStates,setGraphProblemVisualState} from './render/svg.js';
import {scheduleMinimap,attachMinimapClickHandler,initMinimapDock,updateMinimap,setMinimapDockOpen,setMinimapPinned,setMinimapMode,setMinimapHoverEnabled,syncMinimapUI,normalizeMinimapSettings,setMinimapLayoutOverride,getMinimapLayoutOverride} from './render/minimap.js';
import {S} from './state.js';
import {updateTransform} from './ui/dom.js';
import {applyPalette} from './ui/palette.js';
import {showPathVariants,showAchievementSpecificPaths} from './ui/pathpanel.js';
import {commitHistory,resetHistory,undo,redo,flushPendingSaves} from './ui/history.js';
import {createChildNode,createParallelConnectionFromContext,connectById,deleteNodeConfirm} from './ui/nodeops.js';
import {initDiagnostics,invalidateDiagnostics} from './ui/diagnostics.js';
import {initWalkthroughPanel,resetWalkthrough} from './ui/walkthrough.js';
import {initPWA} from './pwa/pwa.js';
// Модули с только top-level подписками на DOM-события:
import './ui/settings.js';
import {syncEditorPanelMode} from './ui/editormode.js';
import './ui/numbersteppers.js';
import {editNode,editConnection,reorderConn,renderReqEditor,addRequirementToEntity} from './ui/editors.js';
import './ui/search.js';
import {maybeRestoreAutosave,serializeProject,serializeProjectEnvelope,applyProjectData} from './ui/fileio.js';
import './ui/favoritepaths.js';
import {maybeImportFromHash} from './ui/share.js';
import {encodeStateToHash,decodeStateFromHash,buildShareUrl} from './core/share.js';
import {exportToMermaid} from './export/mermaid.js';
import {exportToGraphML} from './export/graphml.js';
import {exportToTwine} from './export/twine.js';
import {exportToXlsx} from './export/xlsx.js';
import './ui/toolbar.js';
import './ui/interactions.js';
import {initZoomControl,syncZoomControl,setCanvasScaleAtCenter,getCanvasScale,normalizeZoomControlSettings,syncZoomControlLayout} from './ui/zoomcontrols.js';
import {initIconTooltips} from './ui/nodetooltip.js';
import {initControlPrimitives} from './ui/primitives.js';
import {initPanelLayoutManager,requestPanelLayout,whenPanelLayoutStable,getPanelLayoutSnapshot,panelRectsOverlap,setInspectorIntent,setInspectorActive,getInspectorPairState,getEffectsWorkspaceState,getPathLayoutState,getMinimapLayoutState,setUtilityPanelOpen,setUtilityActive,getUtilityStackState,prefersReducedMotion,getPanelMotionState} from './ui/panellayout.js';

function render(){
  _render(toggleChapterCollapse,showPathVariants,_resetHighlightVisuals,scheduleMinimap,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm);
  if(S.fx.syncDescriptionToggles)S.fx.syncDescriptionToggles();
  if(S.fx.syncToolbarState)S.fx.syncToolbarState();}

function toggleChapterCollapse(chName){
  S.collapsedChapters.has(chName)?S.collapsedChapters.delete(chName):S.collapsedChapters.add(chName);
  emitModelChange();
  commitHistory(S.collapsedChapters.has(chName)?'Свернуть главу':'Развернуть главу');}

function init(){
  // Этап 2.5: любые необработанные ошибки — баннер + отчёт (стек, проект, версия)
  installErrorHandler({
    appName:'decision-tree',
    version:'2.5',
    getState:()=>({project:serializeProject(),ui:{selectedNodeId:S.selectedNodeId,scale:S.scale}})});
  // Этап 6.3: инициализация pathfinder worker для асинхронного поиска путей
  initPathfinderWorker();
  S.fx.render=render; // поздняя ссылка для модулей ui/ и render/ (palette.js, layout.js и др.)
  S.fx.autoLayout=autoLayout;
  S.fx.renderReqEditor=renderReqEditor;
  S.fx.addRequirementToEntity=addRequirementToEntity;
  S.fx.showAchievementSpecificPaths=showAchievementSpecificPaths;
  S.fx.syncEditorPanelMode=syncEditorPanelMode;
  S.fx.syncGraphVisualStates=syncGraphVisualStates;
  S.fx.setGraphProblemVisualState=setGraphProblemVisualState;
  // Этап 1.4: модель оповещает подписчиков — все мутации зовут emitModelChange(),
  // а layout+render+пересчёт путей выполняются этой единственной подпиской.
  onModelChange(()=>{
    if(S._connectionPresentationOnly){
      S._connectionPresentationOnly=false;
      render();
      return;}
    autoLayout();});
  // Этап 6.1: инвалидация кэша диагностики при изменениях модели
  onModelChange(invalidateDiagnostics);
  // Модельная правка сбрасывает прохождение, но presentation-only undo/redo
  // (например, скрытие «Текущих эффектов») сохраняет сессию.
  onModelChange(()=>{if(S._preserveWalkthroughOnce){S._preserveWalkthroughOnce=false;return;}resetWalkthrough();});
  document.body.classList.add('dark-theme');
  document.documentElement.dataset.theme='dark';
  S.isDarkMode=true;
  S.paletteEditTheme='dark';
  applyStaticTexts(); // словарь (этап 5.1): статические тексты шаблона из i18n/ru.js
  initIconTooltips(); // Phase 2: shared accessible tooltip for static + dynamic icon controls
  initControlPrimitives(); // Phase 3: unified controls + keyboard-safe dropdown primitives
  initPanelLayoutManager(); // Phase 5: centralized deterministic Constrained Workbench Layout
  if(!S.nodes.length)S.nodes.push(new Node(1,180,320,'Корневой блок','Глава'));
  initZoomControl();updateTransform();applyPalette();autoLayout();
  initMinimapDock();
  attachMinimapClickHandler();
  initDiagnostics(); // этап 6.1: инициализация панели диагностики
  initWalkthroughPanel(); // этап 6.2: инициализация панели прохождения
  resetHistory('Открытие');
  // Этап 7.1: PWA — манифест (Blob URL) + регистрация service worker (http/https)
  initPWA();
  // Этап 7.2: открытие по share-ссылке = импорт из #hash; если ссылка сработала,
  // автосейв не предлагаем — пользователь явно открыл конкретный проект.
  if(maybeImportFromHash())return;
  // Автосейв (этап 2.3): если вкладка закрылась без сохранения — предложить восстановление
  maybeRestoreAutosave();}
init();

// Публичные диагностические хуки: после бандлинга в IIFE
// всё оказывается в замыкании, поэтому явно пробрасываем в window.
if (typeof window !== 'undefined') {
  window.Node = Node;
  window.Connection = Connection;
  Object.defineProperties(window, {
    nodes: { get: () => S.nodes, set: v => { S.nodes = v; } },
    connections: { get: () => S.connections, set: v => { S.connections = v; } },
    chapterSettings: { get: () => S.chapterSettings, set: v => { S.chapterSettings = v; } },
    selectedNodeId: { get: () => S.selectedNodeId, set: v => { S.selectedNodeId = v; } },
    favoritePaths: { get: () => S.favoritePaths, set: v => { S.favoritePaths = v; } },
    activePathHash: { get: () => S.activePathHash, set: v => { S.activePathHash = v; } },
  });
  window.rebuildInitialStats = rebuildInitialStats;
  window.autoLayout = autoLayout;
  window.getPathsToNode = getPathsToNode;
  window.getPathsToNodeAsync = getPathsToNodeAsync;
  window.getInConnsOrdered = getInConnsOrdered;
  window.getOutConnsOrdered = getOutConnsOrdered;
  window.reorderConn = reorderConn;
  window.editNode = editNode;
  window.editConnection = editConnection;
  window.serializeProject = serializeProject;
  window.serializeProjectEnvelope = serializeProjectEnvelope;
  window.applyProjectData = applyProjectData;
  window.flushPendingSaves = flushPendingSaves;
  window.__cc = { computeContentBounds, exportSvgVector };
  window.__minimap={updateMinimap,setMinimapDockOpen,setMinimapPinned,setMinimapMode,setMinimapHoverEnabled,syncMinimapUI,normalizeMinimapSettings,setMinimapLayoutOverride,getMinimapLayoutOverride};
  window.__zoom={getScale:getCanvasScale,setScaleAtCenter:setCanvasScaleAtCenter,sync:syncZoomControl,layout:syncZoomControlLayout,normalizeSettings:normalizeZoomControlSettings};
  window.__panelLayout={request:requestPanelLayout,stable:whenPanelLayoutStable,snapshot:getPanelLayoutSnapshot,overlaps:panelRectsOverlap,setInspectorIntent,setInspectorActive,inspectorPair:getInspectorPairState,effectsWorkspace:getEffectsWorkspaceState,pathLayout:getPathLayoutState,minimapLayout:getMinimapLayoutState,setUtilityPanelOpen,setUtilityActive,utilityStack:getUtilityStackState,prefersReducedMotion,motion:getPanelMotionState};
  window.__graphVisuals={sync:syncGraphVisualStates,setProblemState:setGraphProblemVisualState};
  window.showPathVariants = showPathVariants;
  window.undo = undo;
  window.redo = redo;
  window.commitHistory = commitHistory;
  window.createChildNode = createChildNode;
  window.createParallelConnectionFromContext = createParallelConnectionFromContext;
  window.connectById = connectById;
  window.deleteNodeConfirm = deleteNodeConfirm;
  window.exportToMermaid = exportToMermaid;
  window.exportToGraphML = exportToGraphML;
  window.exportToTwine = exportToTwine;
  window.exportToXlsx = exportToXlsx;
  window.encodeStateToHash = encodeStateToHash;
  window.decodeStateFromHash = decodeStateFromHash;
  window.buildShareUrl = buildShareUrl;
}
