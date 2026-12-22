const {reportError,errorLine}=require('./src/app/error-details');
// Shared setup for the launcher, repair action and uninstaller. No PowerShell.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {steamRoot}=require('./src/game/dota-bindings');
const {discoverDota}=require('./src/app/diagnostics');
const {listProcesses,processPath,closeDota}=require('./src/desktop/windows-process');
const {dataDirectory}=require('./src/app/user-data');
const {REQUIRED,reconcileLaunchOptions}=require('./src/game/steam-launch-options');
const CFG='gamestate_integration_voice_invoke.cfg';
const DOTA_LAUNCH_ARGS=Object.freeze(['-applaunch','570',...REQUIRED]);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const atomic=(file,bytes)=>{
 const tmp=file+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(tmp,bytes,{flag:'wx'});fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}
};
const validDota=folder=>!!folder&&fs.existsSync(path.join(folder,'game','bin','win64','dota2.exe'));
function targetFor(folder){return path.join(folder,'game','dota','cfg','gamestate_integration',CFG);}
function samePath(a,b){return path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();}
function validateRecord(record){
 if(!record||typeof record.target!=='string'||!path.isAbsolute(record.target)||typeof record.hadOriginal!=='boolean'||typeof record.original!=='string'||!/^([a-f0-9]{64})$/i.test(record.installedHash))throw Error('GSI_RECORD_INVALID');
 const folder=path.resolve(path.dirname(record.target),'..','..','..','..');
 if(!samePath(record.target,targetFor(folder)))throw Error('GSI_RECORD_INVALID');
 return record;
}
function restore(record){
 validateRecord(record);
 if(fs.existsSync(record.target)&&hash(fs.readFileSync(record.target))!==record.installedHash.toUpperCase())throw Error('GSI changed externally; keeping original and backup');
 if(record.hadOriginal){
  if(!fs.existsSync(path.dirname(record.target)))throw Error('Original folder is missing; keeping backup');
  atomic(record.target,Buffer.from(record.original,'base64'));
 }else fs.rmSync(record.target,{force:true});
}
/** @param {string} root @param {string} folder @param {{port?:number,authToken?:string}} settings @param {string} dataDir */
function installIntegration(root,folder,settings={},dataDir=dataDirectory()){
 if(!validDota(folder))throw Error('DOTA_NOT_FOUND');
 const target=targetFor(folder),statePath=path.join(root,'.dota-install.json');
 const port=settings.port??3055,token=settings.authToken??'voice_invoke';
 if(!Number.isInteger(port)||port<1||port>65535||typeof token!=='string'||!/^[A-Za-z0-9_-]+$/.test(token))throw Error('Invalid GSI port or token');
 const bytes=Buffer.from(fs.readFileSync(path.join(root,CFG),'utf8').replace('127.0.0.1:3055/gsi','127.0.0.1:'+port+'/gsi').replace('"voice_invoke"','"'+token+'"'),'utf8');
 const newHash=hash(bytes),previous=fs.existsSync(statePath)?validateRecord(readJson(statePath)):null;
 let state=previous;
 if(previous&&!samePath(previous.target,target)){
  // Preserve the complete record before migrating; do not touch a different
  // Steam library automatically, including its original file.
  const backupDir=path.join(dataDir,'legacy-backups');
  fs.mkdirSync(backupDir,{recursive:true});
  const oldBytes=fs.readFileSync(statePath),backup=path.join(backupDir,'gsi-'+hash(oldBytes)+'.json');
  if(!fs.existsSync(backup))fs.writeFileSync(backup,oldBytes,{flag:'wx'});
  if(hash(fs.readFileSync(backup))!==hash(oldBytes))throw Error('GSI backup verification failed');
  state=null;
 }
 const current=fs.existsSync(target)?fs.readFileSync(target):null;
 if(state&&current&&hash(current)!==state.installedHash.toUpperCase())throw Error('GSI changed externally; not overwriting it');
 if(state&&current&&hash(current)===newHash&&state.installedHash.toUpperCase()===newHash)return {target,changed:false,migrated:false,launchRequested:false,alreadyRunning:false};
 const next={target,hadOriginal:state?state.hadOriginal:!!current,original:state?state.original:current?.toString('base64')||'',installedHash:newHash};
 fs.mkdirSync(path.dirname(target),{recursive:true});
 // Write the recovery record before replacing the config. Restore the previous
 // record if writing the target fails; a power failure leaves an explicit conflict.
 atomic(statePath,JSON.stringify(next,null,2));
 try{atomic(target,bytes);}catch(e){
  if(previous)atomic(statePath,JSON.stringify(previous,null,2));else fs.rmSync(statePath,{force:true});
  throw e;
 }
 return {target,changed:true,migrated:!!previous&&!state,launchRequested:false,alreadyRunning:false};
}
function uninstallIntegration(root){
 const file=path.join(root,'.dota-install.json');
 if(!fs.existsSync(file))return;
 restore(readJson(file));fs.unlinkSync(file);
}
function storedFolder(root){
 try{const r=validateRecord(readJson(path.join(root,'.dota-install.json')));const folder=path.resolve(path.dirname(r.target),'..','..','..','..');return validDota(folder)?folder:null;}catch{return null;}
}
async function setupDota(root,{folder=null,launch=false,restart=false,settings=null,dataDir=dataDirectory()}={}){
 if(restart&&process.env.VI_LIFECYCLE_DIR)throw Error('Restart disabled in lifecycle tests');
 let stage='discover-dota';
 try {
  const steam=steamRoot();
  const ids=listProcesses('dota2.exe');
  const exe=ids.length===1?processPath(ids[0]):null;
  const dota=folder||discoverDota(steam,exe)||storedFolder(root);
  if(!validDota(dota))throw Error('DOTA_NOT_FOUND');
  if((launch||restart)&&!steam)throw Error('RESTART_STEAM_MISSING');
  if(!settings){try{settings=readJson(path.join(dataDir,'config.json'));}catch(e){if(e.code!=='ENOENT')throw e;settings=readJson(path.join(root,'config.json'));}}
  stage='install-config';
  const result=installIntegration(root,dota,settings,dataDir);
  if((restart||(launch&&!ids.length))&&!process.env.VI_LIFECYCLE_DIR){
   stage='steam-options';
   const status=reconcileLaunchOptions(steam,dataDir);
   console.log('Steam launch options:',status);
  }
  if(restart){
   stage='close-dota';
   await closeDota(path.join(dota,'game','bin','win64','dota2.exe'));
  }
  if((launch||restart)&&!process.env.VI_LIFECYCLE_DIR){
   stage='launch-dota';
   const remaining=listProcesses('dota2.exe');
   if(restart&&remaining.length)throw Error('RESTART_GAME_STILL_RUNNING');
   if(remaining.length)result.alreadyRunning=true;
   if(!remaining.length){
    await new Promise((resolve,reject)=>{
     const child=spawn(path.join(steam,'steam.exe'),[...DOTA_LAUNCH_ARGS],{detached:true,windowsHide:true,stdio:'ignore'});
     child.once('error',reject);child.once('spawn',()=>{child.unref();resolve(undefined);});
    });
    result.launchRequested=true;
   }
  }
  return result;
 } catch(error) {
  throw Object.assign(error,{stage});
 }
}
if(require.main===module){
 (async()=>{
  if(process.argv.includes('--uninstall'))return uninstallIntegration(__dirname);
  const arg=process.argv.indexOf('--dota-path');
  const folder=arg>=0?process.argv[arg+1]:null;
  const result=await setupDota(__dirname,{folder,launch:process.argv.includes('--launch')});
  console.log('GSI '+(result.changed?'installed: ':'already current: ')+result.target);
  if(result.alreadyRunning&&process.argv.includes('--offer-restart'))process.exitCode=3;
 })().catch(error=>{
  const uninstall=process.argv.includes('--uninstall');
  const stage=uninstall?'uninstall':'setup';
  reportError('gsi',stage,error);
  if(uninstall){
   try{
    const directory=dataDirectory();
    fs.mkdirSync(directory,{recursive:true});
    fs.appendFileSync(path.join(directory,'installer.log'),errorLine('gsi',stage,error)+'\n');
   }catch(logError){reportError('logs','uninstall-append',logError);}
  }
  process.exitCode=1;
 });
}
module.exports={installIntegration,uninstallIntegration,setupDota,targetFor,storedFolder,DOTA_LAUNCH_ARGS};
