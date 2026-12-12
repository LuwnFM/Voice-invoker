const fs=require('node:fs');
function rotateLargeLog(file,max=5*1024*1024){
 try{
  if(fs.statSync(file).size<=max)return;
  fs.copyFileSync(file,file+'.previous');
  fs.truncateSync(file,0);
 }catch(e){if(e.code!=='ENOENT')console.warn('Log rotation unavailable:',e.code||e.message);}
}
const path=require('node:path');
const {saveTextAtomic}=require('./config-storage');
const historyHeader='Voice Invoker — история запусков (сначала новые)\n';
const runSeparator=/^=== Voice Invoker — журнал от \d{4}-\d{2}-\d{2}T[\d:.]+Z ===\n/gm;

function readLog(file){
 try{
  return {text:fs.readFileSync(file,'utf8'),date:fs.statSync(file).mtime.toISOString()};
 }catch(error){
  if(error.code!=='ENOENT')throw error;
  return {text:'',date:''};
 }
}

function formatRun({text,date}){
 return text ? `=== Voice Invoker — журнал от ${date} ===\n${text}${text.endsWith('\n')?'':'\n'}` : '';
}

function rotateRunLog(directory){
 const current=path.join(directory,'log.txt');
 const previous=path.join(directory,'log.previous.txt');
 const legacyPrevious=path.join(directory,'log.previous2.txt');
 const currentRun=formatRun(readLog(current));
 const history=readLog(previous);
 let previousRuns;
 if(history.text.startsWith(historyHeader)){
  const offsets=[...history.text.matchAll(runSeparator)].map(match=>match.index);
  previousRuns=offsets.map((start,index)=>history.text.slice(start,offsets[index+1]));
 }else{
  previousRuns=[formatRun(history),formatRun(readLog(legacyPrevious))].filter(Boolean);
 }
 // If the process stopped after saving history but before clearing log.txt,
 // the same completed run may already be the newest history entry.
 if(currentRun&&currentRun!==previousRuns[0])previousRuns.unshift(currentRun);
 if(previousRuns.length)saveTextAtomic(previous,historyHeader+previousRuns.slice(0,4).join(''));
 fs.writeFileSync(current,'');
 fs.rmSync(legacyPrevious,{force:true});
}
module.exports={rotateLargeLog,rotateRunLog};
