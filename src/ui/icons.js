// Phase 2 — single-source inline SVG icon system for the autonomous editor.
// Geometry is intentionally simple/original: 24×24, outline-first, currentColor.
const ICONS={
  'file-new':'<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4M12 11v6M9 14h6"/>',
  'file-open':'<path d="M3.5 7.5h6l2-2h9v3"/><path d="M4.5 8.5h16l-2.5 10H6z"/>',
  'save':'<path d="M5 3.5h12l2 2V20H5z"/><path d="M8 3.5v5h8v-5M8 20v-7h8v7"/>',
  'import':'<path d="M4 14.5v5h16v-5M12 4v11M8 11l4 4 4-4"/>',
  'export':'<path d="M4 14.5v5h16v-5M12 16V5M8 9l4-4 4 4"/>',
  'share':'<circle cx="6" cy="12" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="m8 11 8-4M8 13l8 4"/>',
  'undo':'<path d="M9 7 5 11l4 4"/><path d="M6 11h7a6 6 0 0 1 6 6"/>',
  'redo':'<path d="m15 7 4 4-4 4"/><path d="M18 11h-7a6 6 0 0 0-6 6"/>',
  'home':'<path d="m4 11 8-7 8 7"/><path d="M6.5 10.5V20h11v-9.5M9.5 20v-6h5v6"/>',
  'graph':'<circle cx="6" cy="7" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="12" cy="18" r="2.2"/><path d="m8 7 7.8-.8M7.4 9l3.3 6.8M16.7 8l-3.4 7.8"/>',
  'kanban':'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 5v14M15 5v14M5.5 8h1.5M11 8h2M17 8h1.5M5.5 11h1.5M11 12h2M17 10.5h1.5"/>',
  'search':'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4.5 4.5"/>',
  'command':'<path d="M8.5 8.5h7v7h-7z"/><path d="M8.5 8.5H6a2.5 2.5 0 1 1 2.5-2.5zm7 0H18A2.5 2.5 0 1 0 15.5 6zm0 7H18a2.5 2.5 0 1 1-2.5 2.5zm-7 0H6A2.5 2.5 0 1 0 8.5 18z"/>',
  'theme':'<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/><path d="M12 8a4 4 0 0 0 0 8z" fill="currentColor" stroke="none"/>',
  'palette':'<rect x="4" y="5" width="5" height="5" rx="1"/><rect x="10" y="5" width="5" height="5" rx="1"/><rect x="7" y="12" width="5" height="5" rx="1"/><path d="M15.5 13.5 19 17m0-3.5L15.5 17"/>',
  'settings':'<path d="M4 6h10M18 6h2M4 12h3M11 12h9M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
  'close':'<path d="m6 6 12 12M18 6 6 18"/>',
  'delete':'<path d="M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13M10 10v7M14 10v7"/>',
  'edit':'<path d="m5 16-.8 3.8L8 19l9.5-9.5-3-3zM13.5 7.5l3 3"/>',
  'duplicate':'<rect x="7" y="7" width="12" height="12" rx="2"/><path d="M5 16H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  'add-node':'<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M12 9v6M9 12h6"/>',
  'insert-right':'<rect x="2.5" y="7" width="6.5" height="10" rx="1.5"/><path d="M10.5 12h4.5M13 9.8l2.2 2.2L13 14.2"/><rect x="16.5" y="7" width="5" height="10" rx="1.5"/><path d="M19 9.5v5M16.5 12h5"/>',
  'insert-left':'<rect x="15" y="7" width="6.5" height="10" rx="1.5"/><path d="M13.5 12H9M11 9.8 8.8 12l2.2 2.2"/><rect x="2.5" y="7" width="5" height="10" rx="1.5"/><path d="M5 9.5v5M2.5 12h5"/>',
  'add-child':'<path d="M12 4v7M6 11h12M6 11v3M18 11v3"/><rect x="3" y="14" width="6" height="6" rx="1.5"/><rect x="15" y="14" width="6" height="6" rx="1.5"/><path d="M6 15.5v3M4.5 17h3"/>',
  'add-connection':'<circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="12" r="2.5"/><path d="M7.5 12h9M12 8.5v7"/>',
  'chapter':'<path d="M5 4v16M5 6h11l-2.5 3L16 12H5"/>',
  'criteria':'<path d="M5 6h2M10 6h9M5 12h2M10 12h9M5 18h2M10 18h9"/><path d="m4.5 5.8.8.8 1.4-1.7M4.5 11.8l.8.8 1.4-1.7M4.5 17.8l.8.8 1.4-1.7"/>',
  'requirement':'<path d="M12 3.5 19 10l-7 10.5L5 10z"/><path d="m9 11 2 2 4-4"/>',
  'effect':'<circle cx="15" cy="13" r="5"/><path d="M3 8h5M5.5 5.5v5M8.5 6.5l2 2M8.5 9.5l2-2M13 13l1.5 1.5 3-3"/>',
  'variable':'<path d="M7 4H4v16h3M17 4h3v16h-3M9 9l6 6M15 9l-6 6"/>',
  'formula':'<path d="M7 18c2-2 2-10 5-12 1.5-1 3-.5 4 .5M7 11h7M16 12l4 6M20 12l-4 6"/>',
  'achievement':'<circle cx="12" cy="9" r="5"/><path d="m9 13-1 7 4-2 4 2-1-7M12 6.5l.8 1.6 1.8.3-1.3 1.2.3 1.8-1.6-.8-1.6.8.3-1.8-1.3-1.2 1.8-.3z"/>',
  'diagnostics':'<path d="M12 3.5 21 20H3z"/><path d="M12 9v5M12 17.2v.1"/>',
  'path':'<circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h5a5 5 0 0 1 5 5v3M7 6h1a4 4 0 0 1 4 4v6"/>',
  'favorite':'<path d="m12 3 2.7 5.5 6 .9-4.4 4.3 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.3 6-.9z"/>',
  'favorite-filled':'<path d="m12 3 2.7 5.5 6 .9-4.4 4.3 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.3 6-.9z" fill="currentColor"/>',
  'filter':'<path d="M4 5h16l-6 7v5l-4 2v-7z"/>',
  'walkthrough':'<circle cx="5" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><path d="M7 6h3a4 4 0 0 1 4 4v1M14 11v5M11 14l3 3 3-3"/><path d="m18 5 3 2-3 2z"/>',
  'minimap':'<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="m6 15 3-4 3 2 3-5 3 7"/><rect x="8" y="8" width="8" height="7" rx="1"/>',
  'zoom-in':'<circle cx="10.5" cy="10.5" r="5.5"/><path d="M10.5 8v5M8 10.5h5m2 4.5 4.5 4.5"/>',
  'zoom-out':'<circle cx="10.5" cy="10.5" r="5.5"/><path d="M8 10.5h5m2 4.5 4.5 4.5"/>',
  'fit-view':'<path d="M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4M8 8h8v8H8z"/>',
  'center-view':'<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  'dock-left':'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 5v14"/>',
  'dock-right':'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M15 5v14"/>',
  'dock-bottom':'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M4 14h16"/>',
  'float':'<rect x="4" y="5" width="13" height="13" rx="2"/><path d="M11 3h10v10M20 4l-9 9"/>',
  'pin':'<path d="m9 4 6 2-1.5 4 3.5 3-4 1-2 6-2-6-4-1 3.5-3z"/>',
  'collapse':'<path d="m6 9 6 6 6-6"/>',
  'expand':'<path d="m6 15 6-6 6 6"/>',
  'nav-prev':'<path d="M19 12H6M11 7l-5 5 5 5"/>',
  'restore':'<path d="M7 7V4l-4 4 4 4V9a7 7 0 1 1-1 8"/>',
  'lock':'<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v2"/>',
  'nav-next':'<path d="M5 12h13M13 7l5 5-5 5"/>',
  'drag-handle':'<g fill="currentColor" stroke="none"><circle cx="9" cy="7" r="1"/><circle cx="15" cy="7" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="17" r="1"/><circle cx="15" cy="17" r="1"/></g>',
  'success':'<circle cx="12" cy="12" r="8"/><path d="m8 12 2.5 2.5L16 9"/>',
  'warning':'<path d="M12 3.5 21 20H3z"/><path d="M12 9v5M12 17.2v.1"/>',
  'info':'<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.1"/>',
  'eye':'<path d="M3.5 12s3-5 8.5-5 8.5 5 8.5 5-3 5-8.5 5-8.5-5-8.5-5z"/><circle cx="12" cy="12" r="2.5"/>',
  'eye-off':'<path d="M4 4l16 16M8.5 7.5A9 9 0 0 1 12 7c5.5 0 8.5 5 8.5 5a13 13 0 0 1-2.2 2.8M6 9.2A13 13 0 0 0 3.5 12s3 5 8.5 5a9 9 0 0 0 3.5-.7M10 10a2.8 2.8 0 0 0 4 4"/>'
};

const COMMON='viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
export const ICON_NAMES=Object.freeze(Object.keys(ICONS));

function assertIcon(name){if(!Object.prototype.hasOwnProperty.call(ICONS,name))throw new Error(`Unknown icon: ${name}`);}

export function iconSpriteMarkup(){
  const symbols=Object.entries(ICONS).map(([name,body])=>`<symbol id="icon-${name}" ${COMMON}>${body}</symbol>`).join('');
  return `<svg id="ui-icon-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden"><defs>${symbols}</defs></svg>`;
}

export function iconMarkup(name,className='ui-icon'){
  assertIcon(name);
  return `<svg class="${className}" aria-hidden="true" focusable="false"><use href="#icon-${name}"></use></svg>`;
}

export function createIcon(name,className='ui-icon'){
  assertIcon(name);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class',className);svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href',`#icon-${name}`);svg.appendChild(use);return svg;
}

export function setControlIcon(control,name){
  if(!control)return;assertIcon(name);
  let svg=control.querySelector(':scope > svg.ui-icon');
  if(!svg){svg=createIcon(name);control.prepend(svg);return;}
  let use=svg.querySelector('use');if(!use){use=document.createElementNS('http://www.w3.org/2000/svg','use');svg.appendChild(use);}
  use.setAttribute('href',`#icon-${name}`);
}

export function setControlLabel(control,text){
  if(!control)return;
  const label=control.querySelector(':scope > .ui-label,[data-ui-label]');
  if(label){label.textContent=text;return;}
  control.textContent=text;
}

export function setIconText(control,name,text,{className='ui-icon'}={}){
  if(!control)return;
  const label=document.createElement('span');label.className='ui-label';label.dataset.uiLabel='';label.textContent=text;
  control.replaceChildren(createIcon(name,className),label);
}

export function setIconTooltip(control,label){
  if(!control)return;
  control.setAttribute('aria-label',label);
  control.removeAttribute('title');
  control.dataset.iconTooltip=label;
}
