const fs=require('node:fs');
function rotateLargeLog(file,max=5*1024*1024){
 try{
  if(fs.statSync(file).size<=max)return;
  fs.copyFileSync(file,file+'.previous');
  fs.truncateSync(file,0);
 }catch(e){if(e.code!=='ENOENT')console.warn('Log rotation unavailable:',e.code||e.message);}
}
module.exports={rotateLargeLog};
