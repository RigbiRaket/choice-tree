// src/hub/app.js — страница-хаб коллекции инструментов (этап 7.3).
// Рендерит карточки из реестра TOOLS и открывает файл проекта нужным
// инструментом: конверт (этап 3.1) → resolveOpenUrl → страница + share-hash.
// Использует core/ (fileio) и design/*.css — как любой инструмент коллекции.
import {createFileIO} from '../core/fileio.js';
import {TOOLS, resolveOpenUrl} from './router.js';
import {createIcon} from '../ui/icons.js';
import {initIconTooltips} from '../ui/nodetooltip.js';

const $ = id => document.getElementById(id);

function renderCards() {
  const host = $('hub-tools');
  host.textContent = '';
  for (const tool of TOOLS) {
    const card = document.createElement('a');
    card.className = 'hub-card';
    card.href = tool.page;
    card.classList.add('tool-link-card');
    const icon = document.createElement('div');
    icon.className = 'hub-card-icon';
    icon.appendChild(createIcon(tool.icon));
    const name = document.createElement('div');
    name.className = 'hub-card-name';
    name.textContent = tool.name;
    const desc = document.createElement('div');
    desc.className = 'hub-card-desc';
    desc.textContent = tool.description;
    const meta = document.createElement('div');
    meta.className = 'hub-card-meta';
    meta.textContent = 'Открыть инструмент';
    card.append(icon, name, desc, meta);
    host.appendChild(card);
  }
}

function showError(msg) {
  const el = $('hub-error');
  el.textContent = msg;
  el.style.display = msg ? 'block' : 'none';
}

const projectFile = createFileIO({
  suggestedName: 'project.json',
  description: 'Project file',
  extensions: ['.json'],
  mimeType: 'application/json'});

async function openProjectFile() {
  showError('');
  const res = await projectFile.open();
  if (!res) return;
  let raw;
  try {
    raw = JSON.parse(res.text);
  } catch {
    showError('Файл не читается: это не JSON.');
    return;
  }
  const r = resolveOpenUrl(raw);
  if ('error' in r) {
    showError(r.error === 'not-a-project'
      ? 'Файл не похож на проект: нет данных инструмента.'
      : 'Файл создан неизвестным инструментом: ' + r.error.slice('unknown-tool:'.length));
    return;
  }
  location.href = r.url;
}

initIconTooltips();
renderCards();
$('hub-open').onclick = openProjectFile;

// Для браузерного теста хаба
if (typeof window !== 'undefined') {
  window.__hub = {TOOLS, resolveOpenUrl};
}
