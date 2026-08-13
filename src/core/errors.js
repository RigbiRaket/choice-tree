// src/core/errors.js — глобальный перехват ошибок (этап 2.5):
// window.onerror / unhandledrejection → баннер «Произошла ошибка» с кнопками
// «Скачать отчёт» (стек + состояние + версия) и «Закрыть». Предметных знаний
// нет: что попадает в отчёт, решает переданный getState.

import { downloadBlob } from './fileio.js';
import {createIcon,setIconTooltip} from '../ui/icons.js';

/**
 * @param {{
 *   appName?: string, version?: string,
 *   getState?: () => any,           — снимок состояния приложения для отчёта (должен быть JSON-сериализуем)
 *   bannerText?: string, downloadText?: string, closeText?: string,
 * }} [opts]
 */
export function installErrorHandler(opts = {}) {
  const appName = opts.appName || 'tool';
  const errors = [];
  let banner = null;

  const buildReport = () => {
    let state = null;
    try { state = opts.getState ? opts.getState() : null; }
    catch (e) { state = { _stateError: String(e) }; }
    return JSON.stringify({
      app: appName,
      version: opts.version || '',
      when: new Date().toISOString(),
      userAgent: navigator.userAgent,
      errors,
      state,
    }, null, 2);
  };

  const showBanner = () => {
    if (banner) return; // одна ошибка уже показана — новые копятся в отчёт
    banner = document.createElement('div');
    banner.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:6000;' +
      'background:#7f1d1d;color:#fff;border:1px solid #e8394b;border-radius:10px;padding:12px 16px;' +
      'display:flex;align-items:center;gap:12px;font-family:var(--font-ui);font-size:var(--text-ui);line-height:var(--line-ui);' +
      'box-shadow:0 10px 40px rgba(0,0,0,.5);max-width:90vw';
    const txt = document.createElement('span');
    txt.textContent = opts.bannerText || 'Произошла ошибка. Работу можно продолжить, но лучше сохранить файл.';
    banner.appendChild(txt);
    const dl = document.createElement('button');
    dl.textContent = opts.downloadText || 'Скачать отчёт';
    dl.style.cssText = 'padding:7px 12px;border:none;border-radius:6px;background:#e8394b;color:#fff;cursor:pointer;font-weight:600;white-space:nowrap';
    dl.onclick = () => downloadBlob(buildReport(), appName + '-error-report.json', 'application/json');
    banner.appendChild(dl);
    const close = document.createElement('button');
    if(opts.closeText)close.textContent=opts.closeText;else{close.classList.add('icon-only');close.appendChild(createIcon('close'));setIconTooltip(close,'Закрыть');}
    if(opts.closeText)close.dataset.tooltip = 'Закрыть';
    close.style.cssText = 'padding:7px 10px;border:none;border-radius:6px;background:transparent;color:#fecaca;cursor:pointer;font-weight:700';
    close.onclick = () => { banner.remove(); banner = null; };
    banner.appendChild(close);
    document.body.appendChild(banner);
  };

  const record = err => {
    errors.push(err);
    if (errors.length > 50) errors.shift();
    try { showBanner(); } catch (e) { /* не роняем страницу из обработчика ошибок */ }
  };

  window.addEventListener('error', e => {
    record({
      type: 'error',
      message: String(e.message || ''),
      source: (e.filename || '') + ':' + (e.lineno || 0) + ':' + (e.colno || 0),
      stack: e.error && e.error.stack ? String(e.error.stack) : '',
    });
  });
  window.addEventListener('unhandledrejection', e => {
    const r = e.reason;
    record({
      type: 'unhandledrejection',
      message: r && r.message ? String(r.message) : String(r),
      stack: r && r.stack ? String(r.stack) : '',
    });
  });

  return { getErrors: () => errors.slice(), buildReport };
}
