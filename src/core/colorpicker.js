// src/core/colorpicker.js — кастомный выбор цвета (этап «Проблемы», п.7):
// замена системного input[type=color] (диалог Windows) на встроенную панель:
// SV-квадрат + слайдер оттенка + hex-поле + быстрые образцы.
// О предметной области не знает. Стили — design/components.css (.cp-*).

/** hex '#rrggbb' → {h:0..360,s:0..1,v:0..1} */
export function hexToHsv(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return { h: 0, s: 0, v: 0.5 };
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60); if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

/** {h,s,v} → hex '#rrggbb' */
export function hsvToHex(h, s, v) {
  const f = n => {
    const k = (n + h / 60) % 6;
    const c = v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return '#' + f(5) + f(3) + f(1);
}

const SWATCHES = ['#e8394b', '#f59e0b', '#fbbf24', '#22c55e', '#0d9488', '#2f66d8',
  '#6366f1', '#a855f7', '#ec4899', '#ffffff', '#9aa3c7', '#151a31'];

let activePicker = null; // открыта максимум одна панель

function closeActivePicker() {
  if (activePicker) { activePicker.remove(); activePicker = null; }
}
document.addEventListener('mousedown', e => {
  if (activePicker && !activePicker.contains(e.target) && !activePicker._anchor.contains(e.target)) closeActivePicker();
});

/**
 * Кнопка-образец цвета, открывающая кастомную панель выбора.
 * Drop-in замена input[type=color]: у результата есть .value и событие через onChange.
 * @param {{value?:string, onChange:(hex:string)=>void, className?:string}} opts
 * @returns {{el:HTMLButtonElement, setValue:(hex:string)=>void, getValue:()=>string}}
 */
export function createColorSwatch(opts) {
  let value = /^#[0-9a-f]{6}$/i.test(opts.value || '') ? opts.value : '#888888';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cp-swatch' + (opts.className ? ' ' + opts.className : '');
  btn.style.background = value;
  btn.dataset.tooltip = 'Выбрать цвет';

  const setValue = hex => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    value = hex.toLowerCase();
    btn.style.background = value;
  };

  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (activePicker && activePicker._anchor === btn) { closeActivePicker(); return; }
    closeActivePicker();
    openPanel();
  });

  function openPanel() {
    let { h, s, v } = hexToHsv(value);
    const panel = document.createElement('div');
    panel.className = 'cp-panel';
    panel._anchor = btn;

    const sv = document.createElement('div'); sv.className = 'cp-sv';
    const svDot = document.createElement('div'); svDot.className = 'cp-sv-dot';
    sv.appendChild(svDot);
    const hue = document.createElement('div'); hue.className = 'cp-hue';
    const hueDot = document.createElement('div'); hueDot.className = 'cp-hue-dot';
    hue.appendChild(hueDot);

    const row = document.createElement('div'); row.className = 'cp-row';
    const preview = document.createElement('div'); preview.className = 'cp-preview';
    const hexInp = document.createElement('input');
    hexInp.type = 'text'; hexInp.className = 'cp-hex'; hexInp.maxLength = 7;
    row.appendChild(preview); row.appendChild(hexInp);

    const swWrap = document.createElement('div'); swWrap.className = 'cp-swatches';
    SWATCHES.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'cp-swatch-mini'; b.style.background = c; b.dataset.tooltip = c;
      b.onclick = () => { ({ h, s, v } = hexToHsv(c)); sync(true); };
      swWrap.appendChild(b);
    });

    panel.appendChild(sv); panel.appendChild(hue); panel.appendChild(row); panel.appendChild(swWrap);

    const sync = (fire) => {
      const hex = hsvToHex(h, s, v);
      sv.style.background = `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${h},100%,50%))`;
      svDot.style.left = (s * 100) + '%';
      svDot.style.top = ((1 - v) * 100) + '%';
      hueDot.style.left = (h / 360 * 100) + '%';
      preview.style.background = hex;
      hexInp.value = hex;
      if (fire) { setValue(hex); opts.onChange(hex); }
    };

    const drag = (el, onMove) => {
      const move = ev => {
        const r = el.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
        const y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
        onMove(x, y); sync(true);
      };
      el.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        el.setPointerCapture(ev.pointerId);
        move(ev);
        const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
      });
    };
    drag(sv, (x, y) => { s = x; v = 1 - y; });
    drag(hue, x => { h = Math.round(x * 360) % 360; });

    hexInp.addEventListener('input', () => {
      const t = hexInp.value.trim();
      if (/^#[0-9a-f]{6}$/i.test(t)) { ({ h, s, v } = hexToHsv(t)); sync(true); }
    });
    hexInp.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === 'Escape') closeActivePicker(); });

    sync(false);
    document.body.appendChild(panel);
    // позиционирование: под кнопкой, не выходя за экран
    const r = btn.getBoundingClientRect();
    const pw = panel.offsetWidth, ph = panel.offsetHeight;
    let left = r.left, top = r.bottom + 6;
    if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
    if (top + ph > window.innerHeight - 8) top = r.top - ph - 6;
    panel.style.left = Math.max(8, left) + 'px';
    panel.style.top = Math.max(8, top) + 'px';
    activePicker = panel;
  }

  return { el: btn, setValue, getValue: () => value };
}
