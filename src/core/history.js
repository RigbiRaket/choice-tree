// src/core/history.js — универсальный undo/redo-стек (этап 2.1).
// Не знает ничего о предметной области: работает с командами {apply, revert}.
// Снимковый режим — частный случай: команда, чей apply/revert восстанавливает
// полное состояние (см. ui/history.js). Позже сюда же ложится Command-паттерн
// без смены API: push принимает любую команду.
//
// Команда: {
//   apply():void   — привести состояние к «после» этой записи (redo);
//   revert():void  — привести состояние к «до» этой записи (undo);
//   goto?():void   — необязательный быстрый переход сразу к «после» (для снимков —
//                    одно восстановление вместо цепочки apply/revert при jumpTo);
//   merge?(next):команда — необязательное слияние с более новой командой той же
//                    метки (коалесценция при печати): «до» старой + «после» новой.
// }

/**
 * @param {{limit?:number, coalesceMs?:number, onChange?:(api:object)=>void}} [opts]
 */
export function createHistory(opts) {
  const limit = (opts && opts.limit) || 100;
  const coalesceMs = (opts && opts.coalesceMs) || 600;
  const onChange = (opts && opts.onChange) || null;
  let list = [];        // [{label, command}]
  let ptr = -1;
  let lastLabel = '';
  let lastTime = 0;
  const notify = () => { if (onChange) onChange(api); };
  const api = {
    /** Зафиксировать команду. opts.coalesce — слить с верхней записью той же метки в окне coalesceMs. */
    push(command, label, pushOpts) {
      const coalesce = !!(pushOpts && pushOpts.coalesce);
      const now = Date.now();
      if (ptr >= 0 && ptr < list.length - 1) list = list.slice(0, ptr + 1); // отрезать redo-хвост
      if (coalesce && label === lastLabel && now - lastTime < coalesceMs && ptr >= 0 && list.length) {
        const old = list[ptr].command;
        list[ptr] = { label, command: old.merge ? old.merge(command) : command };
        lastTime = now;
        notify();
        return;
      }
      list.push({ label, command });
      if (list.length > limit) list.shift();
      ptr = list.length - 1;
      lastLabel = label; lastTime = now;
      notify();
    },
    undo() {
      if (ptr <= 0) return false;
      list[ptr].command.revert();
      ptr--;
      notify();
      return true;
    },
    redo() {
      if (ptr >= list.length - 1) return false;
      ptr++;
      list[ptr].command.apply();
      notify();
      return true;
    },
    /** Перейти к записи i. Снимковые команды прыгают одним goto(); прочие — цепочкой apply/revert. */
    jumpTo(i) {
      const entry = list[i];
      if (!entry) return false;
      if (entry.command.goto) {
        entry.command.goto();
        ptr = i;
      } else {
        while (ptr > i) { list[ptr].command.revert(); ptr--; }
        while (ptr < i) { ptr++; list[ptr].command.apply(); }
      }
      notify();
      return true;
    },
    /** Начать историю заново с одной записи (открытие/импорт). */
    reset(command, label) {
      list = [{ label, command }];
      ptr = 0;
      lastLabel = label; lastTime = Date.now();
      notify();
    },
    entries: () => list.map(e => ({ label: e.label })),
    pointer: () => ptr,
    current: () => list[ptr] || null,
    canUndo: () => ptr > 0,
    canRedo: () => ptr < list.length - 1,
  };
  return api;
}
