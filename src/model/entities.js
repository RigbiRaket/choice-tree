// @ts-check
// src/model/entities.js — классы данных дерева (этап 1.3).
// Внимание: имя Node перекрывает DOM Node — модули, использующие класс, обязаны его импортировать.
/** @import {Achievement, Requirement, Consequence, Stats} from './types.js' */
export class Node {
  /**
   * @param {number|string} id
   * @param {number} x
   * @param {number} y
   * @param {string} [title]
   * @param {string} [chapter]
   * @param {string} [desc]
   * @param {boolean} [isImp]
   */
  constructor(id,x,y,title='0',chapter,desc='',isImp=false){
    this.id=id;this.x=x;this.y=y;
    this.title=title;this.description=desc;
    this.chapter=chapter;
    this.isImportant=isImp;
    this.showDescription=false;this.isSpoiler=false;
    /** @type {Achievement[]} */
    this.achievements=[];
    this.width=320;this.height=100;
    /** @type {Requirement[]} */
    this.requirements=[];
    /** @type {Stats} */
    this.computedStats={};
    this.sp=false;}}
export class Connection {
  /**
   * @param {number|string} fromId
   * @param {number|string} toId
   * @param {string} [label1]
   * @param {string} [label2]
   */
  constructor(fromId,toId,label1='Вариант',label2='Эффект'){
    /** @type {number|string} */
    this.id=Date.now()+Math.random();
    this.from=fromId;this.to=toId;
    this.label1=label1;this.label2=label2;
    this.description='';this.showDescription=false;
    this.isCustomLink=false;
    /** @type {Consequence[]} */
    this.consequences=[];
    /** @type {Requirement[]} */
    this.requirements=[];
    this.showStats=false;
    // Явный порядок связи среди входящих связей одного узла (Проблемы9 задача 3).
    // undefined = порядок не задан вручную, применяется порядок добавления.
    /** @type {number|undefined} */
    this.order=undefined;}}
