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
test('Kez disciplines use live IDs, never guess when both forms appear',()=>{
  const katana=g('kez',['kez_switch_weapons','kez_echo_slash','kez_raptor_dance']);
  assert.equal(snapshot(katana,1000).form,'katana');
  assert.equal(resolve(katana,'эхо слэш',1000).id,'kez_echo_slash');
  assert.equal(resolve(katana,'фалкон раш',1000),null);
  const sai=g('kez',['kez_switch_weapons','kez_falcon_rush','kez_shodo_sai','kez_shodo_sai_parry_cancel']);
  assert.equal(snapshot(sai,1000).form,'sai');
  assert.equal(resolve(sai,'фалкон раш',1000).id,'kez_falcon_rush');
  assert.equal(resolve(sai,'отмени парирование',1000).phaseOf,'kez_shodo_sai');
  const mixed=g('kez',['kez_echo_slash','kez_falcon_rush','kez_switch_weapons']);
  assert.equal(snapshot(mixed,1000).form,'unknown');
  assert.equal(resolve(mixed,'фалкон раш',1000),null);
  mixed.abilities.kez_echo_slash.hidden=true;
  assert.equal(snapshot(mixed,1000).form,'sai');
});
test('Largo three songs and standard form are separate',()=>{
  const normal=g('largo',['largo_catchy_lick','largo_amphibian_rhapsody']);
  assert.equal(snapshot(normal,1000).form,'normal');
  assert.equal(resolve(normal,'песня лечения',1000),null);
  const songs=g('largo',['largo_song_fight_song','largo_song_double_time','largo_song_good_vibrations','largo_amphibian_rhapsody']);
  assert.equal(snapshot(songs,1000).form,'songs');
  for(const [phrase,id] of [['песня урона','largo_song_fight_song'],['песня скорости','largo_song_double_time'],['песня лечения','largo_song_good_vibrations']])
    assert.equal(resolve(songs,phrase,1000).id,id);
});
test('Rubick, Morphling and Doom accept only concrete known acquired live IDs',()=>{
  const r=g('rubick',['rubick_spell_steal','pudge_meat_hook']);
  assert.equal(resolve(r,'хук',1000).origin,'stolen');
  assert.equal(resolve(g('axe',['pudge_meat_hook']),'хук',1000),null);
  assert.equal(resolve(g('morphling',['pudge_meat_hook']),'хук',1000),null);
  const m=g('morphling',['morphling_morph_replicate','pudge_meat_hook']);
  assert.equal(resolve(m,'хук',1000).origin,'copied');
  const d=g('doom_bringer',['centaur_khan_war_stomp','pudge_meat_hook']);
  assert.equal(resolve(d,'стан кентавра',1000).origin,'devoured');
  assert.equal(resolve(d,'хук',1000),null);
});
test('recast, channel, toggle, units and souvenirs retain mechanics metadata',()=>{
  const a=resolve(g('alchemist',['alchemist_unstable_concoction_throw']),'кинь банку',1000);
  assert.equal(a.phaseOf,'alchemist_unstable_concoction');
  assert.equal(a.previewOnly,true);
  assert.ok(resolve(g('pudge',['pudge_rot']),'вонючки',1000).mechanics.includes('toggle'));
  assert.ok(resolve(g('brewmaster',['brewmaster_earth_hurl_boulder']),'камень земляного',1000).mechanics.includes('unit-selection'));
  assert.ok(resolve(g('ringmaster',['ringmaster_summon_unicycle']),'велосипед',1000).mechanics.includes('souvenir'));
});
test('GSI hidden/passive and OOV phrases excluded; no cross-hero foreign resolution',()=>{
  const p=g('pudge',['pudge_rot','pudge_meat_hook']);
  p.abilities.pudge_meat_hook.passive=true;
  assert.equal(resolve(p,'хук',1000),null);
  assert.equal(resolve(p,'вонючки',1000,new Set()),null);
  assert.equal(resolve(p,'вонючки',1000,new Set(['вонючки'])).id,'pudge_rot');
  assert.equal(snapshot(p,1000,null).grammar.length,0);
});
test('every profile has explicit review metadata, no duplicate IDs, linked IDs exist',()=>{
  /** @type {Record<string, {review:string, mechanics:string[], formGroup?:{forms:Record<string,string[]>}, abilities:Record<string,{phrases:string[], behavior:string[], mechanics:string[], phaseOf?:string}>}>} */
  const c=require('../hero-profiles.json');
  assert.equal(Object.keys(c).length,128);
  const ids=new Set();
  for(const p of Object.values(c)){
    assert.equal(p.review,'upstream-roster');
    for(const [id,a] of Object.entries(p.abilities)){
      assert.ok(!ids.has(id),id);ids.add(id);
      assert.ok(a.phrases.length,id);
      assert.ok(Array.isArray(a.behavior));
      assert.ok(Array.isArray(a.mechanics));
      if(a.phaseOf)assert.ok(p.abilities[a.phaseOf],a.phaseOf);
    }
    for(const group of Object.values(p.formGroup?.forms || {}))for(const id of group)assert.ok(p.abilities[id],id);
  }
  assert.equal(ids.size,645);
});
test('explicit toggle and desired form are intents, never blind key presses',()=>{
  const p=resolve(g('pudge',['pudge_rot']),'выключи вонючки',1000);
  assert.equal(p.intent,'disable');assert.equal(p.requiresState,true);
  const k=resolve(g('kez',['kez_switch_weapons','kez_falcon_rush']),'катана',1000);
  assert.equal(k.desiredForm,'katana');assert.equal(k.previewOnly,true);
});
test('unknown or prototype-like acquired IDs cannot enter grammar',()=>{
  const d=g('doom_bringer',['__proto__','constructor','not_a_spell']);
  assert.deepEqual(snapshot(d,1000).grammar,[]);
});

test('removed Pudge Eject cannot resolve, Snapfire Spit Out can',()=>{
  assert.equal(resolve(g('pudge',['pudge_eject']),'выплюнь союзника',1000),null);
  assert.equal(resolve(g('snapfire',['snapfire_spit_creep']),'выплюнь союзника',1000).id,'snapfire_spit_creep');
});
