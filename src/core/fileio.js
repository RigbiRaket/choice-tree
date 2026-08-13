// src/core/fileio.js — переиспользуемая файловая обвязка (этап 2.3):
// открыть/сохранить текстовый файл (File System Access API c запоминанием
// handle — «Сохранить в тот же файл», fallback на скачивание/input) и
// автосохранение в IndexedDB. О предметной области не знает.

/** Скачивание данных файлом (fallback-путь сохранения). */
export function downloadBlob(data, filename, mimeType = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: mimeType }));
  a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * Файловый канал с памятью об открытом/сохранённом файле.
 * promptName — необязательный колбэк для fallback-сохранения (нет FS API):
 * получает предложенное имя, возвращает имя файла или null (отмена).
 * @param {{suggestedName?:string, description?:string, extensions?:string[], mimeType?:string, promptName?:(suggested:string)=>Promise<string|null>, onError?:(error:unknown,stage:string)=>void}} [opts]
 */
export function createFileIO(opts = {}) {
  const suggestedName = opts.suggestedName || 'file.txt';
  const mimeType = opts.mimeType || 'text/plain';
  const extensions = opts.extensions || ['.txt'];
  const description = opts.description || 'File';
  const reportError = (error, stage) => {
    console.warn(stage + ' failed, falling back to download:', error);
    if (opts.onError) opts.onError(error, stage);
  };
  const fsTypes = [{ description, accept: { [mimeType]: extensions } }];
  const hasFS = typeof window !== 'undefined' && 'showSaveFilePicker' in window;
  let handle = null; // FileSystemFileHandle открытого/сохранённого файла

  return {
    hasHandle: () => !!handle,
    currentName: () => (handle ? handle.name : null),
    forget() { handle = null; },
    /** Открыть файл: FS Access API (запоминает handle) или <input type=file>. @returns {Promise<{text:string, name:string}|null>} null при отмене */
    async open() {
      if (hasFS && 'showOpenFilePicker' in window) {
        try {
          const [h] = await window.showOpenFilePicker({ types: fsTypes, multiple: false });
          const f = await h.getFile();
          handle = h;
          return { text: await f.text(), name: f.name };
        } catch (e) {
          if (e && e.name === 'AbortError') return null;
          // SecurityError и прочее — падаем на input-фоллбек
        }
      }
      return new Promise(resolve => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = extensions.join(',');
        inp.onchange = e => {
          const f = e.target.files[0];
          if (!f) { resolve(null); return; }
          const rdr = new FileReader();
          rdr.onload = ev => resolve({ text: String(ev.target.result), name: f.name });
          rdr.readAsText(f);
        };
        inp.click();
      });
    },
    /** Сохранить: в запомненный файл, иначе как saveAs. @returns {Promise<boolean>} false при отмене */
    async save(text) {
      if (handle) {
        try {
          const w = await handle.createWritable();
          await w.write(text); await w.close();
          return true;
        } catch (e) {
          if (e && e.name === 'AbortError') return false;
          // После await повторный picker уже может потерять user activation.
          // Поэтому сразу используем надёжный download-fallback.
          reportError(e, 'save to remembered file');
          handle = null;
          downloadBlob(text, suggestedName, mimeType);
          return true;
        }
      }
      return this.saveAs(text);
    },
    /** Сохранить с выбором места (запоминает handle); без FS API — скачивание
     *  (при наличии opts.promptName — с запросом имени файла). */
    async saveAs(text) {
      if (hasFS) {
        try {
          const h = await window.showSaveFilePicker({ suggestedName, types: fsTypes });
          const w = await h.createWritable();
          await w.write(text); await w.close();
          handle = h;
          return true;
        } catch (e) {
          if (e && e.name === 'AbortError') return false;
          // SecurityError (iframe), сбой записи большого файла и т.п. — фоллбек
          // на скачивание, с логом причины (Проблемы9 з.6.1: раньше — тишина)
          reportError(e, 'showSaveFilePicker/write/close');
        }
      }
      let name = suggestedName;
      if (opts.promptName) {
        const n = await opts.promptName(suggestedName);
        if (n === null) return false;
        if (n) name = n;
      }
      downloadBlob(text, name, mimeType);
      return true;
    },
  };
}

/* ===== Автосохранение в IndexedDB ===== */

function idbOpen(dbName, storeName) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(storeName); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function idbReq(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Автосохранение состояния в IndexedDB (переживает закрытие вкладки).
 * @param {{dbName?:string, storeName?:string, key?:string, debounceMs?:number}} [opts]
 */
export function createAutosave(opts = {}) {
  const dbName = opts.dbName || 'tool-autosave';
  const storeName = opts.storeName || 'autosave';
  const key = opts.key || 'state';
  const debounceMs = opts.debounceMs ?? 1000;
  let timer = null;
  let dbPromise = null;
  const db = () => (dbPromise || (dbPromise = idbOpen(dbName, storeName)));

  return {
    /** @returns {Promise<{savedAt:number, data:any}|null>} */
    async load() {
      try {
        const d = await db();
        const rec = await idbReq(d.transaction(storeName, 'readonly').objectStore(storeName).get(key));
        return rec || null;
      } catch (e) { return null; }
    },
    async save(data) {
      try {
        const d = await db();
        await idbReq(d.transaction(storeName, 'readwrite').objectStore(storeName).put({ savedAt: Date.now(), data }, key));
        return true;
      } catch (e) { return false; }
    },
    /** Отложенное сохранение: dataFn зовётся в момент записи, не при планировании. */
    schedule(dataFn) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; this.save(dataFn()); }, debounceMs);
    },
    async clear() {
      if (timer) { clearTimeout(timer); timer = null; }
      try {
        const d = await db();
        await idbReq(d.transaction(storeName, 'readwrite').objectStore(storeName).delete(key));
      } catch (e) { /* нет БД — нечего чистить */ }
    },
  };
}
