// @ts-check
// src/model/types.js — JSDoc-типы предметной области (этап 1.5).
// Файл не содержит кода — только typedef'ы, импортируемые через @import/@typedef.

/**
 * @typedef {Object} TreeNode Узел дерева (данные; класс — entities.js Node)
 * @property {number|string} id
 * @property {number} x
 * @property {number} y
 * @property {string} title
 * @property {string} description
 * @property {string} chapter
 * @property {boolean} isImportant
 * @property {boolean} showDescription
 * @property {boolean} isSpoiler
 * @property {Achievement[]} achievements
 * @property {number} width
 * @property {number} height
 * @property {Requirement[]} requirements
 * @property {Object<string, number|string>} computedStats
 * @property {boolean} sp второстепенное событие
 * @property {boolean} [spoiler] сохранённая отметка спойлера
 * @property {number} [level] глубина в дереве (заполняется autoLayout)
 */

/**
 * @typedef {Object} TreeConnection Связь между узлами
 * @property {number|string} id
 * @property {number|string} from id узла-источника
 * @property {number|string} to id узла-приёмника
 * @property {string} label1 текст варианта
 * @property {string} label2 текст эффекта (генерируется из consequences)
 * @property {string} description пользовательское описание варианта
 * @property {boolean} showDescription презентационное раскрытие описания на канвасе
 * @property {boolean} isCustomLink дополнительная (не древесная) связь
 * @property {Consequence[]} consequences
 * @property {Requirement[]} requirements
 * @property {boolean} showStats
 * @property {number} [order] порядок среди входящих связей узла (Проблемы9 задача 3)
 */

/**
 * @typedef {Object} Requirement Требование к статам для доступности шага
 * @property {string} category основной эффект (категория)
 * @property {string} stat второстепенный эффект (имя)
 * @property {string} [varId] id переменной схемы (этап 5.2); имя/категория — производные
 * @property {'text'|'number'|'both'|'flag'} [type]
 * @property {'and'|'or'} [joinOp] связка с предыдущим требованием
 * @property {string} [operator] числовой оператор: '>=', '<=', '>', '<', '=', '!=' (или '≥','≤','≠')
 * @property {string} [textOp] текстовый оператор (Проблемы8): '==' или '!='; текст — только равно/не равно
 * @property {'and'|'or'} [textJoin] связка числовой и текстовой части одного требования типа «текст и число» (Проблемы8)
 * @property {number|string} [value]
 * @property {string} [text]
 */

/**
 * @typedef {Object} Consequence Эффект связи: накапливается вдоль пути
 * @property {string} category
 * @property {string} stat
 * @property {string} [varId] id переменной схемы (этап 5.2)
 * @property {number|string} [value]
 * @property {string} [text]
 */

/**
 * @typedef {Object<string, number|string>} Stats Накопленные статы:
 * ключ "Категория/Имя" -> число, "Категория/Имя_txt" -> строка.
 */

/**
 * @typedef {Object} PathStep Шаг пути
 * @property {number|string} nodeId
 * @property {number|string} connId
 * @property {boolean} connValid
 * @property {boolean} nodeValid
 */

/**
 * @typedef {Object} Path Найденный путь до цели
 * @property {PathStep[]} steps
 * @property {boolean} valid цель доступна в конце пути
 * @property {Stats} finalStats
 * @property {boolean} [isFullyValid] все шаги пути доступны
 */


/**
 * @typedef {Object} FavoritePath Именованный маршрут проекта (задача 5.5).
 * @property {string} id стабильный id записи
 * @property {string} name пользовательское имя
 * @property {number|string|null} targetNodeId целевой блок
 * @property {string[]} connectionIds последовательность стабильных id связей
 */

/** @typedef {Path[] & {truncated?: boolean}} PathList Список путей; truncated — поиск усечён бюджетом */

/**
 * @typedef {Object} Achievement Достижение узла
 * @property {string} text
 * @property {string} [imgUrl]
 * @property {string} [steamDesc]
 * @property {string} [howToGet]
 * @property {'node'|'conn'|'events'|''|null} [pathType] legacy-представление одиночного события
 * @property {number|string|null} [pathId] legacy-id одиночного события
 * @property {{type:'node'|'conn',id:number|string,label?:string}[]} [pathEvents] упорядоченная цепочка блоков/связей
 * @property {Requirement[]} [requirements] собственные требования достижения
 */

/**
 * @typedef {Object} DerivedOperand Ссылка формулы на другой стат (Проблемы9 задача 1)
 * @property {string} [varId] стабильный id переменной (главный ключ ссылки)
 * @property {string} [chapter] глава-источник для отображения и диагностики
 * @property {string} [category] денормализованная категория (для отображения/фолбэка)
 * @property {string} [stat] денормализованное имя (для отображения/фолбэка)
 */

/**
 * @typedef {Object} DerivedSpec Производное начальное значение стата:
 * значение вычисляется из операндов в каждой точке пути, ручное initial игнорируется.
 * @property {'formula'|'sum'|'sub'|'mul'|'div'|'continue'|'follow'} op continue — копия одного операнда; арифметические op — legacy v4
 * @property {('sum'|'sub'|'mul'|'div')[]} [operators] операции между соседними операндами
 * @property {DerivedOperand[]} operands
 */
/**
 * @typedef {Object} StatSchemaItem Переменная схемы статов (этап 5.2)
 * @property {string} [id] стабильный id ("vN"); на него ссылаются varId требований/эффектов
 * @property {string} name
 * @property {'text'|'number'|'both'|'flag'} type flag = булев флаг (0/1)
 * @property {{value: number|string, text: string}} initial
 * @property {DerivedSpec} [derived] производное значение (Проблемы9 задача 1)
 */

/**
 * @typedef {Object} CompiledDerived Прекомпилированный производный стат
 * @property {string} key канонический ключ стата
 * @property {'formula'|'continue'|'follow'} op
 * @property {('sum'|'sub'|'mul'|'div')[]} [operators]
 * @property {string[]} operandKeys ключи операндов
 * @property {string} [legacyKey] человекочитаемый ключ category/stat
 * @property {string} [chapter]
 */
/**
 * @typedef {Object} StatSchemaCategory Категория схемы статов главы
 * @property {string} category
 * @property {boolean} [onceOff] единоразово: не переносится между узлами категории
 * @property {(StatSchemaItem|string)[]} stats
 */

/**
 * @typedef {Object<string, string>} Palette Палитра темы: ключ цвета -> значение CSS
 */

export {};
