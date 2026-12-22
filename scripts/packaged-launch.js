// The installed GUI launcher uses Electron's embedded Node, never npm or a BAT.
const path=require('node:path');
const {reportError}=require('../src/app/error-details');
const {setupDota}=require('../gsi-setup');
const {initializeUserData}=require('../src/app/user-data');
const {verifyPackaged}=require('./check-packaged-runtime');
const {launchBackground}=require('./launch');
const root=path.resolve(__dirname,'..');
async function main(){
  initializeUserData(root);
  verifyPackaged();
  try{
    const result=await setupDota(root,{launch:!process.argv.includes('--no-dota')});
    console.log('GSI '+(result.changed?'installed: ':'already current: ')+result.target);
    if(result.alreadyRunning){process.env.VI_OFFER_DOTA_RESTART='1';console.log('Dota already running; asking before restarting with GSI and borderless flags.');}
  }catch(e){
    reportError('gsi','setup',e);
    process.env.VI_SETUP_FAILED='1';
    process.env.VI_REOPEN_SETTINGS='1';
  }
  launchBackground(root);
}
if(require.main===module)main().catch(e=>{reportError('launcher','packaged-start',e);process.exitCode=1;});
