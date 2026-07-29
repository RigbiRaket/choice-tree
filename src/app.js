// src/app.js — точка входа: склейка модулей и инициализация (этап 1.3)
import {installErrorHandler} from './core/errors.js';
import {computeContentBounds,exportSvgVector} from './core/canvas.js';
import {applyStaticTexts} from './i18n/ru.js';
import {Node,Connection} from './model/entities.js';
import {rebuildInitialStats,getStatSchemaForChapter} from './model/schema.js';
import {getPathsToNode,getPathsToNodeAsync,getInConnsOrdered} from './model/livegraph.js';
import {initPathfinderWorker} from './model/pathfinder-async.js';
import {onModelChange,emitModelChange} from './model/events.js';
import {autoLayout} from './render/layout.js';
import {render as _render,_resetHighlightVisuals} from './render/svg.js';
import {scheduleMinimap,attachMinimapClickHandler} from './render/minimap.js';
import {S} from './state.js';
import {updateTransform} from './ui/dom.js';
import {applyPalette} from './ui/palette.js';
import {showPathVariants} from './ui/pathpanel.js';
import {commitHistory,resetHistory,undo,redo} from './ui/history.js';
import {createChildNode,connectById,deleteNodeConfirm} from './ui/nodeops.js';
import {initDiagnostics,invalidateDiagnostics} from './ui/diagnostics.js';
import {initWalkthroughPanel,resetWalkthrough} from './ui/walkthrough.js';
import {initPWA} from './pwa/pwa.js';
// Модули с только top-level подписками на DOM-события:
import './ui/settings.js';
import {reorderConn} from './ui/editors.js';
import './ui/search.js';
import {maybeRestoreAutosave,serializeProject} from './ui/fileio.js';
import {maybeImportFromHash} from './ui/share.js';
import {encodeStateToHash,decodeStateFromHash,buildShareUrl} from './core/share.js';
import {exportToMermaid} from './export/mermaid.js';
import {exportToGraphML} from './export/graphml.js';
import {exportToTwine} from './export/twine.js';
import './ui/toolbar.js';
import './ui/interactions.js';

function render(){
  _render(toggleChapterCollapse,showPathVariants,_resetHighlightVisuals,scheduleMinimap,autoLayout,commitHistory,createChildNode,connectById,deleteNodeConfirm);}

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
  // Этап 1.4: модель оповещает подписчиков — все мутации зовут emitModelChange(),
  // а layout+render+пересчёт путей выполняются этой единственной подпиской.
  onModelChange(autoLayout);
  // Этап 6.1: инвалидация кэша диагностики при изменениях модели
  onModelChange(invalidateDiagnostics);
  // Этап 6.2: сброс состояния прохождения при изменениях модели
  onModelChange(resetWalkthrough);
  document.body.classList.add('dark-theme');
  S.isDarkMode=true;
  S.paletteEditTheme='dark';
  applyStaticTexts(); // словарь (этап 5.1): статические тексты шаблона из i18n/ru.js
  if(!S.nodes.length)S.nodes.push(new Node(1,180,320,'Корневой блок','Глава'));
  updateTransform();applyPalette();autoLayout();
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

// Экспорт для браузерных тестов (tests/browser.cjs): после бандлинга в IIFE
// всё оказывается в замыкании, поэтому явно пробрасываем в window.
if (typeof window !== 'undefined') {
  window.Node = Node;
  window.Connection = Connection;
  Object.defineProperties(window, {
    nodes: { get: () => S.nodes, set: v => { S.nodes = v; } },
    connections: { get: () => S.connections, set: v => { S.connections = v; } },
    chapterSettings: { get: () => S.chapterSettings, set: v => { S.chapterSettings = v; } },
    selectedNodeId: { get: () => S.selectedNodeId, set: v => { S.selectedNodeId = v; } },
  });
  window.rebuildInitialStats = rebuildInitialStats;
  window.autoLayout = autoLayout;
  window.getPathsToNode = getPathsToNode;
  window.getPathsToNodeAsync = getPathsToNodeAsync;
  window.getInConnsOrdered = getInConnsOrdered;
  window.reorderConn = reorderConn;
  window.__cc = { computeContentBounds, exportSvgVector };
  window.showPathVariants = showPathVariants;
  window.undo = undo;
  window.redo = redo;
  window.commitHistory = commitHistory;
  window.createChildNode = createChildNode;
  window.connectById = connectById;
  window.deleteNodeConfirm = deleteNodeConfirm;
  window.exportToMermaid = exportToMermaid;
  window.exportToGraphML = exportToGraphML;
  window.exportToTwine = exportToTwine;
  window.encodeStateToHash = encodeStateToHash;
  window.decodeStateFromHash = decodeStateFromHash;
  window.buildShareUrl = buildShareUrl;
}
