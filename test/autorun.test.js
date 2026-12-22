const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  AUTORUN_KEY, VALUE_NAME, isVoiceInvokerEntry, parseRegQuery,
  cleanupAutorun, setAutorun, getAutorunStatus, launcherPathFor,
} = require('../src/desktop/autorun');

const QUERY = [
  'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  '    VoiceInvoker    REG_SZ    "C:\\New\\VoiceInvoker-Launcher.exe" --no-dota',
  '    VoiceInvoker-old    REG_SZ    "C:\\Old\\VoiceInvoker-Launcher.exe" --no-dota',
  '    Voice Invoker    REG_SZ    "C:\\Old2\\VoiceInvoker.exe"',
  '    OtherApp    REG_SZ    "C:\\Other\\app.exe"',
  '',
].join('\r\n');

function mockRegistry(output = QUERY) {
  const calls = [];
  const impl = (file, args) => {
    calls.push({ file, args });
    if (args[0] === 'query') return output;
    return '';
  };
  return { calls, impl };
}

test('registry query parser reads names, types and values', () => {
  const entries = parseRegQuery(QUERY);
  assert.equal(entries.length, 4);
  assert.deepEqual(entries[0], {
    name: 'VoiceInvoker', type: 'REG_SZ', value: '"C:\\New\\VoiceInvoker-Launcher.exe" --no-dota',
  });
  assert.equal(entries[3].name, 'OtherApp');
});

test('only Voice Invoker entries are classified as duplicates', () => {
  assert.equal(isVoiceInvokerEntry('VoiceInvoker', '"C:\\x\\VoiceInvoker-Launcher.exe" --no-dota'), true);
  assert.equal(isVoiceInvokerEntry('Voice Invoker', '"C:\\x\\VoiceInvoker.exe"'), true);
  assert.equal(isVoiceInvokerEntry('VoiceInvoker 1.1.2b', '"C:\\x\\VoiceInvoker-Launcher.exe"'), true);
  assert.equal(isVoiceInvokerEntry('OtherApp', '"C:\\x\\VoiceInvoker-Launcher.exe"'), true);
  assert.equal(isVoiceInvokerEntry('OtherApp', '"C:\\Other\\app.exe"'), false);
  assert.equal(isVoiceInvokerEntry('VoiceInvokerHelper', '"C:\\Other\\app.exe"'), false);
});

test('cleanup removes old duplicates and keeps the current value', () => {
  const { calls, impl } = mockRegistry();
  const result = cleanupAutorun({ execFileSyncImpl: impl });
  assert.deepEqual(result.removed.map((entry) => entry.name), ['VoiceInvoker-old', 'Voice Invoker']);
  const deleted = calls.filter((call) => call.args[0] === 'delete').map((call) => call.args[3]);
  assert.deepEqual(deleted, ['VoiceInvoker-old', 'Voice Invoker']);
  assert.ok(!deleted.includes('VoiceInvoker'));
  assert.ok(!deleted.includes('OtherApp'));
});

test('enabling autorun writes the launcher and removes old versions', () => {
  const { calls, impl } = mockRegistry();
  const result = setAutorun(true, 'C:\\App\\VoiceInvoker-Launcher.exe', { execFileSyncImpl: impl });
  assert.equal(result.enabled, true);
  assert.equal(result.value, '"C:\\App\\VoiceInvoker-Launcher.exe" --no-dota');
  const add = calls.find((call) => call.args[0] === 'add');
  assert.ok(add);
  assert.equal(add.args[1], AUTORUN_KEY);
  assert.equal(add.args[2], '/v');
  assert.equal(add.args[3], VALUE_NAME);
  assert.equal(add.args[7], '"C:\\App\\VoiceInvoker-Launcher.exe" --no-dota');
  assert.deepEqual(result.removed.map((entry) => entry.name), ['VoiceInvoker-old', 'Voice Invoker']);
});

test('disabling autorun removes every Voice Invoker entry', () => {
  const { calls, impl } = mockRegistry();
  const result = setAutorun(false, 'C:\\App\\VoiceInvoker-Launcher.exe', { execFileSyncImpl: impl });
  assert.equal(result.enabled, false);
  const deleted = calls.filter((call) => call.args[0] === 'delete').map((call) => call.args[3]);
  assert.deepEqual(deleted, ['VoiceInvoker', 'VoiceInvoker-old', 'Voice Invoker']);
});

test('status reports enabled state and duplicate names', () => {
  const { impl } = mockRegistry();
  const status = getAutorunStatus({ execFileSyncImpl: impl });
  assert.equal(status.enabled, true);
  assert.equal(status.value, '"C:\\New\\VoiceInvoker-Launcher.exe" --no-dota');
  assert.deepEqual(status.duplicates, ['VoiceInvoker-old', 'Voice Invoker']);
});

test('launcher path prefers the installed GUI launcher', () => {
  const exe = path.join('C:', 'App', 'VoiceInvoker.exe');
  const launcher = path.join('C:', 'App', 'VoiceInvoker-Launcher.exe');
  assert.equal(launcherPathFor(exe, (file) => file.endsWith('VoiceInvoker-Launcher.exe')), launcher);
  assert.equal(launcherPathFor(exe, () => false), exe);
});
