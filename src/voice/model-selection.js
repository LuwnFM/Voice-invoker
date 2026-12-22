const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const manifest = require('../../model-manifest.json');

function verifyBytes(bytes, expected) {
  return bytes.length === expected.size && crypto.createHash('sha256').update(bytes).digest('hex') === expected.sha256;
}

/** @param {string} modelDir @param {boolean|undefined} enabled @param {{filename:string,size:number,sha256:string}} [expected] */
function selectExpandedModel(modelDir, enabled, expected = manifest) {
  const file = path.join(modelDir, expected.filename);
  if (enabled === false) return { file, active: false, reason: 'disabled' };
  try {
    const bytes = fs.readFileSync(file);
    if (!verifyBytes(bytes, expected)) {
      return { file, active: false, reason: 'checksum mismatch' };
    }
    return { file, active: true, reason: 'verified V2' };
  } catch (error) {
    return { file, active: false, reason: error.code === 'ENOENT' ? 'missing' : error.message, error };
  }
}
// Download only once, and never replace a local archive with unverified bytes.
/** @param {string} modelDir @param {boolean|undefined} enabled @param {{expected?:{filename:string,size:number,sha256:string,downloadUrl:string},fetchImpl?:typeof fetch,log?:(...messages:string[])=>void,logError?:(component:string,stage:string,error:any,context?:object)=>void}} [options] */
async function downloadExpandedModel(modelDir, enabled, { expected = manifest, fetchImpl = globalThis.fetch, log = (...messages) => {}, logError } = {}) {
  const current = selectExpandedModel(modelDir, enabled, expected);
  if (current.active || enabled === false) return current;
  if(current.error?.code!=='ENOENT'&&current.error)logError?.('model','read-v2',current.error);
  let tmp;
  try {
    fs.mkdirSync(modelDir, { recursive: true });
    log('Скачиваю модель Invoker V2 (~46 МБ)...');
    const response = await fetchImpl(expected.downloadUrl, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw Object.assign(Error('HTTP ' + response.status + ' ' + response.statusText),{code:response.status});
    if (/text\/html|application\/json/i.test(response.headers.get('content-type') || '')) {
      throw new Error('Google Drive returned a web page, not the model; check public download access');
    }
    if (!response.body) throw new Error('Empty download');
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > expected.size) {
        throw new Error('Model size exceeds manifest');
      }
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks, length);
    if (!verifyBytes(bytes, expected)) throw new Error('Model SHA-256 or size mismatch');
    tmp = current.file + '.' + crypto.randomUUID() + '.part';
    fs.writeFileSync(tmp, bytes, { flag: 'wx' });
    fs.renameSync(tmp, current.file);
    log('Invoker V2 скачана и проверена (SHA-256 OK)');
    return { file: current.file, active: true, reason: 'verified V2' };
  } catch (error) {
    logError?.('model','download-v2',error,{source:new URL(expected.downloadUrl).hostname});
    return { file: current.file, active: false, reason: 'download failed: ' + error.message };
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
}
/** @type {typeof downloadExpandedModel} */
async function prepareExpandedModel(modelDir,enabled,options={}){
 const first=await downloadExpandedModel(modelDir,enabled,options);
 if(first.active||enabled===false||options.expected||options.fetchImpl)return first;
 options.log?.('Основной источник V2 недоступен; проверяю резервный архив GitHub.');
 return downloadExpandedModel(modelDir,enabled,{...options,expected:{...manifest,downloadUrl:'https://github.com/LuwnFM/Voice-invoker/releases/download/v1.1.0-rc.6/vosk-model-small-ru-invoker.tar.gz'}});
}
module.exports = { selectExpandedModel, prepareExpandedModel };
