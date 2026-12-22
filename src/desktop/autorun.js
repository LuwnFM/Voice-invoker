// Windows startup registration for the installed launcher.
// Only HKCU\...\Run is touched; old Voice Invoker entries from previous
// versions or install folders are removed so they cannot accumulate.
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const AUTORUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const VALUE_NAME = 'VoiceInvoker';
const ENTRY_NAME = /^voice\s*invoker(?:[\s._-].*)?$/i;
const ENTRY_VALUE = /voiceinvoker(?:-launcher)?\.exe/i;
/** @typedef {(file:string,args:string[],options?:object)=>string} RegRunner */
/** @type {RegRunner} */
const defaultRunner = /** @type {any} */ (execFileSync);

function isVoiceInvokerEntry(name, value) {
  const n = String(name || '').trim();
  const v = String(value || '');
  return ENTRY_NAME.test(n) || ENTRY_VALUE.test(v);
}

function parseRegQuery(output) {
  const entries = [];
  for (const line of String(output || '').split(/\r?\n/)) {
    const match = /^\s{2,}(.+?)\s{2,}(REG_(?:EXPAND_)?SZ)\s{2,}(.*)$/.exec(line);
    if (!match) continue;
    entries.push({ name: match[1].trim(), type: match[2], value: match[3].trim() });
  }
  return entries;
}

/** @param {{execFileSyncImpl?:RegRunner}} [options] */
function listAutorun({ execFileSyncImpl = defaultRunner } = {}) {
  try {
    const output = execFileSyncImpl('reg.exe', ['query', AUTORUN_KEY], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
    });
    return parseRegQuery(output);
  } catch {
    return [];
  }
}

/** @param {string} name @param {{execFileSyncImpl?:RegRunner}} [options] */
function deleteValue(name, { execFileSyncImpl = defaultRunner } = {}) {
  try {
    execFileSyncImpl('reg.exe', ['delete', AUTORUN_KEY, '/v', name, '/f'], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

/** @param {{keepName?:string,execFileSyncImpl?:RegRunner,log?:(message:string)=>void}} [options] */
function cleanupAutorun({ keepName = VALUE_NAME, execFileSyncImpl = defaultRunner, log = (_message) => {} } = {}) {
  const removed = [];
  for (const entry of listAutorun({ execFileSyncImpl })) {
    if (!isVoiceInvokerEntry(entry.name, entry.value)) continue;
    if (keepName && entry.name.toLowerCase() === keepName.toLowerCase()) continue;
    if (deleteValue(entry.name, { execFileSyncImpl })) {
      removed.push(entry);
      log('Автозапуск: удалена старая запись ' + entry.name);
    }
  }
  return { removed };
}

/** @param {boolean} enabled @param {string} launcherPath @param {{execFileSyncImpl?:RegRunner,log?:(message:string)=>void}} [options] */
function setAutorun(enabled, launcherPath, { execFileSyncImpl = defaultRunner, log = (_message) => {} } = {}) {
  if (enabled) {
    const value = '"' + launcherPath + '" --no-dota';
    execFileSyncImpl('reg.exe', ['add', AUTORUN_KEY, '/v', VALUE_NAME, '/t', 'REG_SZ', '/d', value, '/f'], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
    });
    const { removed } = cleanupAutorun({ keepName: VALUE_NAME, execFileSyncImpl, log });
    return { enabled: true, value, removed };
  }
  const removed = [];
  for (const entry of listAutorun({ execFileSyncImpl })) {
    if (!isVoiceInvokerEntry(entry.name, entry.value)) continue;
    if (deleteValue(entry.name, { execFileSyncImpl })) removed.push(entry);
  }
  return { enabled: false, value: '', removed };
}

/** @param {{execFileSyncImpl?:RegRunner}} [options] */
function getAutorunStatus({ execFileSyncImpl = defaultRunner } = {}) {
  const entries = listAutorun({ execFileSyncImpl }).filter((entry) => isVoiceInvokerEntry(entry.name, entry.value));
  const current = entries.find((entry) => entry.name.toLowerCase() === VALUE_NAME.toLowerCase());
  return {
    enabled: entries.length > 0,
    value: current?.value || entries[0]?.value || '',
    duplicates: entries.filter((entry) => entry.name.toLowerCase() !== VALUE_NAME.toLowerCase()).map((entry) => entry.name),
    entries,
  };
}

function launcherPathFor(execPath, exists = (file) => {
  try { return require('node:fs').existsSync(file); } catch { return false; }
}) {
  const dir = path.dirname(execPath);
  const launcher = path.join(dir, 'VoiceInvoker-Launcher.exe');
  if (exists(launcher)) return launcher;
  return execPath;
}

module.exports = {
  AUTORUN_KEY, VALUE_NAME, isVoiceInvokerEntry, parseRegQuery,
  listAutorun, cleanupAutorun, setAutorun, getAutorunStatus, launcherPathFor,
};
