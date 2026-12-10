// One retry budget for navigation errors and renderer crashes.
function createRecovery(load,onExhausted,{limit=3,delay=1000}={}){
 let attempts=0,timer=null,stopped=false;
 function fail(){
  if(stopped||timer!==null)return;
  if(attempts>=limit){stopped=true;onExhausted();return;}
  attempts++;
  timer=setTimeout(()=>{timer=null;if(!stopped)load();},delay*attempts);
 }
 function reset(){clearTimeout(timer);timer=null;attempts=0;stopped=false;}
 function close(){reset();stopped=true;}
 return {fail,reset,close,isStopped:()=>stopped};
}
module.exports={createRecovery};
