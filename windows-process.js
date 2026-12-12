// Read process identities without PowerShell or elevation. Never terminate a process.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
function listProcesses(name){
 if(process.platform!=='win32')return [];
 const output=execFileSync('tasklist.exe',['/FI','IMAGENAME eq '+name,'/FO','CSV','/NH'],{encoding:'utf8',windowsHide:true,timeout:5000});
 return output.split(/\r?\n/).map(line=>/^"([^"]+)","(\d+)"/.exec(line)).filter(m=>m&&m[1].toLowerCase()===name.toLowerCase()).map(m=>Number(m[2]));
}
/** @returns {Record<string, (...args:any[])=>any>} */
function native(){
 const koffi=require('koffi'),k=koffi.load('kernel32.dll'),u=koffi.load('user32.dll');
 return {
  lastError:k.func('uint32 __stdcall GetLastError(void)'),
  open:k.func('void * __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)'),
  close:k.func('int __stdcall CloseHandle(void *handle)'),
  query:k.func('int __stdcall QueryFullProcessImageNameW(void *handle, uint32 flags, void *name, _Inout_ uint32 *size)'),
  wait:k.func('uint32 __stdcall WaitForSingleObject(void *handle, uint32 milliseconds)'),
  top:u.func('void * __stdcall GetTopWindow(void *hwnd)'),
  next:u.func('void * __stdcall GetWindow(void *hwnd, uint32 command)'),
  owner:u.func('uint32 __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32 *pid)'),
  visible:u.func('int __stdcall IsWindowVisible(void *hwnd)'),
  post:u.func('int __stdcall PostMessageW(void *hwnd, uint32 message, uintptr_t wparam, intptr_t lparam)')
 };
}
function imagePath(api,handle){
 const buf=Buffer.alloc(32768*2),size=[32768];
 return api.query(handle,0,buf,size)?buf.toString('utf16le',0,size[0]*2):null;
}
function processPath(pid){
 if(process.platform!=='win32')return null;
 const api=native(),handle=api.open(0x1000,0,pid);
 if(!handle)return null;
 try{return imagePath(api,handle);}finally{api.close(handle);}
}
function sameExecutable(a,b){
 try{return fs.realpathSync.native(a).toLowerCase()===fs.realpathSync.native(b).toLowerCase();}catch{return false;}
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function restartError(code, api, call, processId, returnValue, win32Error=api.lastError?.()){
 return Object.assign(Error(code),{code,api:call,processId,returnValue,win32Error});
}
async function closeDota(expected,{list=listProcesses,api=native(),sleep=pause,same=sameExecutable,now=Date.now}={}){
 const ids=list('dota2.exe');
 if(ids.length>1)throw Error('RESTART_AMBIGUOUS_PROCESS');
 if(!ids.length)return;
 const pid=ids[0],handle=api.open(0x1000|0x100000,0,pid);
 if(!handle)throw restartError('RESTART_PROCESS_ACCESS_DENIED',api,'OpenProcess',pid,0);
 try{
  const actual=imagePath(api,handle);
  if(!actual)throw restartError('RESTART_PROCESS_ACCESS_DENIED',api,'QueryFullProcessImageNameW',pid,0);
  if(!same(actual,expected))throw Error('RESTART_WRONG_PROCESS');
  if(api.wait(handle,0)===0)return;
  let sent=false,postError;
  for(let hwnd=api.top(null),count=0;hwnd&&count++<10000;hwnd=api.next(hwnd,2)){
   const owner=[0];api.owner(hwnd,owner);
   if(owner[0]!==pid||!api.visible(hwnd)||api.next(hwnd,4))continue;
   if(api.wait(handle,0)===0)return;
   // Re-check the window's owner immediately before posting WM_CLOSE.
   const check=[0];api.owner(hwnd,check);
   if(check[0]!==pid)continue;
   if(api.post(hwnd,0x10,0,0)){sent=true;break;}
   postError=restartError('RESTART_CLOSE_REFUSED',api,'PostMessageW(WM_CLOSE)',pid,0);
  }
  if(!sent){if(api.wait(handle,0)===0)return;throw postError||Object.assign(Error('RESTART_CLOSE_REFUSED'),{code:'RESTART_CLOSE_REFUSED',processId:pid});}
  const deadline=now()+20000;
  while(now()<deadline){const status=api.wait(handle,0);if(status===0)return;if(status!==258)throw restartError('RESTART_PROCESS_ACCESS_DENIED',api,'WaitForSingleObject',pid,status);await sleep(100);}
  const status=api.wait(handle,0);
  if(status!==0)throw Object.assign(Error('RESTART_CLOSE_TIMEOUT'),{code:'RESTART_CLOSE_TIMEOUT',processId:pid,api:'WaitForSingleObject',returnValue:status,win32Error:status===0xffffffff?api.lastError?.():undefined});
 }finally{api.close(handle);}
}
module.exports={listProcesses,processPath,sameExecutable,closeDota};
