// src/ui/share.js — шаринг проекта через URL (этап 7.2).
// «Поделиться ссылкой»: состояние → конверт → lz-string → #hash → буфер обмена.
// Слишком длинная ссылка (mailto/мессенджеры режут; порог из плана ~30 КБ) —
// предложение сохранить файлом. Открытие по ссылке = импорт из hash при старте.
import {S} from '../state.js';
import {buildShareUrl,decodeStateFromHash} from '../core/share.js';
import {showConfirm} from '../core/ui.js';
import {t} from '../i18n/ru.js';
import {wrapProject,unwrapProject} from '../model/envelope.js';
import {migrateData} from '../model/migrations.js';
import {$} from './dom.js';
import {serializeProject,applyProjectData} from './fileio.js';

const URL_LIMIT = 30 * 1024;

async function shareByUrl() {
  const url = buildShareUrl(location.href, wrapProject(serializeProject()));
  if (url.length > URL_LIMIT) {
    // Ссылку такого размера обрежет почта/мессенджер — честнее сразу предложить файл
    if (await showConfirm(t('shareTooBig', {kb: Math.round(url.length / 1024)}),
                          {okText: t('shareSaveFile')})) {
      $('export-json-as').click();
    }
    return;
  }
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch { /* clipboard может быть запрещён (permissions, http) — покажем ссылку текстом */ }
  if (copied) {
    alert(t('shareCopied', {kb: Math.round(url.length / 1024)}));
  } else {
    prompt(t('shareManualCopy'), url);
  }
}
$('share-url').onclick = shareByUrl;

/** Импорт из #hash при открытии по share-ссылке; true, если проект загружен. */
export function maybeImportFromHash() {
  const shared = decodeStateFromHash(location.hash);
  if (!shared) return false;
  try {
    const {data, sourceVersion} = unwrapProject(shared);
    applyProjectData(migrateData(data, sourceVersion), t('shareImported'));
  } catch (err) {
    alert(t('openFailed', {err: err && err.message ? err.message : err}));
    return false;
  }
  // Hash отработал: убираем из адресной строки, чтобы правки в открытом проекте
  // не выглядели «сохранёнными в ссылку» и F5 не откатывал их к содержимому hash.
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}
