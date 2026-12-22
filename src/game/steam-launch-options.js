// Modify only the Dota 570 LaunchOptions scalar, with Steam fully closed.
// Never serialize the whole VDF or expose its contents to diagnostics.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chooseSteamAccount,registry,parseVdf}=require('./dota-bindings');
const {listProcesses}=require('../desktop/windows-process');
const REQUIRED=Object.freeze(['-gamestateintegration','-windowed','-noborder']);
const aliases=new Map([['-sw','-windowed'],['-window','-windowed'],['-startwindowed','-windowed']]);
const incompatible=new Set(['-fullscreen','-full','-exclusivefullscreen','-border','-nogamestateintegration']);
function splitOptions(value){
 const result=[];let start=-1,quoted=false,slashes=0;
 for(let i=0;i<value.length;i++){
  const c=value[i];
  if(start<0){if(/\s/.test(c))continue;start=i;}
  if(c==='"'&&slashes%2===0)quoted=!quoted;
  if(!quoted&&/\s/.test(c)){result.push(value.slice(start,i));start=-1;}
  slashes=c==='\\'?slashes+1:0;
 }
 if(quoted)throw Error('STEAM_OPTIONS_UNCLOSED_QUOTE');
 if(start>=0)result.push(value.slice(start));
 return result;
}
function planLaunchOptions(value){
 const parts=splitOptions(value),kept=[],seen=new Set();let conflict=false;
 for(const raw of parts){
  if(/%command%/i.test(raw))throw Error('STEAM_OPTIONS_CUSTOM_COMMAND');
  const lower=raw.replace(/^"([^"]+)"$/,'$1').toLowerCase(),name=lower.split('=')[0],canonical=aliases.get(name)||name;
  if(incompatible.has(name)){conflict=true;continue;}
  if(REQUIRED.includes(canonical)){
   if(seen.has(canonical)||lower!==name)conflict=true;
   seen.add(canonical);continue;
  }
  kept.push(raw);
 }
 const complete=REQUIRED.every(flag=>seen.has(flag));
 return {conflict,complete,normalized:[...kept,...REQUIRED].join(' ')};
}
// Strict span parser: preserve all original bytes outside the selected scalar.
// Duplicate or missing parent paths are not guessed; directives are rejected.
function launchSpan(source){
 const lex=/\s+|\/\/[^\r\n]*|"(?:\\["\\]|\\(?!["\\])|[^"\\\r\n])*"|[{}]|[^\s{}"]+/gy;
 let i=source.charCodeAt(0)===0xfeff?1:0;
 const target=['userlocalconfigstore','software','valve','steam','apps','570'];
 let found=null,appEnd=null;
 function next(){
  while(i<source.length){
   if(/^\0+$/.test(source.slice(i)))return null;
   lex.lastIndex=i;const m=lex.exec(source);
   if(!m)throw Error('STEAM_VDF_INVALID');
   const start=i;i=lex.lastIndex;const raw=m[0];
   if(/^\s|^\/\//.test(raw))continue;
   if(raw.startsWith('#')||raw.startsWith('['))throw Error('STEAM_VDF_UNSUPPORTED');
   return {start,end:i,raw,value:raw.startsWith('"')?raw.slice(1,-1).replace(/\\(["\\])/g,'$1'):raw};
  }
  return null;
 }
 function block(prefix,depth,nested){
  if(depth>128)throw Error('STEAM_VDF_INVALID');
  const relevant=prefix!==null,keys=new Set();
  for(;;){
   const key=next();
   if(!key){if(nested)throw Error('STEAM_VDF_INVALID');return;}
   if(key.raw==='}'){if(!nested)throw Error('STEAM_VDF_INVALID');if(relevant&&prefix.length===target.length)appEnd=key.start;return;}
   if(key.raw==='{')throw Error('STEAM_VDF_INVALID');
   const name=key.value.toLowerCase(),val=next();
   if(!val||val.raw==='}')throw Error('STEAM_VDF_INVALID');
   const parent=relevant&&prefix.length<target.length&&name===target[prefix.length];
   const scalar=relevant&&prefix.length===target.length&&name==='launchoptions';
   if(parent||scalar){if(keys.has(name))throw Error('STEAM_VDF_AMBIGUOUS');keys.add(name);}
   if(val.raw==='{'){if(scalar)throw Error('STEAM_VDF_INVALID');block(parent?[...prefix,name]:null,depth+1,true);}
   else{if(parent)throw Error('STEAM_VDF_INVALID');if(scalar)found=val;}
  }
 }
 block([],0,false);
 return {found,appEnd};
}
function readEncoding(bytes){
 let encoding='utf8',bom=Buffer.alloc(0),text;
 if(bytes[0]===255&&bytes[1]===254){encoding='utf16le';bom=bytes.subarray(0,2);text=bytes.subarray(2).toString('utf16le');}
 else if(bytes[0]===254&&bytes[1]===255){encoding='utf16be';bom=bytes.subarray(0,2);text=Buffer.from(bytes.subarray(2)).swap16().toString('utf16le');}
 else{text=bytes.toString('utf8');}
 const encode=value=>Buffer.concat([bom,encoding==='utf16be'?Buffer.from(value,'utf16le').swap16():Buffer.from(value,encoding==='utf16le'?'utf16le':'utf8')]);
 if(!encode(text).equals(bytes))throw Error('STEAM_VDF_ENCODING');
 return {text,encode};
}
const quote=value=>'"'+value.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
function planVdf(bytes){
 const {text,encode}=readEncoding(bytes),{found,appEnd}=launchSpan(text);
 if(appEnd===null)return null;
 const old=found?.value||'',plan=planLaunchOptions(old);
 // Missing required flags are supplied at invocation; persist only if Steam is
 // offline, or if an actual conflicting option needs correction.
 if(!plan.conflict&&plan.complete)return {...plan,bytes};
 const replacement=quote(plan.normalized);
 const updated=found?text.slice(0,found.start)+replacement+text.slice(found.end):text.slice(0,appEnd)+'\n\t\t\t\t\t\t"LaunchOptions"\t\t'+replacement+'\n'+text.slice(appEnd);
 const check=parseVdf(updated).userlocalconfigstore?.software?.valve?.steam?.apps?.['570']?.launchoptions;
 if(check!==plan.normalized)throw Error('STEAM_VDF_VERIFY');
 return {...plan,bytes:encode(updated)};
}
function optionsFile(steam,account){return path.join(steam,'userdata',account,'config','localconfig.vdf');}
function inspectLaunchOptions(steam,account,onError=(_error)=>{}){
 try{
  const result=planVdf(fs.readFileSync(optionsFile(steam,account)));
  return result?{launchOptionsConflict:result.conflict,savedWindowedLaunch:result.complete&&!result.conflict,launchOptionsIssue:null}:{launchOptionsConflict:null,savedWindowedLaunch:null,launchOptionsIssue:'app-not-found'};
 }catch(error){onError(error);return {launchOptionsConflict:null,savedWindowedLaunch:null,launchOptionsIssue:'unreadable'};}
}
function reconcileLaunchOptions(steam,dataDir,{active=registry('HKCU\\Software\\Valve\\Steam\\ActiveProcess','ActiveUser'),running=()=>listProcesses('steam.exe').length>0,choose=chooseSteamAccount}={}){
 let account;
 try{account=choose(steam,active);}catch{return 'account-unknown';}
 if(!account)return 'account-unknown';
 const file=optionsFile(steam,account);
 let bytes;
 try{bytes=fs.readFileSync(file);}catch(e){if(e.code==='ENOENT')return 'file-not-found';throw e;}
 const plan=planVdf(bytes);
 if(!plan)return 'app-not-found';
 if(plan.bytes.equals(bytes))return 'unchanged';
 if(running()){
  if(plan.conflict)throw Error('STEAM_OPTIONS_EXIT_REQUIRED');
  return 'flags-supplied-on-launch';
 }
 const real=fs.realpathSync(file),expected=path.join(fs.realpathSync(steam),'userdata',account,'config','localconfig.vdf');
 if(real.toLowerCase()!==expected.toLowerCase())throw Error('STEAM_OPTIONS_UNEXPECTED_PATH');
 const digest=crypto.createHash('sha256').update(bytes).digest('hex');
 const backupDir=path.join(dataDir,'steam-launch-backups');
 fs.mkdirSync(backupDir,{recursive:true});
 const backup=path.join(backupDir,digest+'.vdf');
 try{fs.writeFileSync(backup,bytes,{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}
 if(!fs.readFileSync(backup).equals(bytes))throw Error('STEAM_OPTIONS_BACKUP_FAILED');
 const temp=file+'.vi-'+crypto.randomUUID()+'.tmp';
 try{
  fs.writeFileSync(temp,plan.bytes,{flag:'wx',mode:fs.statSync(file).mode});
  if(running())throw Error('STEAM_OPTIONS_EXIT_REQUIRED');
  if(!fs.readFileSync(file).equals(bytes))throw Error('STEAM_OPTIONS_CHANGED');
  fs.renameSync(temp,file);
  if(!fs.readFileSync(file).equals(plan.bytes))throw Error('STEAM_OPTIONS_VERIFY_FAILED');
 }finally{fs.rmSync(temp,{force:true});}
 return 'updated';
}
module.exports={REQUIRED,planLaunchOptions,planVdf,inspectLaunchOptions,reconcileLaunchOptions};
