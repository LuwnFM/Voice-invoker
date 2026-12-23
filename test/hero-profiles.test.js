const test=require('node:test');
const assert=require('node:assert/strict');
const {snapshot,resolve,resolveScream,planHero,heroList,profileAbilities,previewAbility,profileIdentity,normalizeDisabledPhrases,normalizeCustomHeroPhrases,validateCustomHeroPhrases,normalizeScreamThresholds}=require('../src/game/hero-profiles');
const {createVoiceCast,ACTION}=require('../src/game/logic');
const {readBindings}=require('../src/game/dota-bindings');
const {bindingUpdate}=require('../src/game/binding-sync');
const {createScreamDetector}=require('../src/voice/scream-detector');
const g=(hero,ids,extra={})=>({hero:'npc_dota_hero_'+hero,at:1000,alive:true,abilities:Object.fromEntries(ids.map(id=>[id,{}])),selected:null,...extra});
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
test('scream casting is disabled by default and uses per-ability thresholds',()=>{
  const q=g('queenofpain',['queenofpain_sonic_wave','queenofpain_scream_of_pain']);
  const options={screamEnabled:true,screamThresholds:{queenofpain_sonic_wave:-12,queenofpain_scream_of_pain:-20}};
  assert.equal(resolveScream(q,-10,1000),null);
  assert.equal(resolveScream(q,-10,1000,{screamThresholds:options.screamThresholds}),null);
  assert.equal(resolveScream(q,-10,1000,options).id,'queenofpain_sonic_wave');
  assert.equal(resolveScream(q,-15,1000,options).id,'queenofpain_scream_of_pain');
  assert.equal(resolveScream(q,-25,1000,options),null);
  assert.equal(resolveScream(g('queenofpain',['queenofpain_scream_of_pain']),-10,1000,options).id,'queenofpain_scream_of_pain');
  assert.equal(resolveScream(g('queenofpain',['queenofpain_scream_of_pain']),-25,1000,options),null);
  assert.equal(resolveScream(g('pudge',['queenofpain_sonic_wave']),-10,1000,options),null);
  assert.equal(resolveScream(q,-10,6000,options),null);
});
test('scream casting works for any hero and invoker',()=>{
  const pudge=g('pudge',['pudge_meat_hook','pudge_rot']);
  const options={screamEnabled:true,screamThresholds:{pudge_meat_hook:-12,pudge_rot:-18}};
  assert.equal(resolveScream(pudge,-11,1000,options).id,'pudge_meat_hook');
  assert.equal(resolveScream(pudge,-17,1000,options).id,'pudge_rot');
  const invoker=g('invoker',['invoker_cold_snap','invoker_chaos_meteor']);
  const inv={screamEnabled:true,screamThresholds:{invoker_cold_snap:-15}};
  const spell=resolveScream(invoker,-10,1000,inv);
  assert.equal(spell.id,'invoker_cold_snap');
  assert.equal(spell.dispatch,true);
  assert.equal(snapshot(invoker,1000,undefined,inv).scream,true);
  assert.equal(snapshot(pudge,1000,undefined,options).scream,true);
  assert.equal(snapshot(pudge,1000,undefined,{screamEnabled:false,screamThresholds:options.screamThresholds}).scream,false);
});
test('scream casting resolves item slots and named items for any hero',()=>{
  const pudge=g('pudge',['pudge_meat_hook']);
  const options={screamEnabled:true,screamThresholds:{pudge_meat_hook:null,item_slot_item1:-14,item_slot_neutral:-18,item_rod_of_atos:-10}};
  const slot=resolveScream(pudge,-13,1000,options);
  assert.equal(slot.id,'item_slot_item1');
  assert.equal(slot.kind,'item');
  assert.equal(/** @type {any} */ (slot).itemSlot,1);
  assert.equal(slot.dispatch,true);
  assert.equal(resolveScream(pudge,-17,1000,options).id,'item_slot_neutral');
  assert.equal(resolveScream(pudge,-9,1000,options).id,'item_rod_of_atos');
  assert.equal(resolveScream(pudge,-25,1000,options),null);
  assert.equal(resolveScream(pudge,-13,1000,{screamEnabled:false,screamThresholds:options.screamThresholds}),null);
  assert.equal(snapshot(pudge,1000,undefined,options).scream,true);
  assert.equal(/** @type {any} */ (snapshot(pudge,1000,undefined,options).screamThresholds).item_slot_item1,-14);
  const mixed={screamEnabled:true,screamThresholds:{pudge_meat_hook:-12,item_slot_item1:-14}};
  assert.equal(resolveScream(pudge,-11,1000,mixed).id,'pudge_meat_hook');
  assert.equal(resolveScream(pudge,-13,1000,mixed).id,'item_slot_item1');
});
test('normalizeScreamThresholds keeps known abilities, items and valid dB',()=>{
  assert.deepEqual(normalizeScreamThresholds({pudge_meat_hook:'-12.34',pudge_rot:-70,bad:-10}),{pudge_meat_hook:-12.3});
  assert.deepEqual(normalizeScreamThresholds({item_slot_item1:'-14.2',item_rod_of_atos:-10,item_slot_bad:-10,item_empty:-10}),{item_slot_item1:-14.2,item_rod_of_atos:-10});
  assert.deepEqual(normalizeScreamThresholds(null),{});
  assert.deepEqual(normalizeScreamThresholds({pudge_meat_hook:null,pudge_rot:-18}),{pudge_meat_hook:null,pudge_rot:-18});
});
test('scream thresholds use profile defaults and can be disabled',()=>{
  const pudge=g('pudge',['pudge_meat_hook','pudge_rot']);
  const options={screamEnabled:true};
  assert.equal(snapshot(pudge,1000,undefined,options).scream,true);
  assert.equal(resolveScream(pudge,-17,1000,options).id,'pudge_meat_hook');
  assert.equal(resolveScream(pudge,-25,1000,options),null);
  const disabled={screamEnabled:true,screamThresholds:{pudge_meat_hook:null,pudge_rot:null}};
  assert.equal(resolveScream(pudge,-10,1000,disabled),null);
});
test('scream start and hold settings are clamped and validated',()=>{
  const hp=require('../src/game/hero-profiles');
  assert.equal(hp.normalizeScreamStartDb(-30,{a:-17,b:-9}),-30);
  assert.equal(hp.normalizeScreamStartDb(-10,{a:-17,b:-9}),-17);
  assert.equal(hp.normalizeScreamStartDb(-80,{a:-17}),-60);
  assert.equal(hp.normalizeScreamStartDb(undefined,{}),-26);
  assert.equal(hp.normalizeScreamHoldMs(100),100);
  assert.equal(hp.normalizeScreamHoldMs(50),100);
  assert.equal(hp.normalizeScreamHoldMs(1500),1500);
  assert.equal(hp.normalizeScreamHoldMs(undefined),500);
});
test('scream detector emits measured dB of a sustained voiced signal and rearms after silence',()=>{
  const detector=createScreamDetector(), rate=16000;
  const tone=amplitude=>Float32Array.from({length:1600},(_,i)=>amplitude*Math.sin(i*2*Math.PI*440/rate));
  const loud=tone(0.7), quiet=tone(0.13), zero=new Float32Array(1600);
  for(let i=0;i<4;i++)assert.equal(detector.push(loud,rate),null);
  const level=detector.push(loud,rate);
  assert.equal(typeof level,'number');
  assert.ok(level>-12&&level<0,'loud level '+level);
  assert.equal(detector.push(quiet,rate),null);
  for(let i=0;i<3;i++)detector.push(zero,rate);
  for(let i=0;i<4;i++)assert.equal(detector.push(quiet,rate),null);
  const quietLevel=detector.push(quiet,rate);
  assert.equal(typeof quietLevel,'number');
  assert.ok(quietLevel<-15&&quietLevel>-30,'quiet level '+quietLevel);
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
  assert.equal(a.previewOnly,false);
  assert.equal(a.dispatch,true);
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
  assert.equal(ids.size,655);
});
test('explicit toggle and desired form are intents, never blind key presses',()=>{
  const p=resolve(g('pudge',['pudge_rot']),'выключи вонючки',1000);
  assert.equal(p.intent,'disable');assert.equal(p.requiresState,true);
  const k=resolve(g('kez',['kez_switch_weapons','kez_falcon_rush']),'включи катану',1000);
  assert.equal(k.desiredForm,'katana');assert.equal(k.previewOnly,false);assert.equal(k.dispatch,true);
});
test('unknown or prototype-like acquired IDs cannot enter grammar',()=>{
  const d=g('doom_bringer',['__proto__','constructor','not_a_spell']);
  assert.deepEqual(snapshot(d,1000).grammar,[]);
});

test('removed Pudge Eject cannot resolve, Snapfire Spit Out can',()=>{
  assert.equal(resolve(g('pudge',['pudge_eject']),'выплюнь союзника',1000),null);
  assert.equal(resolve(g('snapfire',['snapfire_spit_creep']),'выплюнь союзника',1000).id,'snapfire_spit_creep');
});
test('manual profile selection previews without GSI and refuses a different GSI hero',()=>{
  const options={mode:'manual',manualHero:'npc_dota_hero_pudge'};
  const preview=snapshot(null,1000,undefined,options);
  assert.equal(preview.mode,'preview');assert.equal(preview.hero,'npc_dota_hero_pudge');assert.equal(preview.dispatch,false);
  assert.ok(preview.grammar.includes('хук'));
  const spell=resolve(null,'хук',1000,undefined,options);
  assert.equal(spell.id,'pudge_meat_hook');assert.equal(spell.previewOnly,true);
  const mismatch=snapshot(g('axe',['axe_berserkers_call']),1000,undefined,options);
  assert.equal(mismatch.mode,'mismatch');assert.equal(mismatch.dispatch,false);assert.equal(mismatch.gsiHero,'npc_dota_hero_axe');
  const active=snapshot(g('pudge',['pudge_rot']),1000,undefined,options);
  assert.equal(active.mode,'active');assert.equal(active.dispatch,true);
});
test('GSI ability order maps to the six Dota ability keys',()=>{
  const pudge=g('pudge',['pudge_meat_hook','pudge_rot','pudge_flesh_heap','pudge_dismember']);
  assert.equal(resolve(pudge,'хук',1000).keyName,'quas');
  assert.equal(resolve(pudge,'вонючки',1000).keyName,'wex');
  assert.equal(resolve(pudge,'мясной щит',1000).keyName,'exort');
  assert.equal(resolve(pudge,'дисмембер',1000).keyName,'invoke');
});
test('planHero checks cooldown, charges, level, state, form and unit selection',()=>{
  const config={keys:{quas:'Q',wex:'W',exort:'E',invoke:'R',slot1:'D',slot2:'F'},castMode:'click',autoSyncBindings:false,abilityCastModes:{}};
  const pudge=g('pudge',['pudge_meat_hook','pudge_rot']);
  const hook=resolve(pudge,'хук',1000);
  assert.deepEqual(planHero(pudge,hook,config,1000),{action:'hero',keyName:'quas',target:true,altCast:false,mode:'click',toggle:false,intent:'cast',desiredForm:null});
  pudge.abilities.pudge_meat_hook.cooldown=3;
  assert.match(planHero(pudge,hook,config,1000).refuse,/перезарядке/);
  pudge.abilities.pudge_meat_hook.cooldown=0;
  pudge.abilities.pudge_meat_hook.charges=0;
  assert.equal(planHero(pudge,hook,config,1000).action,'hero','non-charge ability ignores charges');
  pudge.abilities.pudge_meat_hook.max_charges=3;
  assert.match(planHero(pudge,hook,config,1000).refuse,/нет зарядов/);
  pudge.abilities.pudge_meat_hook.max_charges=0;
  pudge.abilities.pudge_meat_hook.charges=1;
  pudge.abilities.pudge_meat_hook.level=0;
  assert.match(planHero(pudge,hook,config,1000).refuse,/не изучена/);
  pudge.abilities.pudge_meat_hook.level=1;
  const rot=resolve(pudge,'выключи вонючки',1000);
  assert.match(planHero(pudge,rot,config,1000).refuse,/не сообщает состояние/);
  pudge.abilities.pudge_rot.ability_active=true;
  assert.equal(planHero(pudge,rot,config,1000).action,'hero');
  pudge.abilities.pudge_rot.ability_active=false;
  assert.match(planHero(pudge,rot,config,1000).refuse,/уже выключено/);
  const kez=g('kez',['kez_switch_weapons','kez_falcon_rush']);
  const form=resolve(kez,'включи катану',1000);
  assert.equal(planHero(kez,form,config,1000).action,'hero');
  const katana=g('kez',['kez_switch_weapons','kez_echo_slash']);
  assert.match(planHero(katana,resolve(katana,'включи катану',1000),config,1000).refuse,/уже выбрана/);
  const brew=g('brewmaster',['brewmaster_earth_hurl_boulder'],{selected:null});
  const boulder=resolve(brew,'камень земляного',1000);
  assert.match(planHero(brew,boulder,config,1000).refuse,/выбери нужного юнита/);
  brew.selected=true;
  assert.equal(planHero(brew,boulder,config,1000).action,'hero');
});
test('alt-cast variants are explicit and never inferred from the base phrase',()=>{
  const bane=g('bane',['bane_nightmare']);
  assert.equal(resolve(bane,'сон',1000).altCast,false);
  assert.equal(resolve(bane,'альт сон',1000).altCast,true);
  assert.equal(resolve(bane,'сон на себя',1000).altCast,true);
  assert.equal(resolve(bane,'сон себе',1000).altCast,true);
});
test('Kez ultimate maps to R and switch maps to D even when GSI order differs',()=>{
  const kez=g('kez',['kez_echo_slash','kez_grappling_claw','kez_kazurai_katana','kez_switch_weapons','kez_raptor_dance']);
  kez.abilities.kez_echo_slash.slot=0;kez.abilities.kez_grappling_claw.slot=1;kez.abilities.kez_kazurai_katana.slot=2;kez.abilities.kez_switch_weapons.slot=3;kez.abilities.kez_raptor_dance.slot=4;
  kez.abilities.kez_raptor_dance.ultimate=true;kez.abilities.kez_switch_weapons.ultimate=false;
  assert.equal(resolve(kez,'танец раптора',1000).keyName,'invoke');
  assert.equal(resolve(kez,'смени оружие',1000).keyName,'slot1');
  const legacy=g('kez',['kez_echo_slash','kez_grappling_claw','kez_kazurai_katana','kez_switch_weapons','kez_raptor_dance']);
  legacy.abilities.kez_echo_slash.slot=0;legacy.abilities.kez_grappling_claw.slot=1;legacy.abilities.kez_kazurai_katana.slot=2;legacy.abilities.kez_switch_weapons.slot=3;legacy.abilities.kez_raptor_dance.slot=4;
  assert.equal(resolve(legacy,'танец раптора',1000).keyName,'invoke');
  assert.equal(resolve(legacy,'смени оружие',1000).keyName,'slot1');
});
test('profile abilities and preview follow the current hero and form',()=>{
  const katana=profileAbilities('npc_dota_hero_kez','katana').map(a=>a.id);
  assert.ok(katana.includes('kez_raptor_dance'));assert.ok(katana.includes('kez_switch_weapons'));assert.ok(!katana.includes('kez_falcon_rush'));
  const sai=profileAbilities('npc_dota_hero_kez','sai').map(a=>a.id);
  assert.ok(sai.includes('kez_falcon_rush'));assert.ok(!sai.includes('kez_raptor_dance'));
  const kez=g('kez',['kez_switch_weapons','kez_echo_slash','kez_raptor_dance']);
  assert.equal(previewAbility('npc_dota_hero_kez','katana',kez).id,'kez_echo_slash');
  const pudge=g('pudge',['pudge_meat_hook','pudge_rot']);
  assert.equal(previewAbility('npc_dota_hero_pudge',null,pudge).id,'pudge_meat_hook');
});
test('profile identity ignores form and clone selection changes',()=>{
  const katana=g('kez',['kez_switch_weapons','kez_echo_slash','kez_raptor_dance']);
  const sai=g('kez',['kez_switch_weapons','kez_falcon_rush','kez_shodo_sai']);
  assert.equal(profileIdentity(snapshot(katana,1000)),profileIdentity(snapshot(sai,1000)));
  const arc=g('arc_warden',['arc_warden_flux','arc_warden_tempest_double'],{selected:true});
  const clone=g('arc_warden',['arc_warden_flux','arc_warden_tempest_double'],{selected:false});
  assert.equal(profileIdentity(snapshot(arc,1000)),profileIdentity(snapshot(clone,1000)));
  const meepo=g('meepo',['meepo_earthbind','meepo_poof'],{selected:true});
  const other=g('meepo',['meepo_earthbind','meepo_poof'],{selected:false});
  assert.equal(profileIdentity(snapshot(meepo,1000)),profileIdentity(snapshot(other,1000)));
  assert.notEqual(profileIdentity(snapshot(katana,1000)),profileIdentity(snapshot(g('pudge',['pudge_rot']),1000)));
});
test('disabled hero phrases are excluded from grammar and resolution',()=>{
  const pudge=g('pudge',['pudge_meat_hook','pudge_rot']);
  const options={disabledHeroPhrases:{pudge_meat_hook:['хук']}};
  const snap=snapshot(pudge,1000,undefined,options);
  assert.ok(!snap.grammar.includes('хук'));
  assert.equal(resolve(pudge,'хук',1000,undefined,options),null);
  assert.equal(resolve(pudge,'вонючки',1000,undefined,options).id,'pudge_rot');
  const catalog=require('../hero-profiles.json');
  const all={disabledHeroPhrases:{pudge_meat_hook:catalog.npc_dota_hero_pudge.abilities.pudge_meat_hook.phrases,pudge_rot:catalog.npc_dota_hero_pudge.abilities.pudge_rot.phrases}};
  assert.deepEqual(snapshot(pudge,1000,undefined,all).grammar,[]);
  assert.equal(resolve(pudge,'вонючки',1000,undefined,all),null);
});
test('normalizeDisabledPhrases keeps only known ability phrases',()=>{
  assert.deepEqual(normalizeDisabledPhrases({pudge_meat_hook:['ХУК','неизвестно'],bad:['x']}),{pudge_meat_hook:['хук']});
  assert.deepEqual(normalizeDisabledPhrases(null),{});
});
test('custom hero phrases are added, disabled and validated against the dictionary',()=>{
  const pudge=g('pudge',['pudge_meat_hook','pudge_rot']);
  const options={customHeroPhrases:{pudge_meat_hook:['зацеп']}};
  assert.ok(snapshot(pudge,1000,undefined,options).grammar.includes('зацеп'));
  assert.equal(resolve(pudge,'зацеп',1000,undefined,options).id,'pudge_meat_hook');
  const off={...options,disabledHeroPhrases:{pudge_meat_hook:['зацеп']}};
  assert.ok(!snapshot(pudge,1000,undefined,off).grammar.includes('зацеп'));
  assert.equal(resolve(pudge,'зацеп',1000,undefined,off),null);
  assert.deepEqual(normalizeCustomHeroPhrases({pudge_meat_hook:[' ЗАЦЕП ','хук','зацеп'],bad:['x']}),{pudge_meat_hook:['зацеп']});
  const words=new Set(['зацеп','хук','вонючки']);
  assert.deepEqual(validateCustomHeroPhrases({pudge_meat_hook:['зацеп']},words).phrases,{pudge_meat_hook:['зацеп']});
  assert.throws(()=>validateCustomHeroPhrases({pudge_meat_hook:['неизвестно']},words),/нет в словаре/);
  assert.throws(()=>validateCustomHeroPhrases({pudge_meat_hook:['вонючки']},words),/уже назначена/);
  assert.deepEqual(validateCustomHeroPhrases({pudge_meat_hook:['вонючки']},words,{disabledHeroPhrases:{pudge_rot:['вонючки']}}).phrases,{pudge_meat_hook:['вонючки']});
});
test('Kez switch phrases do not shadow Shodo Sai or Kazurai Katana',()=>{
  const sai=g('kez',['kez_switch_weapons','kez_shodo_sai']);
  assert.equal(resolve(sai,'шодо сай',1000).id,'kez_shodo_sai');
  assert.equal(resolve(sai,'включи сай',1000).id,'kez_switch_weapons');
  assert.equal(resolve(sai,'сай',1000),null);
  const katana=g('kez',['kez_switch_weapons','kez_kazurai_katana']);
  assert.equal(resolve(katana,'казурай катана',1000).id,'kez_kazurai_katana');
  assert.equal(resolve(katana,'включи катану',1000).id,'kez_switch_weapons');
  assert.equal(resolve(katana,'катана',1000),null);
});
test('Meepo MegaMeepo Fling has its own phrase',()=>{
  const mega=g('meepo',['meepo_megameepo','meepo_megameepo_fling']);
  assert.equal(resolve(mega,'мега флинг',1000).id,'meepo_megameepo_fling');
  assert.equal(resolve(mega,'флинг',1000),null);
});
test('hero list exposes all 128 profiles for manual selection',()=>{
  const list=heroList();
  assert.equal(list.length,128);
  assert.ok(list.some(h=>h.id==='npc_dota_hero_pudge'&&h.name==='пудж'));
});
test('imported Dota bindings expose per-ability Quickcast modes for universal heroes',()=>{
  const bindings=readBindings('"KeyBindings" { "Keys" { "AbilityPrimary1" { "Key" "Q" "Mode" "0" } "AbilityPrimary2" { "Key" "W" "Mode" "1" } "AbilityPrimary3" { "Key" "E" "Mode" "2" } "AbilityUltimate" { "Key" "R" "Mode" "0" } "AbilitySecondary1" { "Key" "D" "Mode" "1" } "AbilitySecondary2" { "Key" "F" "Mode" "0" } } }');
  assert.deepEqual(bindings.abilityCastModes,{quas:'click',wex:'quickcast',exort:'quickcast',invoke:'click',slot1:'quickcast',slot2:'click'});
  const config={keys:{quas:'Q',wex:'W',exort:'E',invoke:'R',slot1:'D',slot2:'F'},slotCastModes:{},autoSyncBindings:true,syncQuickcast:true};
  const patch=bindingUpdate(bindings,config,true);
  assert.deepEqual(patch.abilityCastModes,bindings.abilityCastModes);
});
test('hero cast sequence uses the imported key, click mode and Alt for alt-cast',()=>{
  const config={keys:{quas:'Q',wex:'W',exort:'E',invoke:'R',slot1:'D',slot2:'F'},castMode:'click',autoSyncBindings:false,abilityCastModes:{quas:'click'},timingProfile:'normal'};
  const voice=createVoiceCast(config,{isGameActive:()=>true,emit:()=>{},quit:()=>{}});
  const click=voice.buildSequence({keyName:'quas',target:true,altCast:false},ACTION.HERO,'normal');
  assert.deepEqual(click.map(step=>step.type),['key','click']);
  const quick=createVoiceCast({...config,abilityCastModes:{quas:'quickcast'}},{isGameActive:()=>true,emit:()=>{},quit:()=>{}});
  assert.deepEqual(quick.buildSequence({keyName:'quas',target:true,altCast:false},ACTION.HERO,'normal').map(step=>step.type),['key']);
  const alt=voice.buildSequence({keyName:'quas',target:false,altCast:true},ACTION.HERO,'normal');
  assert.deepEqual(alt.map(step=>step.type),['down','key','up']);
});

test('a brief peak cannot promote a cast or latch below the first threshold',()=>{
  const detector=createScreamDetector({thresholds:[-17,-9],holdMs:500});
  const tone=amplitude=>Float32Array.from({length:1600},(_,i)=>amplitude*Math.sin(i*2*Math.PI*440/16000));
  const push=a=>detector.push(tone(a),16000);
  for(let i=0;i<6;i++)assert.equal(push(0.13),null);
  for(const a of [0.3,0.8,0.3,0.3])assert.equal(push(a),null);
  assert.equal(detector.heldMs,400);
  assert.equal(push(0.3),-17);
  assert.equal(detector.heldMs,500);
  for(let i=0;i<6;i++)assert.equal(push(0.8),null);
  for(let i=0;i<3;i++)push(0);
  assert.equal(detector.heldMs,0);
  for(let i=0;i<4;i++)assert.equal(push(0.8),null);
  assert.equal(push(0.8),-9);
});

test('volume scale ends at the highest unique action and handles extreme or empty profiles',()=>{
  const {createScreamScale}=require('../src/voice/scream-detector');
  const scale=createScreamScale([-9,-17,-24,-17]);
  assert.deepEqual(scale.levels,[-24,-17,-9]);
  assert.equal(scale.position(-9),'100%');
  assert.equal(scale.position(-4),'100%');
  assert.equal(scale.position(-75),'0%');
  assert.equal(createScreamScale([-60]).position(-60),'100%');
  assert.equal(createScreamScale([]).position(0),'100%');
});

test('individual holds use ultimate flags and independent Invoker overrides',()=>{
  const hp=require('../src/game/hero-profiles');
  assert.equal(hp.defaultHoldMs('queenofpain_sonic_wave',null),500);
  assert.equal(hp.defaultHoldMs('queenofpain_scream_of_pain',null),300);
  assert.equal(hp.defaultHoldMs('new_spell',{abilities:{new_spell:{ultimate:true}}}),500);
  const inv=g('invoker',['invoker_sun_strike'],{scepter:true});
  const options={screamEnabled:true,screamThresholds:{invoker_sun_strike:-20,invoker_cataclysm:-9}};
  const profile=snapshot(inv,1000,undefined,options);
  const timers=hp.screamTimers(inv,profile,options);
  assert.equal(timers.find(t=>t.id==='invoker_sun_strike').ms,300);
  assert.equal(timers.find(t=>t.id==='invoker_cataclysm').ms,500);
  const abilityHoldMs=hp.normalizeAbilityHolds({invoker_cataclysm:120000,invoker_sun_strike:20,bad:500});
  assert.deepEqual(abilityHoldMs,{invoker_cataclysm:120000,invoker_sun_strike:100});
  assert.equal(hp.screamTimers(inv,profile,{...options,abilityHoldMs})[0].ms,120000);
  const cat=resolveScream(inv,-8,1000,options);
  assert.equal(cat.id,'invoker_cataclysm');
  assert.equal(/** @type {any} */ (cat).selfCast,true);
  assert.equal(/** @type {any} */ (cat).needsScepter,true);
  assert.equal(resolveScream(inv,-19,1000,options).id,'invoker_sun_strike');
  assert.equal(normalizeScreamThresholds({invoker_cataclysm:-10}).invoker_cataclysm,-10);
});

test('a fast lower zone does not steal a sustained ultimate',()=>{
  const detector=createScreamDetector({thresholds:[-17,-9],holdByDb:{'-17':300,'-9':500}});
  const push=a=>detector.push(Float32Array.from({length:1600},(_,i)=>a*Math.sin(i*2*Math.PI*440/16000)),16000);
  for(let i=0;i<4;i++)assert.equal(push(0.8),null);
  assert.equal(detector.heldMs,400);
  assert.equal(detector.targetMs,500);
  assert.equal(push(0.8),-9);
  detector.reset();
  assert.equal(push(0.3),null);
  assert.equal(push(0.3),null);
  assert.equal(detector.targetMs,300);
  assert.equal(push(0.3),-17);
});

test('all profiles have readable distinct labels and usable Russian commands',()=>{
  for(const hero of heroList()){
    assert.ok(hero.displayName&&!hero.displayName.includes('_'),hero.id);
    const abilities=profileAbilities(hero.id,null);
    assert.equal(new Set(abilities.map(a=>a.name)).size,abilities.length,hero.id);
    for(const a of abilities)assert.ok(a.phrases.some(f=>/[а-яё]/i.test(f)),a.id);
  }
  const {defaultHoldMs}=require('../src/game/hero-profiles');
  assert.equal(defaultHoldMs('spectre_haunt',null),500);
  assert.equal(defaultHoldMs('bex_howling_mass',null),500);
  assert.equal(defaultHoldMs('bex_cosmic_horrors',null),300);
});

test('conditional upgraded passives require an explicit active GSI ability',()=>{
  const id='storm_spirit_overload';
  const gs=g('storm_spirit',[id]);
  for(const passive of [undefined,true,false]){
    gs.abilities[id]={passive,slot:2};
    const spell=resolve(gs,'перегрузка',1000);
    assert.equal(!!spell,passive===false);
    if(spell){
      gs.abilities[id].passive=true;
      assert.ok(planHero(gs,spell,{keys:{exort:'E'}},1000).refuse);
    }
  }
});

test('manual selection, inventory and scream timers across every hero',()=>{
  const {ITEM_SLOTS}=require('../src/game/items');
  const {screamTimers,normalizeAbilityHolds}=require('../src/game/hero-profiles');
  const ids=[...ITEM_SLOTS.map(s=>s.id),'item_blink'];
  for(const {id} of heroList()){
    const live={...g('pudge',[]),hero:id};
    const options={mode:'manual',manualHero:id,screamEnabled:true,screamHoldMs:700,
      itemCommands:new Map(ids.map((item,i)=>['слот '+i,item])),
      screamThresholds:Object.fromEntries(ids.map((item,i)=>[item,-12+i])),
      abilityHoldMs:normalizeAbilityHolds(Object.fromEntries(ids.slice(1).map((item,i)=>[item,200+i*100])))};
    const preview=snapshot(null,1000,undefined,options);
    assert.ok(preview.manual&&!preview.dispatch&&preview.hero===id,id);
    assert.equal(snapshot(live,6000,undefined,options).dispatch,false,id);
    const wrong={...live,hero:id.endsWith('_axe')?'npc_dota_hero_pudge':'npc_dota_hero_axe'};
    assert.equal(snapshot(wrong,1000,undefined,options).dispatch,false,id);
    assert.equal(resolveScream(wrong,-4,1000,options),null,id);
    const profile=snapshot(live,1000,undefined,options);
    assert.ok(profile.manual&&profile.dispatch&&profile.hero===id,id);
    const timers=screamTimers(live,profile,options);
    for(const [i,item] of ids.entries()){
      assert.equal(resolve(null,'слот '+i,1000,undefined,options)?.dispatch,false,id);
      if(profile.mode==='active')assert.equal(resolve(live,'слот '+i,1000,undefined,options)?.id,item,id);
      assert.equal(resolveScream(live,-12+i,1000,options)?.id,item,id);
      assert.equal(timers.find(t=>t.id===item)?.ms,i===0?700:100+i*100,id);
    }
  }
});
test('unrelated heroes may share custom names, item conflicts are visible',()=>{
  const names={pudge_meat_hook:['сюда'],antimage_blink:['сюда']};
  assert.deepEqual(validateCustomHeroPhrases(names,new Set(['сюда'])).phrases,names);
  const options={itemCommands:new Map([['хук','item_blink']])};
  const live=g('pudge',['pudge_meat_hook']);
  const profile=snapshot(live,1000,undefined,options);
  assert.ok('conflicts' in profile);
  assert.match(profile.conflicts.join(' '),/хук.*item_blink/);
  assert.equal(resolve(live,'хук',1000,undefined,options).id,'pudge_meat_hook');
});

test('manual Invoker uses the active model vocabulary and never sends preview input',()=>{
  const options={mode:'manual',manualHero:'npc_dota_hero_invoker',
    spellCommands:{'дрожь':'invoker_cold_snap','катаклизм':'invoker_cataclysm','телепорт':'item_slot_teleport'}};
  const p=snapshot(null,1000,undefined,options);
  assert.deepEqual(p.grammar,Object.keys(options.spellCommands));
  for(const [phrase,id] of Object.entries(options.spellCommands)){
    const command=resolve(null,phrase,1000,undefined,options);
    assert.equal(command.id,id);
    assert.equal(command.dispatch,false);
  }
  assert.equal(resolve(null,'отключено',1000,undefined,options),null);
});
