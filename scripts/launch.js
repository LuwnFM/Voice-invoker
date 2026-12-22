// Supervise the actual Electron process, optionally independently of the console.
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const RESTART = 75;
const {reportError}=require('../src/app/error-details');
const {initializeUserData}=require('../src/app/user-data');
function launch(entry = root, reopen = process.env.VI_REOPEN_SETTINGS==='1', offer = process.env.VI_OFFER_DOTA_RESTART==='1') {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, VI_SUPERVISED: '1', VI_REOPEN_SETTINGS: reopen ? '1' : '0' };
  delete env.VI_OFFER_DOTA_RESTART;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_OVERRIDE_DIST_PATH;
  const executable = process.env.VI_PACKAGED==='1' ? process.execPath : require('electron');
  if(typeof executable!=='string')throw Error('Electron executable path unavailable');
  const child = spawn(executable, [entry,...(offer?['--vi-offer-dota-restart']:[])], { cwd: root, env, stdio: 'inherit' });
  child.once('error', e => { reportError('launcher','electron-spawn',e); process.exitCode = 1; });
  child.once('exit', (code, signal) => {
    if (code === RESTART) { console.log('Voice Invoker: перезапуск завершён, запускаю новый экземпляр...'); launch(entry, true, false); }
    else {
      if(code!==0||signal)reportError('launcher','electron-exit',{code,signal,message:'Electron завершился с ошибкой'});
      process.exitCode = code === 0 && !signal ? 0 : (code || 1);
    }
  });
}
// Detached supervisor has no inherited console or pipe handles. Its diagnostic
// output survives closing the original terminal. It exits when Electron exits.
function launchBackground(entry = root) {
  const dir=initializeUserData(root);
  const logFile=path.join(dir,'launcher.log');
  require('../src/app/log-rotation').rotateLargeLog(logFile);
  const fd = fs.openSync(logFile, 'a');
  let child;
  try {
    child = spawn(process.execPath, ['-e', 'require("./scripts/launch").launch(process.argv[1])', entry], {
      cwd: root, detached: true, windowsHide: true, stdio: ['ignore', fd, fd],
    });
  } finally { fs.closeSync(fd); }
  child.once('error', e => { reportError('launcher','supervisor-spawn',e); process.exitCode = 1; });
  child.once('spawn', () => {
    console.log('Voice Invoker background supervisor PID ' + child.pid);
    if(process.env.VI_LIFECYCLE_DIR&&process.env.VI_TEST_START_LAUNCHER==='1')fs.writeFileSync(path.join(process.env.VI_LIFECYCLE_DIR,'supervisor-pid'),String(child.pid));
    child.unref();
  });
}
if (require.main === module) {
  try {
    if (process.argv.includes('--background')) launchBackground();
    else launch();
  } catch (e) { reportError('launcher','start',e); process.exitCode = 1; }
}
module.exports = { launch, launchBackground };
