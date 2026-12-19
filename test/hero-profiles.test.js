const test=require('node:test');
const assert=require('node:assert/strict');
const {snapshot,resolve,resolveScream}=require('../hero-profiles');
const {createScreamDetector}=require('../scream-detector');
const g=(hero,ids,extra={})=>({hero:'npc_dota_hero_'+hero,at:1000,alive:true,abilities:Object.fromEntries(ids.map(id=>[id,{}])),...extra});
test('default, known, stale and unknown heroes',()=>{
  assert.equal(snapshot(null).mode,'default');
  assert.equal(snapshot(g('invoker',[]),1000).mode,'invoker');
  assert.equal(snapshot(g('future',[]),1000).mode,'unavailable');
  assert.equal(snapshot(g('pudge',[]),6000).mode,'unavailable');
});
test('GSI-filtered slang and cross-hero isolation',()=>{
  const pudge=g('pudge',['pudge_rot']);
  assert.equal(resolve(pudge,'вонючки',1001).id,'pudge_rot');
  assert.equal(resolve(pudge,'хук',1001),null);
  assert.equal(resolve(g('drow_ranger',['drow_ranger_glacier']),'глейсир',1001).id,'drow_ranger_glacier');
  assert.equal(resolve(pudge,'вонючки',6000),null);
  assert.equal(resolve({...pudge,alive:false},'вонючки',1001),null);
});
test('scream route applies to QoP with live Sonic Wave only',()=>{
  const q=g('queenofpain',['queenofpain_sonic_wave']);
  assert.equal(resolveScream(q,1000).id,'queenofpain_sonic_wave');
  assert.equal(resolveScream(g('queenofpain',[]),1000),null);
  assert.equal(resolveScream(g('pudge',['queenofpain_sonic_wave']),1000),null);
  assert.equal(resolveScream(q,6000),null);
});
test('candidate detector requires sustained signal and quiet before repeat',()=>{
  const detector=createScreamDetector();
  const rate=16000, loud=Float32Array.from({length:1600},(_,i)=>0.5*Math.sin(i*2*Math.PI*440/rate)), quiet=new Float32Array(1600);
  assert.equal(detector.push(loud,rate),false);
  assert.equal(detector.push(loud,rate),false);
  assert.equal(detector.push(loud,rate),true);
  assert.equal(detector.push(loud,rate),false);
  for(let i=0;i<3;i++)detector.push(quiet,rate);
  assert.equal(detector.push(loud,rate),false);
  assert.equal(detector.push(loud,rate),false);
  assert.equal(detector.push(loud,rate),true);
});
test('silence, DC and short transient cannot trigger scream preview',()=>{
  const detector=createScreamDetector(), rate=16000;
  for(let i=0;i<5;i++){
    assert.equal(detector.push(new Float32Array(1600),rate),false);
    assert.equal(detector.push(new Float32Array(1600).fill(0.9),rate),false);
  }
  const impulse=new Float32Array(1600);impulse[50]=1;
  assert.equal(detector.push(impulse,rate),false);
});
