'use strict';
const catalog = require('./hero-profiles.json');
const neutral = require('./neutral-profiles.json');
const INVOKER = 'npc_dota_hero_invoker';
const QOP = 'npc_dota_hero_queenofpain';
const RUBICK = 'npc_dota_hero_rubick';
const MORPH = 'npc_dota_hero_morphling';
const DOOM = 'npc_dota_hero_doom_bringer';
const norm = value => String(value || '').toLowerCase().replace(/ё/g,'е').trim().replace(/\s+/g,' ');
const globalAbilities = new Map(Object.entries(catalog).flatMap(([owner,p]) =>
  Object.entries(p.abilities).map(([id,a]) => [id,{...a,owner}])));
function visible(gsi,id) {
  const a = gsi?.abilities?.[id];
  return Object.hasOwn(gsi?.abilities || {},id) && !!a
    && a.hidden !== true && a.is_hidden !== true && a.passive !== true;
}
function formOf(gsi,p) {
  if(!p.formGroup)return null;
  const forms=Object.entries(p.formGroup.forms).filter(([,ids])=>ids.some(id=>visible(gsi,id)));
  // Never infer a stance by cooldown or key index. Conflicting visibility is unknown.
  return forms.length===1 ? forms[0][0] : 'unknown';
}
function liveAbilities(gsi,p) {
  const result = new Map();
  const form=formOf(gsi,p);
  const formIds=new Set(Object.values(p.formGroup?.forms || {}).flat());
  const allowed=new Set(p.formGroup?.forms?.[form] || []);
  for(const [id,a] of Object.entries(p.abilities)) {
    if(!visible(gsi,id))continue;
    if(formIds.has(id) && !allowed.has(id))continue;
    result.set(id,{...a,origin:'own'});
  }
  // Foreign abilities are accepted only from concrete live IDs, never from arbitrary
  // text or cross-hero aliases. All these paths are recognition-only.
  const copying=gsi.hero===RUBICK||(gsi.hero===MORPH&&visible(gsi,'morphling_morph_replicate'));
  if(copying||gsi.hero===DOOM){
    for(const id of Object.keys(gsi.abilities || {})){
      if(!visible(gsi,id)||result.has(id)||Object.hasOwn(p.abilities,id))continue;
      const a=gsi.hero===DOOM?(Object.hasOwn(neutral,id)?neutral[id]:null):globalAbilities.get(id);
      if(!a||a.mechanics?.includes('unit-selection'))continue;
      result.set(id,{...a,origin:gsi.hero===DOOM?'devoured':gsi.hero===RUBICK?'stolen':'copied'});
    }
  }
  return result;
}
function variantsOf(gsi,p){
  const variants = new Map();
  for(const [id,a] of liveAbilities(gsi,p)){
    for(const phrase of a.phrases){
      const key=norm(phrase);
      if(!key)continue;
      if(!variants.has(key))variants.set(key,new Map());
      variants.get(key).set(id,a);
    }
  }
  return variants;
}
function supported(words,phrase){
  return words===undefined||!!words&&phrase.split(' ').every(w=>words.has(w));
}
function snapshot(gsi, now = Date.now(), words) {
  const hero = gsi?.hero;
  if (!gsi) return { hero: INVOKER, mode: 'default', name: 'Invoker', grammar: [], scream: false };
  if (now - gsi.at >= 5000 || !hero || !Object.hasOwn(catalog, hero)) {
    return { hero: null, mode: 'unavailable', name: '', grammar: [], scream: false };
  }
  const p = catalog[hero];
  if (hero === INVOKER) return { hero, mode: 'invoker', name: p.name, grammar: [], scream: false };
  const phrases=[...variantsOf(gsi,p)].filter(([,ids])=>ids.size===1).map(([phrase])=>phrase);
  const grammar=phrases.filter(phrase=>supported(words,phrase)).sort();
  return { hero, mode: 'preview', name: p.name, grammar,
    form:formOf(gsi,p), mechanics:p.mechanics,
    excludedOov:phrases.length-grammar.length,
    scream: hero === QOP && ['queenofpain_scream_of_pain','queenofpain_sonic_wave'].some(id=>visible(gsi,id)) };
}
function resolve(gsi, phrase, now = Date.now(), words) {
  const profile = snapshot(gsi, now, words);
  if (profile.mode !== 'preview' || !gsi.alive || gsi.selected === false) return null;
  const key = norm(phrase);
  if (!profile.grammar.includes(key)) return null;
  const candidates = variantsOf(gsi,catalog[profile.hero]).get(key);
  if(candidates?.size!==1)return null;
  const [id,a]=candidates.entries().next().value;
  const intent=a.intents?.[key]||'cast';
  const desiredForm=intent.startsWith('form:')?intent.slice(5):null;
  return {id,name:a.name,mechanics:a.mechanics,origin:a.origin,phaseOf:a.phaseOf||null,
    intent,desiredForm,requiresState:intent!=='cast',previewOnly:true};
}
function resolveScream(gsi, kind, now = Date.now()) {
  const p = snapshot(gsi, now);
  if (!p.scream || !gsi.alive || gsi.selected === false) return null;
  const id=kind==='loud'?'queenofpain_sonic_wave':kind==='quiet'?'queenofpain_scream_of_pain':null;
  if(!id||!visible(gsi,id))return null;
  return {id,name:catalog[QOP].abilities[id].name};
}
module.exports = { snapshot, resolve, resolveScream, INVOKER };
