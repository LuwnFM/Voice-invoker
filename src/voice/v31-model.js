// Full Vosk Dota RU V3.1 model: verified archive selection, import and download.
// The archive is never modified; V2 remains available as a fallback.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const manifest = require('../../model-manifest-v3.1.json');

function verifyBytes(bytes, expected) {
  return bytes.length === expected.size &&
    crypto.createHash('sha256').update(bytes).digest('hex') === expected.sha256;
}

function verifyModel(file, expected = manifest) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size !== expected.size) return false;
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === expected.sha256;
  } catch {
    return false;
  }
}

function selectModel(dir, enabled, expected = manifest) {
  const file = path.join(dir, expected.filename);
  if (enabled === false) return { file, active: false, reason: 'V3.1 disabled' };
  return {
    file,
    active: verifyModel(file, expected),
    reason: enabled === true ? 'V3.1 verification' : 'V3.1 disabled',
  };
}

function importModel(source, dir, expected = manifest) {
  // Read once, validate exactly the bytes to be stored, then use an atomic rename.
  const stat = fs.statSync(source);
  if (!stat.isFile() || stat.size !== expected.size) throw Error('Размер архива не соответствует V3.1');
  const bytes = fs.readFileSync(source);
  if (!verifyBytes(bytes, expected)) throw Error('SHA-256 архива не соответствует V3.1');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, expected.filename);
  if (verifyModel(file, expected)) return file;
  const temp = file + '.' + crypto.randomUUID() + '.part';
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return file;
}

/** @param {string} dir @param {boolean} enabled @param {{expected?:{filename:string,version:string,size:number,sha256:string,downloadUrl:string,source:string},fetchImpl?:typeof fetch,log?:(message:string)=>void,logError?:(component:string,stage:string,error:any,context?:object)=>void}} [options] */
async function downloadModel(dir, enabled, {
  expected = manifest, fetchImpl = globalThis.fetch, log = (_message) => {}, logError,
} = {}) {
  const current = selectModel(dir, enabled, expected);
  if (current.active || enabled === false) return current;
  if (!expected.downloadUrl) return current;
  let tmp;
  try {
    fs.mkdirSync(dir, { recursive: true });
    log('Скачиваю модель Vosk V3.1 (~48 МБ)...');
    const response = await fetchImpl(expected.downloadUrl, {
      redirect: 'follow', signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) throw Object.assign(Error('HTTP ' + response.status + ' ' + response.statusText), { code: response.status });
    if (/text\/html|application\/json/i.test(response.headers.get('content-type') || '')) {
      throw new Error('Сервер вернул страницу вместо архива V3.1');
    }
    if (!response.body) throw new Error('Пустой ответ V3.1');
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > expected.size) throw new Error('Размер V3.1 превышает manifest');
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks, length);
    if (!verifyBytes(bytes, expected)) throw new Error('V3.1 SHA-256 или размер не совпали');
    tmp = current.file + '.' + crypto.randomUUID() + '.part';
    fs.writeFileSync(tmp, bytes, { flag: 'wx' });
    fs.renameSync(tmp, current.file);
    log('Vosk V3.1 скачана и проверена (SHA-256 OK)');
    return { file: current.file, active: true, reason: 'verified V3.1' };
  } catch (error) {
    logError?.('model', 'download-v3', error, { source: expected.downloadUrl });
    return { file: current.file, active: false, reason: 'download failed: ' + error.message };
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
}

module.exports = { verifyModel, selectModel, importModel, downloadModel, manifest };
