const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { selectModel, importModel, downloadModel, verifyModel } = require('../src/voice/v31-model');

function expectedFor(bytes, filename = 'v3.1.tar.gz') {
  return {
    filename,
    version: 'v3.1',
    size: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    downloadUrl: 'https://example.invalid/v3.1.tar.gz',
    source: 'test',
  };
}

test('V3.1 model is opt-in and accepts only exact verified bytes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-v31-full-test-'));
  try {
    const bytes = Buffer.from('full v3.1 model');
    const expected = expectedFor(bytes);
    const source = path.join(dir, 'source');
    const data = path.join(dir, 'profile');
    fs.writeFileSync(source, bytes);
    assert.equal(selectModel(data, true, expected).active, false);
    const target = importModel(source, data, expected);
    assert.equal(selectModel(data, false, expected).active, false);
    assert.equal(selectModel(data, true, expected).active, true);
    assert.equal(verifyModel(target, expected), true);
    fs.writeFileSync(source, Buffer.alloc(bytes.length, 0));
    assert.throws(() => importModel(source, data, expected), /SHA-256/);
    assert.deepEqual(fs.readFileSync(target), bytes);
    fs.writeFileSync(target, Buffer.alloc(bytes.length, 0));
    assert.equal(selectModel(data, true, expected).active, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('V3.1 download verifies bytes and rejects a wrong hash without replacing the file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-v31-download-test-'));
  try {
    const bytes = Buffer.from('downloaded v3.1 model');
    const expected = expectedFor(bytes);
    const ok = await downloadModel(dir, true, {
      expected,
      fetchImpl: async () => new Response(bytes, { headers: { 'content-type': 'application/gzip' } }),
    });
    assert.equal(ok.active, true);
    assert.equal(verifyModel(ok.file, expected), true);
    const bad = expectedFor(Buffer.from('different bytes'));
    const failed = await downloadModel(dir, true, {
      expected: { ...bad, filename: 'other.tar.gz' },
      fetchImpl: async () => new Response(Buffer.from('wrong bytes'), { headers: { 'content-type': 'application/gzip' } }),
    });
    assert.equal(failed.active, false);
    assert.match(failed.reason, /SHA-256|размер/);
    assert.equal(fs.existsSync(path.join(dir, 'other.tar.gz')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
