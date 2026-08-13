// Контракт XLSX-экспорта проекта.
// Значения намеренно отделены от генератора: тесты проверяют их как стабильный формат.
export const XLSX_SPEC={
  sheets:['Основной','Отладка'],
  mainWidths:[1.5,null,null,null,null,null,null,null,null,null,null,1.25],
  debugWidths:[1.38,null,null,null,1.38,null,null,null,null,null,null,null,null,null,null,2.38,null,null,null,null,null,null,null,null,null,null],
  settingsCells:['C3','E3','G3','I3','K3'],
  visibilityValues:['Скрыть','Раскрыть'],
  markerValues:['—','Важный','Спойлер'],
  font:'Arial',
  mainLastColumn:'L',debugLastColumn:'Z',
};
