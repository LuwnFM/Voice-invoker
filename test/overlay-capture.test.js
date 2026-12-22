const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('capture loss aborts active recognizer and pending finals without submitting a cast',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','ui/overlay-ui.js'),'utf8');
 const start=source.indexOf('  function abortRecognition()'),end=source.indexOf('  function stopCapture(',start);
 assert.ok(start>=0&&end>start);
 let removed=0,reset=0,cleared=0,screamResets=0;
 const ctx=vm.createContext({listening:true,rec:{remove(){removed++;}},flushing:[{}],flushTimer:1,preroll:[1,2],prerollSamples:2,resetUtterance(){reset++;},screamDetector:{reset(){screamResets++;}},clearTimeout(){cleared++;}});
 vm.runInContext(source.slice(start,end)+'\nabortRecognition();',ctx);
 assert.equal(ctx.listening,false);assert.equal(ctx.rec,null);assert.equal(ctx.flushing.length,0);assert.equal(ctx.flushTimer,null);assert.equal(ctx.preroll.length,0);assert.equal(ctx.prerollSamples,0);assert.equal(removed,1);assert.equal(reset,1);assert.equal(cleared,1);assert.equal(screamResets,1);
});

test('the HUD distinguishes the saved switch, test mode and temporary game availability',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','ui/overlay-ui.js'),'utf8');
 const start=source.indexOf('  function holdStatus('),end=source.indexOf('  let holdState=',start);
 assert.ok(start>=0&&end>start);
 const status=vm.runInNewContext(source.slice(start,end)+';holdStatus');
 const profile={mode:'active',screamEnabled:true,screamReady:false,screamThresholds:{a:-17}};
 assert.equal(status({...profile,screamEnabled:false},false),'off');
 assert.equal(status(profile,false),'Каст пока недоступен');
 assert.equal(status({...profile,mode:'default'},false),'Ожидание данных Dota');
 assert.equal(status(profile,true),'Тест без нажатий');
 assert.equal(status({...profile,screamReady:true},false),'ready');
 const html=fs.readFileSync(path.join(__dirname,'..','ui/overlay.html'),'utf8');
 const panel=html.slice(html.indexOf('<div id="mic"'),html.indexOf('<div id="cast"'));
 assert.doesNotMatch(panel,/Слушаю|Voice Invoker|listeningHero/);
 assert.match(panel,/LuwnFM/);
});
