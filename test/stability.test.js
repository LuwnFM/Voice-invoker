const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {installIntegration,uninstallIntegration,targetFor}=require('../gsi-setup');
const {closeDota,listProcesses,processPath,sameExecutable}=require('../src/desktop/windows-process');
const {createRecovery}=require('../src/desktop/recovery');
test('native GSI install preserves original, skips unchanged files and restores on uninstall',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'vi-gsi-'));
 try{
  const dota=path.join(root,'Dota'),exe=path.join(dota,'game','bin','win64','dota2.exe'),target=targetFor(dota);
  fs.mkdirSync(path.dirname(exe),{recursive:true});fs.writeFileSync(exe,'fixture');
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'original');
  fs.writeFileSync(path.join(root,path.basename(target)),'"uri" "http://127.0.0.1:3055/gsi" "token" "voice_invoke"');
  assert.equal(installIntegration(root,dota,{},root).changed,true);
  const old=new Date(1000000000);fs.utimesSync(target,old,old);
  assert.equal(installIntegration(root,dota,{},root).changed,false);
  assert.equal(fs.statSync(target).mtimeMs,old.getTime());
  fs.writeFileSync(target,'external');assert.throws(()=>installIntegration(root,dota,{},root),/changed externally/);
  assert.throws(()=>uninstallIntegration(root),/changed externally/);
  fs.writeFileSync(target,fs.readFileSync(path.join(root,path.basename(target))));
  uninstallIntegration(root);assert.equal(fs.readFileSync(target,'utf8'),'original');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('native process restart checks identity and access, never kills unrelated process',async()=>{
 let posts=0,closed=0,waits=0;
 const actual='C:\\Dota\\game\\bin\\win64\\dota2.exe';
 const api={open:()=>1,close:()=>closed++,query:(_h,_f,buf,size)=>{buf.write(actual,'utf16le');size[0]=actual.length;return 1;},wait:()=>waits++>=2?0:258,top:()=>5,next:()=>null,owner:(_h,pid)=>{pid[0]=7;},visible:()=>1,post:()=>{posts++;return 1;}};
 const opts={list:()=>[7],api,sleep:async()=>{},same:(a,b)=>a===b};
 await assert.rejects(closeDota('C:\\Other\\dota2.exe',opts),/WRONG_PROCESS/);
 assert.equal(posts,0);
 await assert.rejects(closeDota(actual,{...opts,api:{...api,open:()=>null,lastError:()=>5}}),
  {message:'RESTART_PROCESS_ACCESS_DENIED',api:'OpenProcess',win32Error:5,processId:7,returnValue:0});
 await assert.rejects(closeDota(actual,{...opts,list:()=>[7,8]}),/AMBIGUOUS/);
 await closeDota(actual,opts);assert.equal(posts,1);assert.equal(closed,2);
});
test('renderer recovery uses one bounded retry budget for overlapping failures',async()=>{
 let loads=0,exhausted=0;
 const recovery=createRecovery(()=>{loads++;recovery.fail();recovery.fail();},()=>exhausted++,{delay:1,limit:3});
 recovery.fail();recovery.fail();await new Promise(r=>setTimeout(r,60));
 assert.equal(loads,3);assert.equal(exhausted,1);
 recovery.fail();assert.equal(exhausted,1);recovery.close();
});

test('native Windows process lookup returns the real executable without admin rights',{skip:process.platform!=='win32'},()=>{assert.ok(listProcesses(path.basename(process.execPath)).includes(process.pid));assert.ok(sameExecutable(processPath(process.pid),process.execPath));});

test('all managed Steam launches require GSI and borderless arguments',()=>{
 const {DOTA_LAUNCH_ARGS}=require('../gsi-setup');
 assert.deepEqual([...DOTA_LAUNCH_ARGS],['-applaunch','570','-gamestateintegration','-windowed','-noborder']);
});

test('managed Steam launch arguments include GSI and borderless flags',()=>{
 const {DOTA_LAUNCH_ARGS}=require('../gsi-setup');
 assert.deepEqual([...DOTA_LAUNCH_ARGS],['-applaunch','570','-gamestateintegration','-windowed','-noborder']);
});
