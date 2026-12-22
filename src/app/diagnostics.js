// Read-only diagnostics: inspect the running process and the saved Steam settings
// separately. Never edit Steam, close the game or apply input.
const {execFile}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const {parseVdf,readBindings,readVdfFile,chooseSteamAccount,BINDING_SUFFIX,steamRoot,registry}=require('../game/dota-bindings');
const {listProcesses,processPath}=require('../desktop/windows-process');
const {inspectLaunchOptions}=require('../game/steam-launch-options');
const flag=/ (?:-gamestateintegration)(?=\s|$)/i;
const hasFlag=value=>flag.test(' '+String(value||'').trim());
function hasBorderlessFlags(value){
 if(!value)return null;
 const args=String(value).trim();
 return /(?:^|\s)-windowed(?=\s|$)/i.test(args)&&/(?:^|\s)-noborder(?=\s|$)/i.test(args)&&!/(?:^|\s)-(?:fullscreen|full)(?=\s|$)/i.test(args);
}
const chooseAccount=chooseSteamAccount;
function savedLaunchOptions(text){
 const store=parseVdf(text).userlocalconfigstore;
 const apps=store?.software?.valve?.steam?.apps;
 if(!apps||typeof apps!=='object')return null;
 return hasFlag(apps['570']?.launchoptions);
}
function discoverDota(steam,exe){
 const valid=dir=>dir&&fs.existsSync(path.join(dir,'game','bin','win64','dota2.exe'));
 if(exe){const dir=path.resolve(path.dirname(exe),'..','..','..');if(valid(dir))return dir;}
 if(!steam)return null;
 const libs=[steam];
 try{
  const v=parseVdf(readVdfFile(path.join(steam,'steamapps','libraryfolders.vdf'))).libraryfolders;
  for(const entry of Object.values(v||{}))if(entry&&typeof entry==='object'&&entry.path)libs.push(entry.path);
 }catch{}
 for(const lib of libs){
  const apps=path.join(lib,'steamapps');
  try{const install=parseVdf(readVdfFile(path.join(apps,'appmanifest_570.acf'))).appstate?.installdir;
   if(install&&valid(path.join(apps,'common',install)))return path.join(apps,'common',install);
  }catch{}
  const standard=path.join(apps,'common','dota 2 beta');if(valid(standard))return standard;
 }
 return null;
}
function inspectSteam(steam,active,logFailure=(_component,_stage,_error)=>{}){
 if(!steam)return {launchOptionsConflict:null,savedWindowedLaunch:null,launchOptionsIssue:'account-unavailable',savedLaunchFlag:null,bindings:null,bindingsIssue:'steam-not-found'};
 try{
  const id=chooseAccount(steam,active);
  if(!id)return {launchOptionsConflict:null,savedWindowedLaunch:null,launchOptionsIssue:'account-unavailable',savedLaunchFlag:null,bindings:null,bindingsIssue:'account-unknown'};
  const root=path.join(steam,'userdata',id);
  const bindingFile=path.join(root,BINDING_SUFFIX);
  const options=inspectLaunchOptions(steam,id,error=>logFailure('steam','read-launch-options',error));
  let savedLaunchFlag=null;
  try{savedLaunchFlag=savedLaunchOptions(readVdfFile(path.join(root,'config','localconfig.vdf')));}catch(error){logFailure('steam','read-gsi-launch-flag',error);}
  try{
   const bindings=readBindings(readVdfFile(bindingFile));
   return {...options,savedLaunchFlag,bindings,bindingsIssue:null,bindingFile};
  }catch(error){logFailure('bindings','read-dota-file',error);return {...options,savedLaunchFlag,bindings:null,bindingsIssue:'bindings-unreadable',bindingFile};}
 }catch(error){logFailure('steam','identify-account',error);return {launchOptionsConflict:null,savedWindowedLaunch:null,launchOptionsIssue:'account-unavailable',savedLaunchFlag:null,bindings:null,bindingsIssue:'account-unknown'};}
}
let state={running:null,windowedLaunch:null,launchFlag:null,steamRunning:null,steamPath:null,dotaPath:null,launchOptionsConflict:null,savedWindowedLaunch:null,launchOptionsIssue:null,savedLaunchFlag:null,bindings:null,bindingsIssue:null},at=0,pending=null;
function processStatus(force=false,logFailure=(_component,_stage,_error)=>{}){
 if(!force&&Date.now()-at<30000)return Promise.resolve(state);
 if(pending)return pending;
 pending=new Promise(resolve=>{
   const script="$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $p=Get-CimInstance Win32_Process -Filter \"Name='dota2.exe'\" | Select-Object -First 1; $s=Get-Process steam -ErrorAction SilentlyContinue; $root=(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath; if(-not $root){$root=(Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam' -ErrorAction SilentlyContinue).InstallPath}; if(-not $root){$root=Join-Path ${env:ProgramFiles(x86)} 'Steam'}; $active=(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam\\ActiveProcess' -ErrorAction SilentlyContinue).ActiveUser; [pscustomobject]@{running=[bool]$p;commandLine=$p.CommandLine;exe=$p.ExecutablePath;steamRunning=[bool]$s;steamPath=$root;active=$active}|ConvertTo-Json -Compress";
   execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:4000},(err,out,stderr)=>{
     try{
       if(err)throw Object.assign(err,{stdout:out,stderr});
       const data=JSON.parse(String(out||'').trim());
       const steam=steamRoot()||(data.steamPath&&fs.existsSync(path.join(data.steamPath,'steam.exe'))?data.steamPath:null);
       const ids=data.running&&!data.exe?listProcesses('dota2.exe'):[];
       const exe=data.exe||(ids.length===1?processPath(ids[0]):null);
       state={running:data.running,windowedLaunch:data.running?hasBorderlessFlags(data.commandLine):null,launchFlag:data.running&&data.commandLine?hasFlag(data.commandLine):null,steamRunning:data.steamRunning,steamPath:steam,dotaPath:discoverDota(steam,exe),...inspectSteam(steam,data.active,logFailure)};
     }catch(error){logFailure('windows','inspect-processes',error);try{const steam=steamRoot(),ids=listProcesses('dota2.exe');state={running:ids.length>0,windowedLaunch:null,launchFlag:null,steamRunning:listProcesses('steam.exe').length>0,steamPath:steam,dotaPath:discoverDota(steam,ids.length===1?processPath(ids[0]):null),...inspectSteam(steam,registry('HKCU\\Software\\Valve\\Steam\\ActiveProcess','ActiveUser'),logFailure)};}catch(error){logFailure('windows','inspect-processes-fallback',error);state={running:null,windowedLaunch:null,launchFlag:null,steamRunning:null,steamPath:null,dotaPath:null,launchOptionsConflict:null,savedWindowedLaunch:null,launchOptionsIssue:null,savedLaunchFlag:null,bindings:null,bindingsIssue:'process-unavailable'};}}
     at=Date.now();pending=null;resolve(state);
   });
 });return pending;
}
function bindingSignature(bindings){
 if(!bindings||!Object.keys(bindings.keys||{}).length)return null;
 const ordered=value=>Object.entries(value||{}).sort(([a],[b])=>a.localeCompare(b));
 return JSON.stringify([ordered(bindings.keys),ordered(bindings.slotCastModes),ordered(bindings.itemCastModes),[...(bindings.warnings||[])].sort()]);
}
const {currentIssues}=require('./support-issues');
function supportReport(d,history=null){
 // Explicit allowlist. Never copy raw log lines, local paths, microphone labels,
 // Steam account IDs, authentication tokens or user-defined phrases/transcripts.
 const {version,electron,os,running,steamRunning,savedLaunchFlag,launchFlag,windowedLaunch,launchOptionsConflict,savedWindowedLaunch,launchOptionsIssue,dotaFound,gsiInstalled,gsiConfigMatches,itemsConfigured,gsiAgeMs,gsiRejected,hero,alive,selected,slots,abilities,items,bindingMatches,bindingsChanged,bindingWatching,bindingsIssue,bindingWarningsCount,voiceReady,voicePhase,voiceFailed,hookReady,hookFailed,enabled,modelVerified,modelAvailable,modelDictionaryReady,configInvalid,configBackup,experimentalActive,experimentalModel,modelVersion,profile,port,serverReady,testOnly,activePhrases,repairFailed,setupFailedAtStartup,lastCastStatus,lastCastReason,chatOpen,lastListenIssue,listening,inputReady,safeGraphics,diagnosticInput,inputRights,effectiveSettings}=d;
 const recent=history?.lines()||[];
 const current=currentIssues(d);
 return ['Voice Invoker — отчёт для поддержки',new Date().toISOString(),
   '== Состояние на момент отчёта ==',...(current.length?current:['Явных проблем не обнаружено.']),
   '== Последние ошибки и отказы за этот запуск (UTC) ==',
   ...(recent.length?recent:['Ошибок и отказов не записано.']),
   '== Диагностика ==',JSON.stringify({version,electron,os,running,steamRunning,savedLaunchFlag,launchFlag,windowedLaunch,launchOptionsConflict,savedWindowedLaunch,launchOptionsIssue,dotaFound,gsiInstalled,gsiConfigMatches,itemsConfigured,gsiAgeMs,gsiRejected,hero,alive,selected,slots,abilities,items,bindingMatches,bindingsChanged,bindingWatching,bindingsIssue,bindingWarningsCount,voiceReady,voicePhase,voiceFailed,hookReady,hookFailed,enabled,modelVerified,modelAvailable,modelDictionaryReady,configInvalid,configBackup,experimentalActive,experimentalModel,modelVersion,profile,port,serverReady,testOnly,activePhrases,repairFailed,setupFailedAtStartup,lastCastStatus,lastCastReason,chatOpen,lastListenIssue,listening,inputReady,safeGraphics,diagnosticInput,inputRights,effectiveSettings},null,2)].join('\n');
}
module.exports={processStatus,hasFlag,hasBorderlessFlags,savedLaunchOptions,discoverDota,chooseAccount,inspectSteam,supportReport,bindingSignature};
