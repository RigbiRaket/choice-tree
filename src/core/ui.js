import {createIcon,setIconTooltip} from '../ui/icons.js';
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
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const box = document.createElement('div');
    box.className = 'modal-dialog';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.tabIndex = -1;
    const titleId = `dialog-title-${Math.random().toString(36).slice(2,9)}`;
    const header = document.createElement('div');
    header.className = 'modal-dialog-header';
    const title = document.createElement('div');
    title.id = titleId;
    title.className = 'modal-dialog-title';
    title.textContent = opts.title || 'Диалог';
    header.appendChild(title);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ui-icon-button ui-button--ghost icon-only modal-dialog-close';
    closeBtn.appendChild(createIcon('close'));
    setIconTooltip(closeBtn, 'Закрыть');
    header.appendChild(closeBtn);
    box.appendChild(header);
    box.setAttribute('aria-labelledby', titleId);
    const bodyEl = document.createElement('div');
    bodyEl.className = 'modal-dialog-body panel-scroll-body';
    if (opts.message) {
      const m = document.createElement('div');
      m.id = `${titleId}-description`;
      m.className = 'modal-dialog-message';
      m.textContent = opts.message;
      bodyEl.appendChild(m);
      box.setAttribute('aria-describedby', m.id);
    }
    if (opts.content) bodyEl.appendChild(opts.content);
    box.appendChild(bodyEl);
    const row = document.createElement('div');
    row.className = 'modal-dialog-actions panel-fixed-actions';
    const siblings=[...document.body.children];
    const inertState=siblings.map(el=>({el,had:el.hasAttribute('inert')}));
    const focusables=()=>[...box.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])')].filter(el=>!el.hidden&&el.getClientRects().length>0);
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault();e.stopPropagation(); close(cancelValue);return; }
      if(e.key==='Tab'){
        const items=focusables();if(!items.length){e.preventDefault();box.focus();return;}
        const first=items[0],last=items[items.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
      }
    };
    const onFocusIn = e => {
      if(!overlay.isConnected||box.contains(e.target))return;
      const items=focusables();(items[0]||box).focus();
    };
    const close = v => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocusIn, true);
      for(const {el,had} of inertState)if(!had)el.removeAttribute('inert');
      if(previousFocus?.isConnected)previousFocus.focus();
      resolve(v);
    };
    closeBtn.onclick=()=>close(cancelValue);
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = b.text;
      if (b.cancel) el.dataset.dialogCancel = 'true';
      const kind = b.kind || 'secondary';
      el.dataset.dialogKind=kind;
      el.className='ui-button '+(kind==='danger'?'ui-button--danger-solid':kind==='primary'?'ui-button--primary':'ui-button--secondary');
      el.onclick = () => {
        if (b.onClick) {
          const r = b.onClick();
          if (r === false) return;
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
    siblings.forEach(el=>el.setAttribute('inert',''));
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      const preferred = row.querySelector('[data-dialog-cancel]') || row.querySelector('button') || closeBtn;
      preferred?.focus();
    });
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
