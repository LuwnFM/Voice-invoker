// Never modify the verified base model. Experimental variants live only in a temporary directory.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { execFileSync } = require('node:child_process');

const EXPERIMENTS = Object.freeze({
  frames3: {
    label: 'frames-per-chunk=3',
    suffix: 'f3',
    conf: { 'frames-per-chunk': 3 },
  },
  fast: {
    label: 'Быстрый декодер',
    suffix: 'fast',
    conf: { 'frames-per-chunk': 3, 'max-active': 1500, beam: 8.0, 'lattice-beam': 1.5 },
  },
  accurate: {
    label: 'Точный декодер',
    suffix: 'accurate',
    conf: { 'frames-per-chunk': 1, 'max-active': 5000, beam: 12.0, 'lattice-beam': 3.0 },
  },
});

function experimentalModel(base, experiment = 'frames3') {
  const spec = EXPERIMENTS[experiment];
  if (!spec) throw Error('Unknown experimental model: ' + experiment);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-invoker-experimental-'));
  const tar = process.platform === 'win32'
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
  const run = args => execFileSync(tar, args, { cwd: dir, windowsHide: true, timeout: 120000 });
  try {
    run(['-xzf', base]);
    const dirs = fs.readdirSync(dir, { withFileTypes: true }).filter(x => x.isDirectory());
    if (dirs.length !== 1) throw Error('Unexpected model layout');
    const folder = dirs[0].name, conf = path.join(dir, folder, 'conf', 'model.conf');
    let contents = fs.readFileSync(conf, 'utf8');
    for (const key of Object.keys(spec.conf)) {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      contents = contents.replace(new RegExp('^\\s*--' + escaped + '(?:=|\\s+).*$', 'gm'), '');
    }
    contents = contents.trimEnd() + '\n' +
      Object.entries(spec.conf).map(([key, value]) => '--' + key + '=' + value).join('\n') + '\n';
    fs.writeFileSync(conf, contents);
    const file = path.join(dir, 'experimental-' + experiment + '.tar.gz');
    run(['-czf', file, folder]);
    fs.rmSync(path.join(dir, folder), { recursive: true, force: true });
    return {
      file, experiment, suffix: spec.suffix, label: spec.label,
      cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

module.exports = { experimentalModel, EXPERIMENTS };
