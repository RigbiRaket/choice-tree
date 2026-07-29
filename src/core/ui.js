// src/core/ui.js — переиспользуемые UI-примитивы (этап 2.4):
// debounce/RAF-планировщик, всплывающие панели с закрытием по клику мимо,
// модальные диалоги (замена confirm()). О предметной области не знает.

/** Отложенный вызов с flush/cancel/pending — тяжёлая работа после паузы ввода. */
export function debounce(fn, wait) {
  let t = null;
  const d = function (...args) { clearTimeout(t); t = setTimeout(() => { t = null; fn.apply(this, args); }, wait); };
  d.flush = function (...args) { if (t) { clearTimeout(t); t = null; } fn.apply(this, args); };
  d.cancel = () => { if (t) { clearTimeout(t); t = null; } };
  d.pending = () => t !== null;
  return d;
}

/** Троттлинг до одного вызова за кадр (requestAnimationFrame). */
export function rafThrottle(fn) {
  let id = 0;
  const t = () => { if (id) return; id = requestAnimationFrame(() => { id = 0; fn(); }); };
  t.cancel = () => { if (id) { cancelAnimationFrame(id); id = 0; } };
  return t;
}

/**
 * Всплывающая панель: клик по toggle открывает/закрывает, клик мимо закрывает.
 * По умолчанию открытие/закрытие — через style.display (openDisplay);
 * open/close/isOpen можно переопределить (например, на classList).
 * @param {{
 *   toggle: HTMLElement, panel: HTMLElement,
 *   closeBtn?: HTMLElement|null, openDisplay?: string,
 *   isOpen?: () => boolean, open?: () => void, close?: () => void,
 *   onBeforeOpen?: () => void,
 * }} o
 */
export function createPopup(o) {
  const openDisplay = o.openDisplay || 'block';
  const isOpen = o.isOpen || (() => o.panel.style.display === openDisplay);
  const openRaw = o.open || (() => { o.panel.style.display = openDisplay; });
  const close = o.close || (() => { o.panel.style.display = 'none'; });
  const open = () => { if (o.onBeforeOpen) o.onBeforeOpen(); openRaw(); };
  o.toggle.addEventListener('click', e => { e.stopPropagation(); isOpen() ? close() : open(); });
  if (o.closeBtn) o.closeBtn.addEventListener('click', () => close());
  document.addEventListener('click', e => {
    if (!isOpen()) return;
    const t = /** @type {Element} */ (e.target);
    if (o.toggle.contains(t) || o.panel.contains(t)) return;
    close();
  });
  return { open, close, isOpen };
}

/**
 * Модальный диалог. Разрешается значением нажатой кнопки; клик по подложке
 * и Esc — значением кнопки с cancel:true (или null, если такой нет).
 * Кнопка может иметь onClick: вернёт false — диалог остаётся открытым
 * (валидация формы внутри диалога).
 * @param {{
 *   title?: string, message?: string, content?: HTMLElement|null,
 *   buttons?: Array<{text:string, value:any, kind?:'primary'|'danger'|'secondary', cancel?:boolean, onClick?:()=>any}>,
 * }} opts
 * @returns {Promise<any>}
 */
export function showDialog(opts = {}) {
  return new Promise(resolve => {
    const buttons = opts.buttons || [{ text: 'OK', value: true, kind: 'primary' }];
    const cancelBtn = buttons.find(b => b.cancel);
    const cancelValue = cancelBtn ? cancelBtn.value : null;
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:5000;display:flex;align-items:center;justify-content:center';
    const box = document.createElement('div');
    box.style.cssText = 'background:#fff;color:#222;width:380px;max-width:90vw;border-radius:12px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.4);font-family:Segoe UI,Arial,sans-serif';
    if (opts.title) {
      const t = document.createElement('div');
      t.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:10px';
      t.textContent = opts.title;
      box.appendChild(t);
    }
    if (opts.message) {
      const m = document.createElement('div');
      m.style.cssText = 'font-size:13px;margin-bottom:14px;color:#444;white-space:pre-line';
      m.textContent = opts.message;
      box.appendChild(m);
    }
    if (opts.content) box.appendChild(opts.content);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(cancelValue); } };
    const close = v => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.textContent = b.text;
      const kind = b.kind || 'secondary';
      el.style.cssText = 'padding:9px 16px;border:none;border-radius:6px;cursor:pointer;font-weight:600;' +
        (kind === 'danger' ? 'background:#d92b3a;color:#fff'
          : kind === 'primary' ? 'background:#2f66d8;color:#fff'
          : 'background:#e0e0e0;color:#333');
      el.onclick = () => {
        if (b.onClick) {
          const r = b.onClick();
          if (r === false) return; // валидация не прошла — не закрываем
          close(r !== undefined ? r : b.value);
          return;
        }
        close(b.value);
      };
      row.appendChild(el);
    });
    box.appendChild(row);
    overlay.appendChild(box);
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(cancelValue); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
  });
}

/**
 * Диалог подтверждения — замена confirm().
 * @param {string} message
 * @param {{title?:string, okText?:string, cancelText?:string, danger?:boolean}} [opts]
 * @returns {Promise<boolean>}
 */
export function showConfirm(message, opts = {}) {
  return showDialog({
    title: opts.title || '',
    message,
    buttons: [
      { text: opts.cancelText || 'Отмена', value: false, cancel: true },
      { text: opts.okText || 'OK', value: true, kind: opts.danger ? 'danger' : 'primary' },
    ],
  });
}
