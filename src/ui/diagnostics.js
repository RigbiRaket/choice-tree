// @ts-check
// src/ui/diagnostics.js — панель «Проблемы»: недостижимые блоки, тупики,
// анализ блокирующих требований (этап 6.1).

import {S} from '../state.js';
import {$} from './dom.js';
import {t} from '../i18n/ru.js';
import {analyzeDiagnostics, findFirstFailedCheck} from '../model/diagnostics.js';
import {getPathsToNodeAsync} from '../model/livegraph.js';
import {navigateToNode} from './search.js';

let diagnosticsCache = null;

/** Пересчитать диагностику (вызывается после изменений модели). */
export function invalidateDiagnostics() {
  diagnosticsCache = null;
}

/** Получить результаты диагностики (с кэшированием). */
function getDiagnostics() {
  if (!diagnosticsCache) {
    diagnosticsCache = analyzeDiagnostics(S.nodes, S.connections, S.outConnsMap);
  }
  return diagnosticsCache;
}

/** Открыть панель «Проблемы». */
export async function openDiagnostics() {
  const panel = $('diagnostics-panel');
  panel.style.display = 'block';
  await renderDiagnostics();
}

/** Рендерит содержимое панели «Проблемы». */
async function renderDiagnostics() {
  const host = $('diagnostics-content');
  if (!host) return;

  const diag = getDiagnostics();
  host.innerHTML = '';
  // Заголовок — в фиксированной шапке панели (template.html, П6 v3 п.6)

  // Общая статистика
  const stats = document.createElement('div');
  stats.className = 'diag-stats';
  stats.innerHTML = `
    <div class="diag-stat-row">
      <span>Недостижимые блоки:</span>
      <span class="diag-count ${diag.unreachable.length > 0 ? 'diag-error' : ''}">${diag.unreachable.length}</span>
    </div>
    <div class="diag-stat-row">
      <span>Тупики:</span>
      <span class="diag-count ${diag.deadends.length > 0 ? 'diag-warn' : ''}">${diag.deadends.length}</span>
    </div>
  `;
  host.appendChild(stats);

  // Недостижимые блоки
  if (diag.unreachable.length > 0) {
    const unreachSection = document.createElement('div');
    unreachSection.className = 'diag-section';

    const unreachTitle = document.createElement('h4');
    unreachTitle.textContent = '⚠️ Недостижимые блоки';
    unreachTitle.style.color = 'var(--ds-red-60)';
    unreachSection.appendChild(unreachTitle);

    for (const node of diag.unreachable) {
      const item = await createNodeItem(node, 'unreachable');
      unreachSection.appendChild(item);
    }

    host.appendChild(unreachSection);
  }

  // Тупики
  if (diag.deadends.length > 0) {
    const deadendSection = document.createElement('div');
    deadendSection.className = 'diag-section';

    const deadendTitle = document.createElement('h4');
    deadendTitle.textContent = '⚠️ Тупики (нет исходящих связей)';
    deadendTitle.style.color = 'var(--ds-amber-60)';
    deadendSection.appendChild(deadendTitle);

    for (const node of diag.deadends) {
      const item = await createNodeItem(node, 'deadend');
      deadendSection.appendChild(item);
    }

    host.appendChild(deadendSection);
  }

  // Всё хорошо
  if (diag.unreachable.length === 0 && diag.deadends.length === 0) {
    const ok = document.createElement('div');
    ok.className = 'diag-ok';
    ok.textContent = '✅ Проблем не обнаружено';
    host.appendChild(ok);
  }
}

/** Создаёт элемент списка для узла с проблемой. */
async function createNodeItem(node, type) {
  const item = document.createElement('div');
  item.className = 'diag-item';

  const title = document.createElement('div');
  title.className = 'diag-item-title';
  title.textContent = `#${node.id} ${node.title || '(без названия)'}`;
  title.onclick = () => {
    navigateToNode(node);
    // Закрыть панель после клика
    $('diagnostics-panel').style.display = 'none';
  };
  item.appendChild(title);

  // Для недостижимых — показываем причину блокировки
  if (type === 'unreachable') {
    const paths = await getPathsToNodeAsync(node.id);
    if (paths.length > 0) {
      const invalidPath = paths.find(p => !p.isFullyValid);
      if (invalidPath) {
        const failure = findFirstFailedCheck(invalidPath, S.nodeById, S.connById);
        if (failure) {
          const reason = document.createElement('div');
          reason.className = 'diag-reason';

          const stepNum = failure.stepIndex + 1;
          const reasonType = failure.reason === 'node' ? 'блока' : 'связи';

          reason.innerHTML = `
            <div class="diag-reason-step">Блокировка на шаге ${stepNum} (требования ${reasonType}):</div>
            <div class="diag-reason-details">${failure.details}</div>
          `;
          item.appendChild(reason);
        }
      }
    }
  }

  return item;
}

/** Инициализация панели «Проблемы». */
export function initDiagnostics() {
  const openBtn = $('open-diagnostics');
  if (openBtn) {
    openBtn.onclick = openDiagnostics;
  }

  const closeBtn = $('diagnostics-close');
  if (closeBtn) {
    closeBtn.onclick = () => {
      $('diagnostics-panel').style.display = 'none';
    };
  }
}
