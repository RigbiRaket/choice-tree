// Этап 6.2: UI режима прохождения
import {S} from '../state.js';
import {t} from '../i18n/ru.js';
import {
  initWalkthrough,
  getCurrentNode,
  getCurrentStats,
  getAvailableChoices,
  makeChoice,
  stepBack,
  jumpToStep,
  getHistory,
} from '../model/walkthrough.js';
import {getStatSchemaForChapter} from '../model/schema.js';
import {formatRequirement as formatSharedRequirement,compileDerived} from '../model/stats.js';

let walkthroughState = null;

export function initWalkthroughPanel() {
  const btn = document.getElementById('open-walkthrough');
  const panel = document.getElementById('walkthrough-panel');
  const closeBtn = document.getElementById('walkthrough-close');
  const startBtn = document.getElementById('walkthrough-start');
  const backBtn = document.getElementById('walkthrough-back');

  if (!btn || !panel) return;

  btn.addEventListener('click', () => {
    panel.style.display = 'block';
    if (!walkthroughState) {
      renderWalkthroughWelcome();
    } else {
      renderWalkthroughState();
    }
  });

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      panel.style.display = 'none';
    });
  }

  if (startBtn) {
    startBtn.addEventListener('click', () => {
      startWalkthrough();
    });
  }

  if (backBtn) {
    backBtn.addEventListener('click', () => {
      if (walkthroughState) {
        walkthroughState = stepBack(walkthroughState, 1);
        renderWalkthroughState();
        highlightCurrentNode();
      }
    });
  }
}

function startWalkthrough() {
  const rootNode = S.nodes.find(n => {
    const incoming = S.connections.filter(c => c.to === n.id);
    return incoming.length === 0;
  });

  if (!rootNode) {
    alert(t('noRootNode'));
    return;
  }

  walkthroughState = initWalkthrough(rootNode.id, S.initialStats);
  renderWalkthroughState();
  highlightCurrentNode();
}

function renderWalkthroughWelcome() {
  const content = document.getElementById('walkthrough-content');
  if (!content) return;

  content.innerHTML = `
    <div class="wt-welcome">
      <p>${t('walkthroughWelcome')}</p>
      <button id="walkthrough-start" class="btn-save">${t('walkthroughStart')}</button>
    </div>
  `;

  const startBtn = document.getElementById('walkthrough-start');
  if (startBtn) {
    startBtn.addEventListener('click', startWalkthrough);
  }
}

function renderWalkthroughState() {
  const content = document.getElementById('walkthrough-content');
  if (!content || !walkthroughState) return;

  const currentNodeId = getCurrentNode(walkthroughState);
  const currentNode = S.nodes.find(n => n.id === currentNodeId);
  const currentStats = getCurrentStats(walkthroughState);
  const choices = getAvailableChoices(
    walkthroughState,
    S.nodes,
    S.connections,
    getStatSchemaForChapter
  );

  let html = '<div class="wt-state">';

  // Текущий блок
  html += `<div class="wt-current-node">
    <strong>${t('walkthroughCurrentNode')}:</strong>
    <span class="wt-node-title">${escapeHtml(currentNode?.title || '???')}</span>
    ${currentNode?.description ? `<div class="wt-node-desc">${formatDescription(currentNode.description)}</div>` : ''}
  </div>`;

  // Текущие статы (группировка по категориям)
  html += '<div class="wt-stats">';
  html += `<strong>${t('walkthroughCurrentStats')}:</strong>`;

  const statsByCategory = {};
  for (const [key, value] of Object.entries(currentStats)) {
    const [cat, stat] = key.split('/');
    if (!statsByCategory[cat]) statsByCategory[cat] = [];
    statsByCategory[cat].push({stat, value});
  }

  for (const [category, stats] of Object.entries(statsByCategory)) {
    html += `<div class="wt-stat-category">`;
    html += `<strong class="wt-cat-name">${escapeHtml(category)}:</strong>`;
    html += '<ul class="wt-stats-list">';
    for (const {stat, value} of stats) {
      html += `<li><span class="wt-stat-name">${escapeHtml(stat)}:</span> <span class="wt-stat-value">${escapeHtml(String(value))}</span></li>`;
    }
    html += '</ul></div>';
  }
  html += '</div>';

  // Доступные выборы
  html += '<div class="wt-choices">';
  html += `<strong>${t('walkthroughChoices')}:</strong>`;
  if (choices.length === 0) {
    html += `<p class="wt-no-choices">${t('walkthroughNoChoices')}</p>`;
  } else {
    html += '<ul class="wt-choices-list">';
    choices.forEach((choice, idx) => {
      const cls = choice.available ? 'wt-choice-available' : 'wt-choice-blocked';
      const label = escapeHtml(choice.conn.label1 || t('defaultConnLabel'));
      html += `<li class="${cls}">
        <button class="wt-choice-btn" data-conn-id="${choice.conn.id}" ${!choice.available ? 'disabled' : ''}>
          ${label}
        </button>`;
      if (!choice.available && choice.failedReq) {
        const req = choice.failedReq;
        html += `<span class="wt-block-reason">(${t('walkthroughBlocked')}: ${formatRequirement(req)})</span>`;
      }
      html += '</li>';
    });
    html += '</ul>';
  }
  html += '</div>';

  // История шагов
  const history = getHistory(walkthroughState);
  if (history.length > 1) {
    html += '<div class="wt-history">';
    html += `<strong>${t('walkthroughHistory')}:</strong><ol class="wt-history-list">`;
    history.forEach((step, idx) => {
      const node = S.nodes.find(n => n.id === step.nodeId);
      const isCurrent = idx === walkthroughState.currentStep;
      const cls = isCurrent ? 'wt-history-current' : 'wt-history-past';
      html += `<li class="${cls}">
        <button class="wt-history-btn" data-step="${idx}">${escapeHtml(node?.title || '???')}</button>
      </li>`;
    });
    html += '</ol></div>';
  }

  // Кнопка "Назад"
  if (walkthroughState.currentStep > 0) {
    html += `<button id="walkthrough-back" class="btn-danger">${t('walkthroughBack')}</button>`;
  }

  // Кнопка "Начать заново"
  html += `<button id="walkthrough-restart" class="btn-save">${t('walkthroughRestart')}</button>`;

  html += '</div>';
  content.innerHTML = html;

  // Обработчики выбора
  content.querySelectorAll('.wt-choice-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const connId = e.currentTarget.dataset.connId;
      const conn = S.connections.find(c => String(c.id) === connId);
      if (conn && walkthroughState) {
        walkthroughState = makeChoice(walkthroughState, conn, S.nodes, getStatSchemaForChapter, compileDerived(S.chapterSettings||{}));
        renderWalkthroughState();
        highlightCurrentNode();
      }
    });
  });

  // Обработчики истории
  content.querySelectorAll('.wt-history-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const stepIdx = parseInt(e.target.dataset.step, 10);
      if (!isNaN(stepIdx) && walkthroughState) {
        walkthroughState = jumpToStep(walkthroughState, stepIdx);
        renderWalkthroughState();
        highlightCurrentNode();
      }
    });
  });

  // Обработчик "Назад"
  const backBtn = document.getElementById('walkthrough-back');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      if (walkthroughState) {
        walkthroughState = stepBack(walkthroughState, 1);
        renderWalkthroughState();
        highlightCurrentNode();
      }
    });
  }

  // Обработчик "Начать заново"
  const restartBtn = document.getElementById('walkthrough-restart');
  if (restartBtn) {
    restartBtn.addEventListener('click', () => {
      walkthroughState = null;
      startWalkthrough();
    });
  }
}

function highlightCurrentNode() {
  if (!walkthroughState) return;
  const nodeId = getCurrentNode(walkthroughState);
  S.selectedNodeId = nodeId;
  if (S.fx.render) S.fx.render();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatDescription(desc) {
  if (!desc) return '';
  // Разбиваем на абзацы по двойным переносам и оборачиваем в <p>
  const paragraphs = desc.split(/\n\n+/).filter(p => p.trim());
  return paragraphs.map(p => {
    // Одиночные переносы внутри абзаца заменяем на <br>
    const formatted = escapeHtml(p).replace(/\n/g, '<br>');
    return `<p>${formatted}</p>`;
  }).join('');
}

function formatRequirement(req) {
  if (!req) return '';
  // Общий формат из model/stats.js (Проблемы8: раздельные операторы текста/числа)
  return `${req.category}/${formatSharedRequirement(req)}`;
}

export function resetWalkthrough() {
  walkthroughState = null;
}

// Сериализация прохождения в файл проекта (Проблемы2 п.5.1)
export function getWalkthroughState() {
  return walkthroughState;
}
export function setWalkthroughState(st) {
  // минимальная валидация: {steps:[{nodeId,...}], currentStep}
  if (st && Array.isArray(st.steps) && st.steps.length && typeof st.currentStep === 'number') {
    walkthroughState = st;
  } else {
    walkthroughState = null;
  }
}
