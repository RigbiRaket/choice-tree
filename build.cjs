// Сборка: src/ + style.css → dist/tree.html (дерево), dist/index.html (хаб), dist/kanban.html
// Каждый артефакт — один самодостаточный файл. Запуск: node build.cjs
// Комментарии из артефактов удаляются (minifyWhitespace + legalComments:'none' для JS,
// esbuild.transform для CSS); идентификаторы НЕ минифицируются — код остаётся читаемым.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Путь проекта длиннее MAX_PATH (260) — esbuild.exe из node_modules не запускается.
// Копируем бинарник в короткий путь и указываем его через ESBUILD_BINARY_PATH.
(function ensureBinary() {
  const local = path.join(__dirname, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe');
  const target = path.join(process.env.LOCALAPPDATA || __dirname, 'esbuild-bin', 'esbuild.exe');
  if (!fs.existsSync(local)) return;
  if (!fs.existsSync(target) ||
      fs.statSync(target).size !== fs.statSync(local).size) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(local, target);
  }
  process.env.ESBUILD_BINARY_PATH = target;
})();

const esbuild = require('esbuild');

const SRC = path.join(__dirname, 'src');
const DIST = path.join(__dirname, 'dist');

// Общие опции: убрать комментарии из бандла, не трогая имена (артефакт остаётся читаемым)
const STRIP = { minifyWhitespace: true, legalComments: 'none' };

async function stripCss(css) {
  const r = await esbuild.transform(css, { loader: 'css', legalComments: 'none' });
  return r.code;
}

async function build() {
  // Бандлинг worker'а (этап 6.3): worker собирается как IIFE (не ES-модуль)
  const workerResult = await esbuild.build({
    entryPoints: [path.join(SRC, 'workers', 'pathfinder.worker.js')],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    charset: 'utf8',
    write: false,
    logLevel: 'warning',
    ...STRIP,
  });
  const workerJs = workerResult.outputFiles[0].text;

  // Бандлинг модулей через esbuild.build (этап 1.2): все import'ы из src/model/
  // собираются в один файл, обёрнутый в IIFE для изоляции. Глобальные функции,
  // используемые tests/browser.js, остаются в window через явные присвоения.
  // Worker инлайнится как строка и превращается в Blob URL при инициализации.
  const result = await esbuild.build({
    entryPoints: [path.join(SRC, 'app.js')],
    bundle: true,
    format: 'iife',
    globalName: '__app',
    target: 'es2020',
    charset: 'utf8',
    write: false,
    logLevel: 'warning',
    define: {
      '__WORKER_CODE__': JSON.stringify(workerJs),
    },
    ...STRIP,
  });
  const js = result.outputFiles[0].text;
  // Каскад CSS (этап 4.3): дизайн-токены → общие компоненты → стили инструмента
  const cssRaw = ['design/tokens.css', 'design/components.css', 'style.css']
    .map(f => fs.readFileSync(path.join(__dirname, f), 'utf8'))
    .join('\n');
  const css = await stripCss(cssRaw);
  const tpl = fs.readFileSync(path.join(SRC, 'template.html'), 'utf8');

  // </script> внутри JS-строк разорвал бы инлайн-тег
  const safeJs = js.replace(/<\/script/gi, '<\\/script');
  // Пресеты (этап 5.3): инлайнятся в <script type="application/json">
  const linear = fs.readFileSync(path.join(__dirname, 'presets', 'linear.json'), 'utf8')
    .replace(/<\/script/gi, '<\\/script');
  const branching = fs.readFileSync(path.join(__dirname, 'presets', 'branching.json'), 'utf8')
    .replace(/<\/script/gi, '<\\/script');
  const requirements = fs.readFileSync(path.join(__dirname, 'presets', 'requirements.json'), 'utf8')
    .replace(/<\/script/gi, '<\\/script');
  const html = tpl
    .replace('<!--APP_CSS-->', () => css)
    .replace('<!--PRESET_LINEAR-->', () => linear)
    .replace('<!--PRESET_BRANCHING-->', () => branching)
    .replace('<!--PRESET_REQUIREMENTS-->', () => requirements)
    .replace('<!--APP_JS-->', () => safeJs);
  if (html === tpl) throw new Error('placeholders not found in template.html');

  fs.mkdirSync(DIST, { recursive: true });
  // Дерево решений — tree.html (главный инструмент, но не точка входа сайта).
  fs.writeFileSync(path.join(DIST, 'tree.html'), html);
  // PWA (этап 7.1): service worker рядом с tree.html; версия кэша = хэш HTML,
  // чтобы каждая новая сборка инвалидировала офлайн-кэш у пользователей.
  const version = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12);
  const sw = fs.readFileSync(path.join(SRC, 'pwa', 'sw.js'), 'utf8')
    .split('__CACHE_VERSION__').join(version);
  fs.writeFileSync(path.join(DIST, 'sw.js'), sw);
  // Хаб коллекции (этап 7.3): точка входа сайта → dist/index.html.
  const hubResult = await esbuild.build({
    entryPoints: [path.join(SRC, 'hub', 'app.js')],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    charset: 'utf8',
    write: false,
    logLevel: 'warning',
    ...STRIP,
  });
  const hubCssRaw = ['design/tokens.css', 'design/components.css', 'src/hub/hub.css']
    .map(f => fs.readFileSync(path.join(__dirname, f), 'utf8'))
    .join('\n');
  const hubCss = await stripCss(hubCssRaw);
  const hubJs = hubResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const hubTpl = fs.readFileSync(path.join(SRC, 'hub', 'template.html'), 'utf8');
  const hubHtml = hubTpl
    .replace('<!--HUB_CSS-->', () => hubCss)
    .replace('<!--HUB_JS-->', () => hubJs);
  if (hubHtml === hubTpl) throw new Error('placeholders not found in hub/template.html');
  fs.writeFileSync(path.join(DIST, 'index.html'), hubHtml);
  // Второй инструмент — канбан (этап 7.4): тот же паттерн сборки
  const kbResult = await esbuild.build({
    entryPoints: [path.join(SRC, 'kanban', 'app.js')],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    charset: 'utf8',
    write: false,
    logLevel: 'warning',
    ...STRIP,
  });
  const kbCssRaw = ['design/tokens.css', 'design/components.css', 'src/kanban/kanban.css']
    .map(f => fs.readFileSync(path.join(__dirname, f), 'utf8'))
    .join('\n');
  const kbCss = await stripCss(kbCssRaw);
  const kbJs = kbResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const kbTpl = fs.readFileSync(path.join(SRC, 'kanban', 'template.html'), 'utf8');
  const kbHtml = kbTpl
    .replace('<!--KB_CSS-->', () => kbCss)
    .replace('<!--KB_JS-->', () => kbJs);
  if (kbHtml === kbTpl) throw new Error('placeholders not found in kanban/template.html');
  fs.writeFileSync(path.join(DIST, 'kanban.html'), kbHtml);
  console.log('dist/tree.html: ' + (html.length / 1024).toFixed(1) + ' KB');
  console.log('dist/sw.js: cache decision-tree-' + version);
  console.log('dist/index.html (хаб): ' + (hubHtml.length / 1024).toFixed(1) + ' KB');
  console.log('dist/kanban.html: ' + (kbHtml.length / 1024).toFixed(1) + ' KB');
}

build().catch(err => { console.error(err); process.exit(1); });
