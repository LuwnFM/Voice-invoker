'use strict';
const catalog = require('./hero-profiles.json');
const INVOKER = 'npc_dota_hero_invoker';
const QOP = 'npc_dota_hero_queenofpain';
const norm = value => String(value || '').toLowerCase().replace(/ё/g,'е').trim().replace(/\s+/g,' ');
function snapshot(gsi, now = Date.now()) {
  const hero = gsi?.hero;
  if (!gsi) return { hero: INVOKER, mode: 'default', name: 'Invoker', grammar: [], scream: false };
  if (now - gsi.at >= 5000 || !hero || !Object.hasOwn(catalog, hero)) {
    return { hero: null, mode: 'unavailable', name: '', grammar: [], scream: false };
  }
  const p = catalog[hero];
  if (hero === INVOKER) return { hero, mode: 'invoker', name: p.name, grammar: [], scream: false };
  // Only abilities actually present in this GSI packet may appear in the grammar.
  const variants = new Map();
  for (const [id, ability] of Object.entries(p.abilities)) {
    if (!Object.hasOwn(gsi.abilities || {}, id)) continue;
    for (const phrase of ability.phrases) {
      const key = norm(phrase);
      if (!variants.has(key)) variants.set(key, new Set());
      variants.get(key).add(id);
    }
  }
  const grammar = [...variants].filter(([, ids]) => ids.size === 1).map(([phrase]) => phrase).sort();
  return { hero, mode: 'preview', name: p.name, grammar,
    scream: hero === QOP && ['queenofpain_scream_of_pain','queenofpain_sonic_wave'].some(id=>Object.hasOwn(gsi.abilities||{},id)) };
}
function resolve(gsi, phrase, now = Date.now()) {
  const profile = snapshot(gsi, now);
  if (profile.mode !== 'preview' || !gsi.alive || gsi.selected === false) return null;
  const p = catalog[profile.hero];
  const key = norm(phrase);
  if (!profile.grammar.includes(key)) return null;
  const candidates = Object.entries(p.abilities).filter(([id, a]) =>
    Object.hasOwn(gsi.abilities || {}, id) && a.phrases.some(x => norm(x) === key));
  return candidates.length === 1 ? { id: candidates[0][0], name: candidates[0][1].name } : null;
}
function resolveScream(gsi, kind, now = Date.now()) {
  const p = snapshot(gsi, now);
  if (!p.scream || !gsi.alive || gsi.selected === false) return null;
  const id=kind==='loud'?'queenofpain_sonic_wave':kind==='quiet'?'queenofpain_scream_of_pain':null;
  if(!id||!Object.hasOwn(gsi.abilities||{},id))return null;
  return {id,name:catalog[QOP].abilities[id].name};
}
module.exports = { snapshot, resolve, resolveScream, INVOKER };
