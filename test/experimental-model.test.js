const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { experimentalModel, EXPERIMENTS } = require('../src/voice/experimental-model');

function makeModel(dir) {
  const folder = path.join(dir, 'model');
  fs.mkdirSync(path.join(folder, 'conf'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'conf', 'model.conf'),
    '--min-active=200\n--max-active=3000\n--beam=10.0\n--lattice-beam=2.0\n--frame-subsampling-factor=3\n');
  const archive = path.join(dir, 'base.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', dir, 'model']);
  return archive;
}

function readConf(archive) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-exp-read-'));
  try {
    execFileSync('tar', ['-xzf', archive, '-C', dir]);
    return fs.readFileSync(path.join(dir, 'model', 'conf', 'model.conf'), 'utf8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('experimental model variants change only decoder parameters', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-exp-test-'));
  try {
    const base = makeModel(dir);
    assert.deepEqual(Object.keys(EXPERIMENTS), ['frames3', 'fast', 'accurate']);
    const frames = experimentalModel(base, 'frames3');
    try {
      const conf = readConf(frames.file);
      assert.match(conf, /--frames-per-chunk=3/);
      assert.match(conf, /--max-active=3000/);
      assert.equal((conf.match(/--frames-per-chunk/g) || []).length, 1);
    } finally { frames.cleanup(); }
    const fast = experimentalModel(base, 'fast');
    try {
      const conf = readConf(fast.file);
      assert.match(conf, /--frames-per-chunk=3/);
      assert.match(conf, /--max-active=1500/);
      assert.match(conf, /--beam=8/);
      assert.match(conf, /--lattice-beam=1.5/);
      assert.equal((conf.match(/--max-active/g) || []).length, 1);
    } finally { fast.cleanup(); }
    const accurate = experimentalModel(base, 'accurate');
    try {
      const conf = readConf(accurate.file);
      assert.match(conf, /--frames-per-chunk=1/);
      assert.match(conf, /--max-active=5000/);
      assert.match(conf, /--beam=12/);
      assert.match(conf, /--lattice-beam=3/);
    } finally { accurate.cleanup(); }
    assert.throws(() => experimentalModel(base, 'unknown'), /Unknown experimental model/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
