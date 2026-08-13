// src/pwa/pwa.js — PWA-обвязка (этап 7.1): манифест + регистрация service worker.
// Релиз-артефакт остаётся одним самодостаточным HTML: манифест собирается в
// рантайме и подключается Blob URL-ом (в data:-манифесте относительный start_url
// не резолвится — известное ограничение, поэтому URL вычисляется из location).
// Service worker — отдельный sw.js рядом с tree.html (SW нельзя зарегистрировать из blob:);
// без него страница работает как раньше, теряется только офлайн-кэш.
import {t} from '../i18n/ru.js';

// Иконка: мотив дерева решений (корень + две ветки), тёмный фон приложения
const ICON_SVG='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">'
 +'<rect width="192" height="192" rx="36" fill="#151a31"/>'
 +'<rect x="72" y="24" width="48" height="30" rx="7" fill="#22c55e"/>'
 +'<path d="M96 54v18M96 72H48v20M96 72h48v20M48 122v18M144 122v18" stroke="#6b74a0" stroke-width="6" fill="none"/>'
 +'<rect x="24" y="92" width="48" height="30" rx="7" fill="#3b82f6"/>'
 +'<rect x="120" y="92" width="48" height="30" rx="7" fill="#f59e0b"/>'
 +'<rect x="24" y="140" width="48" height="30" rx="7" fill="#8b5cf6"/>'
 +'<rect x="120" y="140" width="48" height="30" rx="7" fill="#e8394b"/>'
 +'</svg>';

export function initPWA(){
  try{
    const pageUrl=location.href.replace(/[#?].*$/,'');
    const manifest={
      name:t('appName'),
      short_name:t('appShortName'),
      description:t('appDescription'),
      start_url:pageUrl,
      scope:pageUrl.replace(/[^/]*$/,''),
      display:'standalone',
      background_color:'#151a31',
      theme_color:'#151a31',
      icons:[{src:'data:image/svg+xml,'+encodeURIComponent(ICON_SVG),sizes:'any',type:'image/svg+xml',purpose:'any'}]};
    const link=document.createElement('link');
    link.rel='manifest';
    link.href=URL.createObjectURL(new Blob([JSON.stringify(manifest)],{type:'application/manifest+json'}));
    document.head.appendChild(link);
  }catch(e){/* PWA — прогрессивное улучшение, ошибки не должны ронять приложение */}
  // Регистрация SW только по http(s): с file:// SW недоступен по спецификации,
  // в браузерных тестах (__TEST_MODE__) не нужен — sw.js не отдаётся тест-сервером.
  if('serviceWorker' in navigator
     &&/^https?:$/.test(location.protocol)
     &&!window.__TEST_MODE__){
    navigator.serviceWorker.register('sw.js').catch(()=>{});}}
