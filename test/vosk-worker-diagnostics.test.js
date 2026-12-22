const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { voskBrowserBundle } = require('../src/voice/vosk-worker-diagnostics');
const { errorDetails } = require('../src/app/error-details');

function loadWorker(mockWasm) {
  const bundle = voskBrowserBundle();
  const encoded = /var WorkerFactory = createBase64WorkerFactory\('([^']+)'/.exec(bundle)[1];
  const worker = Buffer.from(encoded, 'base64').toString('utf8');
  /** @type {(data: object) => void} */
  let dispatch = (_data) => { throw Error('Worker did not register a message listener'); };
  let closed = false;
  const messages = [];
  const listener = new Promise(resolve => {
    vm.runInNewContext(worker.replace('=> LoadVosk()', '=> mockWasm()'), {
      mockWasm, console: { error() {} },
      self: {
        addEventListener(_type, onMessage) { dispatch = data => onMessage({ data }); },
        postMessage(message) { messages.push(message); resolve(message); },
      },
      location: { href: 'blob:http://localhost:3055/worker' },
      URL,
      close() { closed = true; },
    });
  });
  dispatch({ action: 'load', modelUrl: 'http://localhost:3055/model-ru.tar.gz' });
  return { listener, terminate: () => dispatch({ action: 'terminate' }), isClosed: () => closed, messages };
}

test('the bundled worker keeps a raw WASM exception and safely terminates without a model', async () => {
  const worker = loadWorker(() => Promise.reject(5848456));
  const result = await worker.listener;
  assert.equal(result.event, 'error');
  assert.equal(result.error, '5848456');
  assert.equal(result.diagnostics.rawValue, 5848456);
  assert.equal(result.diagnostics.stage, 'wasm');
  worker.terminate();
  assert.equal(worker.isClosed(), true);
  assert.equal(worker.messages.length, 1);
});

test('the worker reports the model construction stage and exact error details', async () => {
  const error = Object.assign(Error('broken model graph\nsecond line'), { code: 23 });
  const worker = loadWorker(async () => ({
    SetLogLevel() {}, FS: { mkdir() {}, mount() {} },
    async syncFilesystem() {}, async downloadAndExtract() {},
    Model: class { constructor() { throw error; } },
  }));
  const result = await worker.listener;
  assert.equal(result.diagnostics.stage, 'model-create');
  assert.equal(result.diagnostics.code, 23);
  assert.equal(result.diagnostics.stack, error.stack);
  assert.equal(result.error, error.message);
});

test('structured error fields retain full output and numeric return codes', () => {
  const text = 'Длинная ошибка\n'.repeat(2000);
  const error = Object.assign(new Error(text), { code: 5, status: 12, stderr: Buffer.from(text) });
  const details = errorDetails(error);
  assert.equal(details.code, 5);
  assert.equal(details.status, 12);
  assert.equal(details.message, text);
  assert.equal(details.stderr, text);
  assert.equal(details.stack, error.stack);
});
