// src/kanban/app.js — канбан-доска (этап 7.4): второй инструмент коллекции,
// проверка ядра. Вся инфраструктура — из core/: undo/redo (history), файлы и
// автосейв (fileio), диалоги (ui), баннер ошибок (errors), share-ссылки (share).
// Предметный код — model.js + рендер/обработчики здесь.
import {createHistory} from '../core/history.js';
import {createFileIO, createAutosave, downloadBlob} from '../core/fileio.js';
import {showConfirm} from '../core/ui.js';
import {installErrorHandler} from '../core/errors.js';
import {buildShareUrl, decodeStateFromHash} from '../core/share.js';
import {createIcon, setIconText, setIconTooltip} from '../ui/icons.js';
import {initIconTooltips} from '../ui/nodetooltip.js';
import {emptyBoard, wrapBoard, unwrapBoard, normalizeBoard,
        addColumn, renameColumn, deleteColumn,
        addCard, editCard, deleteCard, moveCard} from './model.js';

const $ = id => document.getElementById(id);
let board = emptyBoard();

/* ===== История: снимковые команды над структурой доски (паттерн из ui/history.js) ===== */
let lastSnapshot = structuredClone(board);
const history = createHistory({limit: 100, coalesceMs: 600, onChange: updateUndoButtons});
function snapshotCommand(before, after) {
  return {
    before, after,
    apply() { board = structuredClone(after); render(); },
    revert() { board = structuredClone(before); render(); },
    goto() { board = structuredClone(after); render(); },
    merge(next) { return snapshotCommand(before, next.after); },
  };
}
function commit(label, opts) {
  const after = structuredClone(board);
  history.push(snapshotCommand(lastSnapshot, after), label, opts);
  lastSnapshot = after;
  autosave.schedule(() => board);
}
function resetHistory(label) {
  lastSnapshot = structuredClone(board);
  history.reset(snapshotCommand(lastSnapshot, lastSnapshot), label);
}
function updateUndoButtons() {
  $('kb-undo').disabled = !history.canUndo();
  $('kb-redo').disabled = !history.canRedo();
}

/* ===== Рендер ===== */
function render() {
  const host = $('kb-board');
  host.textContent = '';
  for (const col of board.columns) {
    const colEl = document.createElement('div');
    colEl.className = 'kb-col';
    colEl.dataset.colId = String(col.id);

    const head = document.createElement('div');
    head.className = 'kb-col-head';
    const title = document.createElement('input');
    title.className = 'kb-col-title';
    title.value = col.title;
    title.onchange = () => { renameColumn(board, col.id, title.value); commit('Переименовать колонку', {coalesce: true}); };
    const del = document.createElement('button');
    del.className = 'kb-icon-btn';
    del.appendChild(createIcon('delete'));
    setIconTooltip(del, 'Удалить колонку');
    del.onclick = async () => {
      if (col.cards.length &&
          !await showConfirm(`Удалить колонку «${col.title}» и её карточки (${col.cards.length})?`, {okText: 'Удалить', danger: true})) return;
      deleteColumn(board, col.id);
      commit('Удалить колонку');
      render();
    };
    head.append(title, del);
    colEl.appendChild(head);

    const list = document.createElement('div');
    list.className = 'kb-cards';
    list.dataset.colId = String(col.id);
    for (const card of col.cards) {
      list.appendChild(renderCard(card));
    }
    // Drop-цель: перенос карточки в эту колонку (в конец или перед карточкой под курсором)
    list.ondragover = e => { e.preventDefault(); };
    list.ondrop = e => {
      e.preventDefault();
      const cardId = Number(e.dataTransfer.getData('text/kanban-card'));
      if (!cardId) return;
      const targetCard = e.target.closest('.kb-card');
      let toIndex;
      if (targetCard) {
        const tid = Number(targetCard.dataset.cardId);
        if (tid === cardId) return;
        toIndex = col.cards.findIndex(k => k.id === tid);
      }
      if (moveCard(board, cardId, col.id, toIndex)) {
        commit('Перенести карточку');
        render();
      }
    };
    colEl.appendChild(list);

    const add = document.createElement('button');
    add.className = 'kb-add-card';
    setIconText(add, 'add-node', 'Карточка');
    add.onclick = () => {
      addCard(board, col.id, '');
      commit('Добавить карточку');
      render();
      // фокус в свежесозданную карточку
      const inputs = host.querySelectorAll(`.kb-cards[data-col-id="${col.id}"] textarea`);
      const lastInput = inputs[inputs.length - 1];
      if (lastInput) lastInput.focus();
    };
    colEl.appendChild(add);
    host.appendChild(colEl);
  }
  const addCol = document.createElement('button');
  addCol.className = 'kb-add-col';
  setIconText(addCol, 'add-child', 'Колонка');
  addCol.onclick = () => {
    addColumn(board, 'Колонка');
    commit('Добавить колонку');
    render();
  };
  host.appendChild(addCol);
  updateUndoButtons();
}

function renderCard(card) {
  const el = document.createElement('div');
  el.className = 'kb-card';
  el.dataset.cardId = String(card.id);
  el.draggable = true;
  el.ondragstart = e => {
    e.dataTransfer.setData('text/kanban-card', String(card.id));
    e.dataTransfer.effectAllowed = 'move';
  };
  const text = document.createElement('textarea');
  text.className = 'kb-card-text';
  text.rows = 2;
  text.value = card.text;
  text.placeholder = 'Текст карточки…';
  text.onchange = () => { editCard(board, card.id, text.value); commit('Изменить карточку', {coalesce: true}); };
  const del = document.createElement('button');
  del.className = 'kb-icon-btn kb-card-del';
  del.appendChild(createIcon('delete'));
  setIconTooltip(del, 'Удалить карточку');
  del.onclick = () => {
    deleteCard(board, card.id);
    commit('Удалить карточку');
    render();
  };
  el.append(text, del);
  return el;
}

/* ===== Файлы: сохранить/открыть/поделиться — целиком из core/ ===== */
const boardFile = createFileIO({
  suggestedName: 'kanban.json',
  description: 'Kanban board',
  extensions: ['.json'],
  mimeType: 'application/json'});
const boardJson = () => JSON.stringify(wrapBoard(board), null, 2);

function applyBoard(data, label) {
  board = normalizeBoard(data);
  render();
  resetHistory(label);
}

$('kb-save').onclick = () => { boardFile.save(boardJson()); };
$('kb-save-as').onclick = () => { boardFile.saveAs(boardJson()); };
$('kb-open').onclick = async () => {
  const res = await boardFile.open();
  if (!res) return;
  try {
    applyBoard(unwrapBoard(JSON.parse(res.text)), 'Импорт');
  } catch (err) {
    alert('Не удалось открыть файл: ' + (err && err.message ? err.message : err));
    return;
  }
  autosave.clear();
};
$('kb-share').onclick = async () => {
  const url = buildShareUrl(location.href, wrapBoard(board));
  if (url.length > 30 * 1024) {
    if (await showConfirm(`Доска слишком большая для ссылки (${Math.round(url.length / 1024)} КБ, лимит ~30 КБ).\nСохранить файлом?`, {okText: 'Сохранить файлом'})) $('kb-save-as').click();
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    alert(`Ссылка скопирована в буфер обмена (${Math.round(url.length / 1024)} КБ).`);
  } catch {
    prompt('Скопируйте ссылку вручную:', url);
  }
};
$('kb-undo').onclick = () => history.undo();
$('kb-redo').onclick = () => history.redo();
document.addEventListener('keydown', e => {
  if (!e.ctrlKey && !e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); e.shiftKey ? history.redo() : history.undo(); }
  else if (k === 'y') { e.preventDefault(); history.redo(); }
  else if (k === 's') { e.preventDefault(); $('kb-save').click(); }
});

/* ===== Автосейв (IndexedDB) и запуск ===== */
const autosave = createAutosave({dbName: 'kanban-autosave', debounceMs: 1500});

async function init() {
  initIconTooltips();
  installErrorHandler({
    appName: 'kanban',
    version: String('7.4'),
    getState: () => ({board})});
  // Открытие по share-ссылке (механика этапа 7.2) — приоритетнее автосейва
  const shared = decodeStateFromHash(location.hash);
  if (shared) {
    try {
      applyBoard(unwrapBoard(shared), 'Открытие по ссылке');
      window.history.replaceState(null, '', location.pathname + location.search);
      return;
    } catch (err) {
      alert('Не удалось открыть ссылку: ' + (err && err.message ? err.message : err));
    }
  }
  render();
  resetHistory('Открытие');
  const rec = await autosave.load();
  if (rec && rec.data && (rec.data.columns || []).length) {
    const pristine = board.columns.every(c => !c.cards.length);
    if (pristine || await showConfirm(`Найдено автосохранение от ${new Date(rec.savedAt).toLocaleString()}. Восстановить?`, {okText: 'Восстановить'})) {
      applyBoard(rec.data, 'Автосохранение');
    }
  }
}
init();

// Для браузерного теста
if (typeof window !== 'undefined') {
  window.__kanban = {
    getBoard: () => board,
    setBoard: b => { board = normalizeBoard(b); render(); resetHistory('test'); },
    addCard: (colId, text) => { addCard(board, colId, text); commit('Добавить карточку'); render(); },
    moveCard: (cardId, toColId, toIndex) => { const r = moveCard(board, cardId, toColId, toIndex); if (r) { commit('Перенести карточку'); render(); } return r; },
    undo: () => history.undo(),
    redo: () => history.redo(),
    wrapBoard, unwrapBoard,
  };
}
