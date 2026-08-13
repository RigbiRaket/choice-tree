// Phase 3 — shared control primitives and keyboard-safe dropdown behavior.
// Layout placement/docking remains owned by the existing code until Phase 5.
const SURFACE_SELECTOR='.panel-frame,.modal-dialog,.dropdown-menu,.cp-panel,#path-variants-panel';

function isDestructiveButton(el){
  return el.matches('.btn-danger,.ui-destructive,.favorite-delete,.user-preset-del,.st-del-btn,.st-del-cat,.ed-card-del,.ed-del-sm,.menu-danger');
}
function isPrimaryButton(el){return el.matches('.btn-save,#save-settings');}
function isGhostButton(el){return el.matches('.other-group-toggle,.palette-group-toggle,.panel-close-x,.conn-nav-icon,.minimap-head-btn');}

function hydrateControls(root){
  const nodes=[];
  if(root.matches?.('button,input,textarea,select'))nodes.push(root);
  root.querySelectorAll?.('button,input,textarea,select').forEach(x=>nodes.push(x));
  for(const el of nodes){
    if(el.matches('button')){
      el.classList.add(el.classList.contains('icon-only')?'ui-icon-button':'ui-button');
      if(el.closest('.modal-dialog')&&el.dataset.dialogKind==='danger')el.classList.add('ui-button--danger-solid');
      else if(isDestructiveButton(el))el.classList.add('ui-button--danger');
      else if(isPrimaryButton(el))el.classList.add('ui-button--primary');
      else if(isGhostButton(el)||el.classList.contains('icon-only'))el.classList.add('ui-button--ghost');
      else el.classList.add('ui-button--secondary');
    }else if(el.matches('select'))el.classList.add('ui-select');
    else if(el.matches('textarea'))el.classList.add('ui-textarea');
    else if(el.matches('input[type="checkbox"],input[type="radio"]'))el.classList.add('ui-check');
    else if(el.matches('input:not([type="range"]):not([type="color"])'))el.classList.add('ui-input');
  }
}
function hydrateNode(node){
  if(!(node instanceof Element))return;
  if(node.matches(SURFACE_SELECTOR))hydrateControls(node);
  else if(node.closest(SURFACE_SELECTOR))hydrateControls(node);
  node.querySelectorAll?.(SURFACE_SELECTOR).forEach(hydrateControls);
}
function closeDropdown(dropdown,{restoreFocus=false}={}){
  const trigger=dropdown.querySelector(':scope > .dropdown-btn');
  dropdown.dataset.open='false';
  trigger?.setAttribute('aria-expanded','false');
  if(restoreFocus)trigger?.focus();
}
function openDropdown(dropdown,{focusFirst=false}={}){
  document.querySelectorAll('.dropdown[data-open="true"]').forEach(d=>{if(d!==dropdown)closeDropdown(d);});
  const trigger=dropdown.querySelector(':scope > .dropdown-btn');
  dropdown.dataset.open='true';
  trigger?.setAttribute('aria-expanded','true');
  if(focusFirst){const first=dropdown.querySelector('.dropdown-menu button:not(:disabled)');first?.focus();}
}
function menuItems(dropdown){return [...dropdown.querySelectorAll('.dropdown-menu button:not(:disabled)')];}
function initDropdown(dropdown){
  if(dropdown.dataset.primitiveReady==='true')return;
  dropdown.dataset.primitiveReady='true';dropdown.dataset.open='false';
  const trigger=dropdown.querySelector(':scope > .dropdown-btn');
  const menu=dropdown.querySelector(':scope > .dropdown-menu');
  if(!trigger||!menu)return;
  trigger.setAttribute('aria-haspopup','menu');trigger.setAttribute('aria-expanded','false');
  menu.setAttribute('role','menu');menu.querySelectorAll('button').forEach(b=>b.setAttribute('role',b.hasAttribute('data-menu-toggle')?'menuitemcheckbox':'menuitem'));
  trigger.addEventListener('click',e=>{e.stopPropagation();dropdown.dataset.open==='true'?closeDropdown(dropdown):openDropdown(dropdown);});
  trigger.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();openDropdown(dropdown,{focusFirst:true});if(e.key==='ArrowUp')menuItems(dropdown).at(-1)?.focus();}
    else if(e.key==='Escape')closeDropdown(dropdown);
  });
  menu.addEventListener('keydown',e=>{
    const items=menuItems(dropdown);if(!items.length)return;const i=Math.max(0,items.indexOf(document.activeElement));let next=null;
    if(e.key==='ArrowDown')next=items[(i+1)%items.length];
    else if(e.key==='ArrowUp')next=items[(i-1+items.length)%items.length];
    else if(e.key==='Home')next=items[0];
    else if(e.key==='End')next=items.at(-1);
    else if(e.key==='Escape'){e.preventDefault();closeDropdown(dropdown,{restoreFocus:true});return;}
    if(next){e.preventDefault();next.focus();}
  });
  menu.addEventListener('click',()=>closeDropdown(dropdown));
}

export function initControlPrimitives(){
  hydrateNode(document.body);
  document.querySelectorAll('.dropdown').forEach(initDropdown);
  const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes){hydrateNode(n);if(n instanceof Element){if(n.matches('.dropdown'))initDropdown(n);n.querySelectorAll?.('.dropdown').forEach(initDropdown);}}});
  observer.observe(document.body,{childList:true,subtree:true});
  document.addEventListener('click',e=>{if(!e.target.closest('.dropdown'))document.querySelectorAll('.dropdown[data-open="true"]').forEach(d=>closeDropdown(d));});
}
