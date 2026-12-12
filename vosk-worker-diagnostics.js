const fs = require('node:fs');

// vosk-browser 0.0.8 embeds its worker as Base64 in the browser bundle.
// Fail visibly if an upstream release changes the code this patch relies on.
function replaceOnce(source, original, replacement) {
  const offset = source.indexOf(original);
  if (offset < 0 || source.indexOf(original, offset + original.length) >= 0) {
    throw Object.assign(Error('Vosk worker patch point missing or ambiguous: ' + original), { code: 'VOSK_BUNDLE_INCOMPATIBLE' });
  }
  return source.slice(0, offset) + replacement + source.slice(offset + original.length);
}

function instrumentVoskBundle(bundle) {
  const match = /var WorkerFactory = createBase64WorkerFactory\('([A-Za-z0-9+/=]+)'/.exec(bundle);
  if (!match) throw Object.assign(Error('Embedded Vosk worker missing'), { code: 'VOSK_BUNDLE_INCOMPATIBLE' });
  let worker = Buffer.from(match[1], 'base64').toString('utf8').replace(/\r\n/g, '\n');
  worker = replaceOnce(worker, 'this.load(modelUrl)', 'this.loadStage = "wasm";\n                this.load(modelUrl)');
  worker = replaceOnce(worker, 'ctx.postMessage({ event: "error", error: error.message });', `ctx.postMessage({
                        event: "error",
                        error: error?.message || String(error),
                        diagnostics: {
                            stage: this.loadStage,
                            name: error?.name,
                            code: error?.code,
                            stack: error?.stack,
                            rawValue: typeof error === "number" ? error : undefined
                        }
                    });`);
  for (const [source, stage] of [
    ['this.Vosk.SetLogLevel(this.logger.getLogLevel());', 'cache-read'],
    ['const fullModelUrl = new URL(modelUrl,', 'archive-download-extract'],
    ['this.logger.verbose(`Syncing filesystem`);', 'cache-write'],
    ['this.model = new this.Vosk.Model(modelPath);', 'model-create'],
  ]) {
    worker = replaceOnce(worker, source, `this.loadStage = "${stage}";\n                    ${source}`);
  }
  worker = replaceOnce(worker, 'this.model.delete();\n                close();', 'try { this.model?.delete(); } finally { close(); }');
  return bundle.replace(match[1], Buffer.from(worker).toString('base64'));
}

let browserBundle;
function voskBrowserBundle() {
  browserBundle ??= instrumentVoskBundle(fs.readFileSync(require.resolve('vosk-browser/dist/vosk.js'), 'utf8'));
  return browserBundle;
}

module.exports = { instrumentVoskBundle, voskBrowserBundle };
