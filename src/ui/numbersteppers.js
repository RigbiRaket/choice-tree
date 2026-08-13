// Единые компактные кнопки шага для input[type=number].
// Нативный number-input сохраняется: клавиатура, wheel и stepUp/stepDown API
// остаются доступными; мы заменяем только маленькие системные стрелки Chromium.
const STEPPER_WIDTH=20;
let hoverInput=null;

function precisionOf(value){
  const s=String(value??'');
  if(/[eE]/.test(s))return 8;
  const i=s.indexOf('.');return i<0?0:Math.min(8,s.length-i-1);
}
function stepValue(input,direction){
  const rawStep=input.getAttribute('step');
  const parsedStep=rawStep&&rawStep!=='any'?Math.abs(Number(rawStep)):1;
  const step=Number.isFinite(parsedStep)&&parsedStep>0?parsedStep:1;
  const min=Number(input.min),max=Number(input.max);
  const hasMin=input.min!==''&&Number.isFinite(min),hasMax=input.max!==''&&Number.isFinite(max);
  let current=Number(input.value);
  if(!Number.isFinite(current)){
    if(direction>0&&hasMin)current=min-step;
    else if(direction<0&&hasMax)current=max+step;
    else current=0;}
  let next=current+direction*step;
  if(hasMin)next=Math.max(min,next);if(hasMax)next=Math.min(max,next);
  const precision=Math.max(precisionOf(step),precisionOf(current),hasMin?precisionOf(min):0,hasMax?precisionOf(max):0);
  next=Number(next.toFixed(Math.min(10,precision+2)));
  input.value=String(next);
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
}
function hitInfo(input,e){
  const r=input.getBoundingClientRect();
  if(!r.width||!r.height||e.clientX<r.right-STEPPER_WIDTH||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return null;
  return e.clientY<r.top+r.height/2?'up':'down';
}
function clearHover(){if(hoverInput){hoverInput.removeAttribute('data-ds-step-hover');hoverInput=null;}}

document.addEventListener('pointermove',e=>{
  if(e.pointerType==='touch')return;
  const input=e.target?.closest?.('input[type="number"]');
  const hit=input&&!input.disabled&&!input.readOnly?hitInfo(input,e):null;
  if(!hit){clearHover();return;}
  if(hoverInput&&hoverInput!==input)hoverInput.removeAttribute('data-ds-step-hover');
  hoverInput=input;input.setAttribute('data-ds-step-hover',hit);
},{capture:true,passive:true});
document.addEventListener('pointerout',e=>{if(hoverInput&&!hoverInput.contains(e.relatedTarget))clearHover();},{capture:true,passive:true});
document.addEventListener('pointerdown',e=>{
  if(e.isPrimary===false||(e.pointerType==='mouse'&&e.button!==0))return;
  const input=e.target?.closest?.('input[type="number"]');
  if(!input||input.disabled||input.readOnly)return;
  const hit=hitInfo(input,e);if(!hit)return;
  e.preventDefault();e.stopPropagation();
  try{input.focus({preventScroll:true});}catch{input.focus();}
  stepValue(input,hit==='up'?1:-1);
},{capture:true});

export {STEPPER_WIDTH,stepValue};
