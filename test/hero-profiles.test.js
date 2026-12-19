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
test('two scream routes apply to QoP with live respective abilities only',()=>{
  const q=g('queenofpain',['queenofpain_sonic_wave','queenofpain_scream_of_pain']);
  assert.equal(resolveScream(q,'loud',1000).id,'queenofpain_sonic_wave');
  assert.equal(resolveScream(q,'quiet',1000).id,'queenofpain_scream_of_pain');
  assert.equal(resolveScream(g('queenofpain',['queenofpain_scream_of_pain']),'loud',1000),null);
  assert.equal(resolveScream(g('pudge',['queenofpain_sonic_wave']),'loud',1000),null);
  assert.equal(resolveScream(q,'loud',6000),null);
});
test('two levels require sustained signal and silence to rearm',()=>{
  const detector=createScreamDetector(), rate=16000;
  const tone=amplitude=>Float32Array.from({length:1600},(_,i)=>amplitude*Math.sin(i*2*Math.PI*440/rate));
  const loud=tone(0.7), quiet=tone(0.13), zero=new Float32Array(1600);
  for(let i=0;i<4;i++)assert.equal(detector.push(loud,rate),null);
  assert.equal(detector.push(loud,rate),'loud');
  assert.equal(detector.push(quiet,rate),null);
  for(let i=0;i<3;i++)detector.push(zero,rate);
  for(let i=0;i<2;i++)assert.equal(detector.push(quiet,rate),null);
  assert.equal(detector.push(quiet,rate),'quiet');
  assert.equal(detector.push(loud,rate),null);
});
test('silence, DC and short transient cannot trigger scream preview',()=>{
  const detector=createScreamDetector(), rate=16000;
  for(let i=0;i<5;i++){
    assert.equal(detector.push(new Float32Array(1600),rate),null);
    assert.equal(detector.push(new Float32Array(1600).fill(0.9),rate),null);
  }
  const impulse=new Float32Array(1600);impulse[50]=1;
  assert.equal(detector.push(impulse,rate),null);
});
