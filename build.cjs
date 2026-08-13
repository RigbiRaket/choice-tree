// Сборка: src/ + style.css → tree.html (дерево), index.html (хаб), kanban.html в корне GitHub Pages
// Каждый артефакт — один самодостаточный файл. Запуск: node build.cjs
// Комментарии из артефактов удаляются (minifyWhitespace + legalComments:'none' для JS,
// esbuild.transform для CSS); идентификаторы НЕ минифицируются — код остаётся читаемым.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { pathToFileURL } = require('url');

// Путь проекта длиннее MAX_PATH (260) — esbuild.exe из node_modules не запускается.
// Копируем бинарник в короткий путь и указываем его через ESBUILD_BINARY_PATH.
(function ensureBinary() {
  if (process.env.ESBUILD_BINARY_PATH && fs.existsSync(process.env.ESBUILD_BINARY_PATH)) return;
  if (process.platform !== 'win32') return;
  const local = path.join(__dirname, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe');
  const target = path.join(os.tmpdir(), 'mind-tree-esbuild', 'esbuild.exe');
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
const OUTPUT = __dirname;
const ONEST_FONT = path.join(__dirname, 'design', 'fonts', 'Onest-Variable-400-700.woff2');

function treeFontFaceCss() {
  if (!fs.existsSync(ONEST_FONT)) throw new Error('Onest font not found: ' + ONEST_FONT);
  const font = fs.readFileSync(ONEST_FONT);
  if (font.length > 200 * 1024) throw new Error(`Onest WOFF2 exceeds 200 KB reject threshold: ${font.length} bytes`);
  if (font.subarray(0,4).toString('ascii') !== 'wOF2') throw new Error('Onest asset is not WOFF2');
  const data = font.toString('base64');
  return `@font-face{font-family:"Onest";src:url("data:font/woff2;base64,${data}") format("woff2");font-style:normal;font-weight:400 700;font-display:swap;unicode-range:U+0000-024F,U+0300-036F,U+0400-052F,U+1C80-1C8F,U+1E00-1EFF,U+2000-206F,U+20A0-20CF,U+2100-214F,U+2190-21FF,U+2200-22FF,U+2300-23FF,U+25A0-25FF,U+2DE0-2DFF,U+A640-A69F}`;
}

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
  const cssRaw = [
    treeFontFaceCss(),
    ...['design/tokens.css', 'design/components.css', 'style.css']
      .map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')),
  ].join('\n');
  const css = await stripCss(cssRaw);
  const iconModule = await import(pathToFileURL(path.join(SRC, 'ui', 'icons.js')).href);
  const iconSprite = iconModule.iconSpriteMarkup();
  const iconSpriteBytes = Buffer.byteLength(iconSprite);
  if (iconModule.ICON_NAMES.length > 60) throw new Error(`SVG icon symbol count exceeds 60: ${iconModule.ICON_NAMES.length}`);
  if (iconSpriteBytes > 24 * 1024) throw new Error(`SVG icon sprite exceeds 24 KB warning ceiling: ${iconSpriteBytes} bytes`);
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
  const iconifiedTpl = tpl
    .replace('<!--ICON_SPRITE-->', () => iconSprite)
    .replace(/<!--ICON:([a-z0-9-]+)-->/g, (_, name) => iconModule.iconMarkup(name));
  if (iconifiedTpl.includes('<!--ICON:') || iconifiedTpl.includes('<!--ICON_SPRITE-->')) throw new Error('unresolved icon placeholders in template.html');
  const html = iconifiedTpl
    .replace('<!--APP_CSS-->', () => css)
    .replace('<!--PRESET_LINEAR-->', () => linear)
    .replace('<!--PRESET_BRANCHING-->', () => branching)
    .replace('<!--PRESET_REQUIREMENTS-->', () => requirements)
    .replace('<!--APP_JS-->', () => safeJs);
  if (html === iconifiedTpl) throw new Error('placeholders not found in template.html');

    // Дерево решений — tree.html (главный инструмент, но не точка входа сайта).
  fs.writeFileSync(path.join(OUTPUT, 'tree.html'), html);
  // PWA (этап 7.1): service worker рядом с tree.html; версия кэша = хэш HTML,
  // чтобы каждая новая сборка инвалидировала офлайн-кэш у пользователей.
  const version = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12);
  const sw = fs.readFileSync(path.join(SRC, 'pwa', 'sw.js'), 'utf8')
    .split('__CACHE_VERSION__').join(version);
  fs.writeFileSync(path.join(OUTPUT, 'sw.js'), sw);
  // Хаб коллекции (этап 7.3): точка входа сайта → index.html в корне GitHub Pages.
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
  const hubCssRaw = [treeFontFaceCss(), ...['design/tokens.css', 'design/components.css', 'src/tools/tool-shell.css', 'src/hub/hub.css']
    .map(f => fs.readFileSync(path.join(__dirname, f), 'utf8'))]
    .join('\n');
  const hubCss = await stripCss(hubCssRaw);
  const hubJs = hubResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const hubTpl = fs.readFileSync(path.join(SRC, 'hub', 'template.html'), 'utf8');
  const hubIconifiedTpl = hubTpl
    .replace('<!--ICON_SPRITE-->', () => iconSprite)
    .replace(/<!--ICON:([a-z0-9-]+)-->/g, (_, name) => iconModule.iconMarkup(name));
  if (hubIconifiedTpl.includes('<!--ICON:') || hubIconifiedTpl.includes('<!--ICON_SPRITE-->')) throw new Error('unresolved icon placeholders in hub/template.html');
  const hubHtml = hubIconifiedTpl
    .replace('<!--HUB_CSS-->', () => hubCss)
    .replace('<!--HUB_JS-->', () => hubJs);
  if (hubHtml === hubIconifiedTpl) throw new Error('placeholders not found in hub/template.html');
  fs.writeFileSync(path.join(OUTPUT, 'index.html'), hubHtml);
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
  const kbCssRaw = [treeFontFaceCss(), ...['design/tokens.css', 'design/components.css', 'src/tools/tool-shell.css', 'src/kanban/kanban.css']
    .map(f => fs.readFileSync(path.join(__dirname, f), 'utf8'))]
    .join('\n');
  const kbCss = await stripCss(kbCssRaw);
  const kbJs = kbResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const kbTpl = fs.readFileSync(path.join(SRC, 'kanban', 'template.html'), 'utf8');
  const kbIconifiedTpl = kbTpl
    .replace('<!--ICON_SPRITE-->', () => iconSprite)
    .replace(/<!--ICON:([a-z0-9-]+)-->/g, (_, name) => iconModule.iconMarkup(name));
  if (kbIconifiedTpl.includes('<!--ICON:') || kbIconifiedTpl.includes('<!--ICON_SPRITE-->')) throw new Error('unresolved icon placeholders in kanban/template.html');
  const kbHtml = kbIconifiedTpl
    .replace('<!--KB_CSS-->', () => kbCss)
    .replace('<!--KB_JS-->', () => kbJs);
  if (kbHtml === kbIconifiedTpl) throw new Error('placeholders not found in kanban/template.html');
  fs.writeFileSync(path.join(OUTPUT, 'kanban.html'), kbHtml);
  console.log('tree.html: ' + (html.length / 1024).toFixed(1) + ' KB');
  console.log('Onest WOFF2: ' + fs.statSync(ONEST_FONT).size + ' bytes (embedded, weight axis 400–700)');
  console.log('SVG icon sprite: ' + iconSpriteBytes + ' bytes, ' + iconModule.ICON_NAMES.length + ' symbols (inline)');
  console.log('sw.js: cache decision-tree-' + version);
  console.log('index.html (хаб): ' + (hubHtml.length / 1024).toFixed(1) + ' KB');
  console.log('kanban.html: ' + (kbHtml.length / 1024).toFixed(1) + ' KB');
}

build().catch(err => { console.error(err); process.exit(1); });
