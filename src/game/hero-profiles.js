'use strict';
const catalog = require('../../hero-profiles.json');
const heroNames=require('../../hero-names.json');
const variantsById={
  nevermore_shadowraze1:'ближний',nevermore_shadowraze2:'средний',nevermore_shadowraze3:'дальний',
  templar_assassin_self_trap:'рядом с героем',
  lone_druid_savage_roar_bear:'медведь',lone_druid_savage_roar:'герой',
  rubick_telekinesis_land_self:'на себя',
  visage_stone_form_self_cast:'герой',visage_summon_familiars_stone_form:'гаргулья',
  elder_titan_echo_stomp_spirit:'дух',elder_titan_echo_stomp:'герой',
};
function displayAbility(id,name){
  const title=name.replace(/ (Of|In|The) /g,word=>word.toLowerCase());
  return variantsById[id]?title+' · '+variantsById[id]:title;
}
const neutral = require('../../neutral-profiles.json');
const { ITEM_SLOTS } = require('./items');
const { PREPARE_PREFIXES } = require('../voice/phrase-parser');
const INVOKER = 'npc_dota_hero_invoker';
const RUBICK = 'npc_dota_hero_rubick';
const MORPH = 'npc_dota_hero_morphling';
const DOOM = 'npc_dota_hero_doom_bringer';
// Цветовые зоны шкалы. Для выбора действия используются пороги профиля.
const DEFAULT_SCREAM_THRESHOLDS = Object.freeze({ minDb: -26, quietMaxDb: -17, loudMinDb: -9 });
const DEFAULT_SCREAM_THRESHOLD_DB = DEFAULT_SCREAM_THRESHOLDS.quietMaxDb;
// GSI ability0..ability5 follow the Dota HUD order: primary1..3, ultimate,
// secondary1..2. The same keys are used by Invoker and by every other hero.
const KEY_BY_SLOT = ['quas', 'wex', 'exort', 'invoke', 'slot1', 'slot2'];
const norm = value => String(value || '').toLowerCase().replace(/ё/g, 'е').trim().replace(/\s+/g, ' ');
const cueWords = new Set([...PREPARE_PREFIXES.map(p => p.split(' ')[0]), 'фолиант']);
const globalAbilities = new Map(Object.entries(catalog).flatMap(([owner, p]) =>
  Object.entries(p.abilities).map(([id, a]) => [id, { ...a, owner }])));

const invokerSpells = new Map(require('./spells').map(spell=>[spell.id,spell]));
const CATACLYSM='invoker_cataclysm';
// Fallback for settings outside a match. Live GSI supplies the ultimate flag.
const ultimateIds=new Set(`
phantom_lancer_juxtapose antimage_mana_void axe_culling_blade bane_fiends_grip bloodseeker_rupture crystal_maiden_freezing_field
earthshaker_echo_slam juggernaut_omni_slash mirana_invis morphling_replicate nevermore_requiem
puck_dream_coil pudge_dismember razor_eye_of_the_storm sandking_epicenter storm_spirit_ball_lightning
sven_gods_strength vengefulspirit_nether_swap windrunner_focusfire zuus_thundergods_wrath kunkka_ghostship
lina_laguna_blade lion_finger_of_death shadow_shaman_mass_serpent_ward slardar_amplify_damage tidehunter_ravage
witch_doctor_death_ward lich_chain_frost enigma_black_hole tinker_rearm sniper_assassinate necrolyte_reapers_scythe
warlock_rain_of_chaos beastmaster_primal_roar queenofpain_sonic_wave venomancer_noxious_plague faceless_void_chronosphere
skeleton_king_reincarnation death_prophet_exorcism pugna_life_drain templar_assassin_psionic_trap viper_viper_strike
luna_eclipse dragon_knight_elder_dragon_form dazzle_nothl_projection rattletrap_hookshot leshrac_pulse_nova
furion_wrath_of_nature life_stealer_infest dark_seer_wall_of_replica clinkz_wind_walk omniknight_guardian_angel
huskar_life_break night_stalker_darkness broodmother_spawn_spiderlings bounty_hunter_track weaver_time_lapse
jakiro_macropyre batrider_flaming_lasso chen_hand_of_god spectre_haunt ancient_apparition_ice_blast
doom_bringer_doom ursa_enrage spirit_breaker_nether_strike gyrocopter_call_down alchemist_chemical_rage
invoker_invoke silencer_global_silence obsidian_destroyer_sanity_eclipse lycan_shapeshift brewmaster_primal_split
shadow_demon_demonic_purge lone_druid_true_form chaos_knight_phantasm treant_overgrowth undying_flesh_golem
rubick_spell_steal disruptor_static_storm nyx_assassin_vendetta naga_siren_song_of_the_siren keeper_of_the_light_spirit_form
wisp_relocate visage_summon_familiars slark_shadow_dance medusa_stone_gaze troll_warlord_battle_trance centaur_stampede
magnataur_reverse_polarity shredder_chakram tusk_walrus_punch skywrath_mage_mystic_flare abaddon_borrowed_time
elder_titan_earth_splitter legion_commander_duel techies_land_mines ember_spirit_fire_remnant earth_spirit_magnetize
abyssal_underlord_dark_portal terrorblade_sunder phoenix_supernova oracle_false_promise winter_wyvern_winters_curse
arc_warden_tempest_double monkey_king_wukongs_command dark_willow_bedlam dark_willow_terrorize pangolier_gyroshell
grimstroke_soul_chain hoodwink_sharpshooter void_spirit_astral_step snapfire_mortimer_kisses mars_arena_of_blood
ringmaster_wheel dawnbreaker_solar_guardian marci_unleash primal_beast_pulverize muerta_pierce_the_veil
kez_raptor_dance kez_ravens_veil bex_howling_mass largo_amphibian_rhapsody
`.trim().split(/\s+/));

function defaultHoldMs(id,gsi){
  if(id===CATACLYSM)return 500;
  if(id==='invoker_sun_strike')return 300;
  return (gsi?.abilities?.[id]?.ultimate ?? ultimateIds.has(id)) ? 500 : 300;
}
/** @returns {Record<string,number>} */
function normalizeAbilityHolds(raw){
  /** @type {Record<string,number>} */
  const out={};
  for(const [id,ms] of Object.entries(raw||{})){
    if((globalAbilities.has(id)||id===CATACLYSM||isItemThresholdId(id)) && Number.isFinite(ms)){
      out[id]=Math.max(100,Math.round(ms));
    }
  }
  return out;
}

function visible(gsi, id) {
  const a = gsi?.abilities?.[id];
  if(globalAbilities.get(id)?.mechanics?.includes('requires-active') && a?.passive!==false)return false;
  return Object.hasOwn(gsi?.abilities || {}, id) && !!a
    && a.hidden !== true && a.is_hidden !== true && a.passive !== true;
}
function formOf(gsi, p) {
  if (!p.formGroup) return null;
  const forms = Object.entries(p.formGroup.forms).filter(([, ids]) => ids.some(id => visible(gsi, id)));
  // Never infer a stance by cooldown or key index. Conflicting visibility is unknown.
  return forms.length === 1 ? forms[0][0] : 'unknown';
}
function slotIndexOf(gsi, id, p) {
  const a = gsi?.abilities?.[id];
  if (!a) return null;
  if (a.ultimate === true) return 3;
  const slot = Number.isInteger(a.slot) ? a.slot : Object.keys(gsi.abilities).indexOf(id);
  if (slot < 0 || slot >= KEY_BY_SLOT.length) return null;
  const switchId = p?.formGroup?.switch;
  if (switchId && id === switchId && slot === 3) return 4;
  if (a.ultimate === false && slot === 3) return 4;
  if (slot === 4 && a.ultimate === undefined && switchId && gsi.abilities[switchId]?.slot === 3) return 3;
  return slot;
}
function keyNameForSlot(index) {
  return index === null || index === undefined ? null : KEY_BY_SLOT[index] || null;
}
function liveAbilities(gsi, p) {
  const result = new Map();
  const form = formOf(gsi, p);
  const formIds = new Set(Object.values(p.formGroup?.forms || {}).flat());
  const allowed = new Set(p.formGroup?.forms?.[form] || []);
  for (const [id, a] of Object.entries(p.abilities)) {
    if (!visible(gsi, id)) continue;
    if (formIds.has(id) && !allowed.has(id)) continue;
    const slotIndex = slotIndexOf(gsi, id, p);
    result.set(id, { ...a, origin: 'own', slotIndex, keyName: keyNameForSlot(slotIndex) });
  }
  // Foreign abilities are accepted only from concrete live IDs, never from arbitrary
  // text or cross-hero aliases.
  const copying = gsi.hero === RUBICK || (gsi.hero === MORPH && visible(gsi, 'morphling_morph_replicate'));
  if (copying || gsi.hero === DOOM) {
    for (const id of Object.keys(gsi.abilities || {})) {
      if (!visible(gsi, id) || result.has(id) || Object.hasOwn(p.abilities, id)) continue;
      const a = gsi.hero === DOOM ? (Object.hasOwn(neutral, id) ? neutral[id] : null) : globalAbilities.get(id);
      if (!a || a.mechanics?.includes('unit-selection')) continue;
      const slotIndex = slotIndexOf(gsi, id, p);
      result.set(id, {
        ...a, origin: gsi.hero === DOOM ? 'devoured' : gsi.hero === RUBICK ? 'stolen' : 'copied',
        slotIndex, keyName: keyNameForSlot(slotIndex),
      });
    }
  }
  return result;
}
function addVariants(variants, phrase, id, ability) {
  const key = norm(phrase);
  if (!key) return;
  if (!variants.has(key)) variants.set(key, new Map());
  variants.get(key).set(id, ability);
}
function disabledFor(options, id) {
  const list = options?.disabledHeroPhrases?.[id];
  return new Set(Array.isArray(list) ? list.map(norm) : []);
}
function customFor(options, id) {
  const list = options?.customHeroPhrases?.[id];
  return new Set(Array.isArray(list) ? list.map(norm) : []);
}
function phrasesFor(a, id, options) {
  const off = disabledFor(options, id);
  const builtIn = (a.phrases || []).filter(phrase => !off.has(norm(phrase)));
  const custom = [...customFor(options, id)].filter(phrase => phrase && !off.has(phrase));
  return [...new Set([...builtIn, ...custom])];
}
/** @param {unknown} value @returns {Record<string, string[]>} */
function normalizeCustomHeroPhrases(value) {
  /** @type {Record<string, string[]>} */
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [id, list] of Object.entries(value)) {
    const a = globalAbilities.get(id) || neutral[id];
    if (!a || !Array.isArray(list)) continue;
    const builtIn = new Set((a.phrases || []).map(norm));
    const phrases = [];
    for (const item of list) {
      if (typeof item !== 'string') continue;
      const phrase = norm(item);
      if (!phrase || phrase.length > 120 || phrase.split(' ').length > 12) continue;
      if (builtIn.has(phrase) || phrases.includes(phrase)) continue;
      phrases.push(phrase);
      if (phrases.length >= 100) break;
    }
    if (phrases.length) out[id] = phrases;
  }
  return out;
}
/** @param {unknown} value @param {Record<string, string[]>} [custom] @returns {Record<string, string[]>} */
function normalizeDisabledPhrases(value, custom = {}) {
  /** @type {Record<string, string[]>} */
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [id, list] of Object.entries(value)) {
    const a = globalAbilities.get(id) || neutral[id];
    if (!a || !Array.isArray(list)) continue;
    const customList = Array.isArray(custom?.[id]) ? custom[id].map(norm) : [];
    const allowed = new Set([...(a.phrases || []), ...customList].map(norm));
    const phrases = [...new Set(list.map(norm).filter(phrase => allowed.has(phrase)))];
    if (phrases.length) out[id] = phrases;
  }
  return out;
}
function isNamedItemId(id) {
  return /^item_[a-z0-9_]{1,100}$/.test(id) && !id.startsWith('item_slot_') && id !== 'item_empty';
}
function isItemThresholdId(id) {
  return ITEM_SLOTS.some(s => s.id === id) || isNamedItemId(id);
}
/** @param {unknown} value @returns {Record<string, number|null>} */
function normalizeScreamThresholds(value) {
  /** @type {Record<string, number|null>} */
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [id, raw] of Object.entries(value)) {
    const a = globalAbilities.get(id) || neutral[id];
    if (!a && id!==CATACLYSM && !isItemThresholdId(id)) continue;
    if (raw === null) { out[id] = null; continue; }
    const db = Number(raw);
    if (!Number.isFinite(db) || db < -60 || db > 0) continue;
    out[id] = Math.round(db * 10) / 10;
  }
  return out;
}
/** @param {unknown} value @param {Record<string, number|null>} [thresholds] @returns {number} */
function normalizeScreamStartDb(value, thresholds) {
  const values = Object.values(thresholds || {}).filter(Number.isFinite);
  const lowest = values.length ? Math.min(...values) : DEFAULT_SCREAM_THRESHOLDS.minDb;
  const n = typeof value === 'number' ? value : NaN;
  const db = Number.isFinite(n) ? Math.round(n * 10) / 10 : DEFAULT_SCREAM_THRESHOLDS.minDb;
  return Math.max(-60, Math.min(lowest, db));
}
/** @param {unknown} value @returns {number} */
function normalizeScreamHoldMs(value) {
  const n = typeof value === 'number' ? value : NaN;
  const ms = Number.isFinite(n) ? Math.round(n) : 500;
  return Math.max(100, Math.min(60000, ms));
}
/** @param {unknown} value @param {Set<string>|null} words @param {{disabledHeroPhrases?:Record<string,string[]>,strict?:boolean}} [options] @returns {{phrases:Record<string,string[]>,errors:string[]}} */
function validateCustomHeroPhrases(value, words, options = {}) {
  /** @type {Record<string, string[]>} */
  const out = {};
  const errors = [];
  if (value === undefined || value === null) return { phrases: out, errors };
  if (typeof value !== 'object' || Array.isArray(value)) {
    errors.push('Пользовательские фразы героев: неверный формат');
    if (options.strict !== false) throw Object.assign(Error(errors.join('\n')), { code: 'INVALID_HERO_PHRASES' });
    return { phrases: out, errors };
  }
  const disabled = options.disabledHeroPhrases || {};
  const activeByAbility = new Map();
  const addActive = (id, phrase) => {
    const key = norm(phrase);
    if (!key) return;
    if (!activeByAbility.has(id)) activeByAbility.set(id, new Set());
    activeByAbility.get(id).add(key);
  };
  const ownerOf = id => (globalAbilities.get(id) || neutral[id])?.owner || null;
  const customIds = Object.keys(value);
  const owners = new Set(customIds.map(ownerOf).filter(Boolean));
  for (const owner of owners) {
    for (const [id, a] of Object.entries(catalog[owner].abilities)) {
      const off = new Set((disabled[id] || []).map(norm));
      for (const phrase of a.phrases || []) if (!off.has(norm(phrase))) addActive(id, phrase);
    }
  }
  for (const id of customIds) {
    if (globalAbilities.has(id)) continue;
    const a = neutral[id];
    if (!a) continue;
    const off = new Set((disabled[id] || []).map(norm));
    for (const phrase of a.phrases || []) if (!off.has(norm(phrase))) addActive(id, phrase);
  }
  for (const [id, list] of Object.entries(value)) {
    const a = globalAbilities.get(id) || neutral[id];
    if (!a) { errors.push('Неизвестная способность: ' + id); continue; }
    if (!Array.isArray(list)) { errors.push((a.name || id) + ': неверный список фраз'); continue; }
    if (list.length > 100) { errors.push((a.name || id) + ': максимум 100 фраз'); continue; }
    const builtIn = new Set((a.phrases || []).map(norm));
    const accepted = [];
    for (const item of list) {
      if (typeof item !== 'string') { errors.push((a.name || id) + ': неверная фраза'); continue; }
      const phrase = norm(item);
      if (!phrase) continue;
      const tokens = phrase.split(' ');
      if (phrase.length > 120 || tokens.length > 12) { errors.push((a.name || id) + ': «' + phrase + '» — максимум 120 символов и 12 слов'); continue; }
      if (tokens.some(w => cueWords.has(w))) { errors.push((a.name || id) + ': «' + phrase + '» — служебное слово подготовки'); continue; }
      if (builtIn.has(phrase) || accepted.includes(phrase)) continue;
      if (!words) { errors.push((a.name || id) + ': «' + phrase + '» — словарь модели недоступен'); continue; }
      const unknown = tokens.filter(w => !words.has(w));
      if (unknown.length) { errors.push((a.name || id) + ': «' + phrase + '» — нет в словаре: ' + unknown.join(', ')); continue; }
      const conflict = [...activeByAbility.entries()].find(([otherId, set]) => otherId !== id && ownerOf(otherId)===ownerOf(id) && set.has(phrase));
      if (conflict) {
        const other = globalAbilities.get(conflict[0]) || neutral[conflict[0]];
        errors.push((a.name || id) + ': «' + phrase + '» — фраза уже назначена способности ' + (other?.name || conflict[0]));
        continue;
      }
      accepted.push(phrase);
    }
    if (accepted.length) {
      out[id] = accepted;
      for (const phrase of accepted) addActive(id, phrase);
    }
  }
  if (errors.length && options.strict !== false) throw Object.assign(Error(errors.join('\n')), { code: 'INVALID_HERO_PHRASES' });
  return { phrases: out, errors };
}
function commandVariants(abilities, options) {
  const variants = new Map();
  for (const [id, a] of abilities) {
    const phrases = phrasesFor(a, id, options);
    for (const phrase of phrases) addVariants(variants, phrase, id, a);
    // Alt-cast variants are explicit spoken forms, never inferred from a base phrase.
    if (a.mechanics?.includes('alt-cast')) {
      for (const phrase of phrases) {
        addVariants(variants, 'альт ' + phrase, id, { ...a, altCast: true });
        addVariants(variants, phrase + ' на себя', id, { ...a, altCast: true });
        addVariants(variants, phrase + ' себе', id, { ...a, altCast: true });
      }
    }
  }
  return variants;
}
function variantsOf(gsi,p,options={}){
  return commandVariants(liveAbilities(gsi,p),options);
}
function variantsOfProfile(p,options={}){
  const abilities=new Map();
  for(const [id,a] of Object.entries(p.abilities))abilities.set(id,{...a,origin:'own',slotIndex:null,keyName:null});
  return commandVariants(abilities,options);
}
function conflictsFor(variants,options){
  const conflicts=[];
  for(const [phrase,actions] of variants){
    const item=options.itemCommands?.get(phrase);
    if(actions.size<2&&!item)continue;
    const names=[...actions.values()].map(a=>a.name);
    if(item)names.push(ITEM_SLOTS.find(s=>s.id===item)?.name||item);
    conflicts.push('«'+phrase+'» — '+names.join(' / '));
  }
  return conflicts;
}
function supported(words, phrase) {
  return words === undefined || !!words && phrase.split(' ').every(w => words.has(w));
}
function grammarFrom(variants, words) {
  return [...variants].filter(([, ids]) => ids.size === 1).map(([phrase]) => phrase)
    .filter(phrase => supported(words, phrase)).sort();
}
function screamThresholdsFor(p, options) {
  const thresholds = options?.screamThresholds || {};
  /** @type {Record<string, number>} */
  const out = {};
  for (const id of Object.keys(p.abilities)) {
    if (Object.hasOwn(thresholds, id)) {
      const db = thresholds[id];
      if (Number.isFinite(db)) out[id] = db;
      continue;
    }
    out[id] = DEFAULT_SCREAM_THRESHOLD_DB;
  }
  if(p===catalog[INVOKER] && thresholds[CATACLYSM]!==null){
    out[CATACLYSM]=thresholds[CATACLYSM]??DEFAULT_SCREAM_THRESHOLD_DB;
  }
  return out;
}
function screamItemThresholdsFor(options) {
  const thresholds = options?.screamThresholds || {};
  /** @type {Record<string, number>} */
  const out = {};
  for (const [id, db] of Object.entries(thresholds)) {
    if (isItemThresholdId(id) && Number.isFinite(db)) out[id] = db;
  }
  return out;
}
function screamAllThresholdsFor(p, options) {
  return { ...screamThresholdsFor(p, options), ...screamItemThresholdsFor(options) };
}
function screamAvailable(gsi, p, options) {
  if (options?.screamEnabled !== true) return false;
  const abilityIds = Object.keys(screamThresholdsFor(p, options));
  const itemIds = Object.keys(screamItemThresholdsFor(options));
  if (!abilityIds.length && !itemIds.length) return false;
  if (gsi && gsi.alive === false) return false;
  return abilityIds.some(id => !gsi || visible(gsi, id) || (p===catalog[INVOKER] && invokerSpells.has(id) && (id!==CATACLYSM || gsi.scepter!==false))) || itemIds.length > 0;
}
// Labels belong to an action, never to every hero using the same phrase.
function validateLabels(raw,preferences,base){
  const labels=Object.create(null);
  for(const [id,entries] of Object.entries(raw||{})){
    if(!/^[a-z0-9][a-z0-9_]*$/.test(id)||id==="constructor")continue;
    const ability=globalAbilities.get(id)||neutral[id];
    const allowed=new Set([...(base[id]||ability?.phrases||[]),
      ...(preferences.customSpellPhrases?.[id]||[]),...(preferences.customHeroPhrases?.[id]||[]),
      ...(preferences.itemPhrases?.[id]||[]),...(preferences.namedItemPhrases?.[id]||[])].map(norm));
    for(const [spoken,label] of Object.entries(entries||{})){
      if(!allowed.has(norm(spoken)))continue;
      if(typeof label!=='string'||!label.trim()||label.length>120||/[\r\n→]/.test(label))
        throw Error('Проверь название команды для «'+spoken+'»');
      (labels[id]??=Object.create(null))[norm(spoken)]=label.trim();
    }
  }
  return labels;
}
function activeLabels(grammar,labels,owner){
  const result=Object.create(null);
  if(labels)for(const phrase of grammar){
    const value=labels[owner(phrase)]?.[norm(phrase)];
    if(typeof value==='string')result[phrase]=value;
  }
  return result;
}
function profileGrammar(variants,words,options){
  const phrases = [...variants].filter(([, ids]) => ids.size === 1).map(([phrase]) => phrase);
  const grammar = grammarFrom(variants, words);
  const excludedOov=phrases.length-grammar.length;
  for(const phrase of options.itemCommands?.keys()||[]){
    if(!variants.has(phrase)&&supported(words,phrase))grammar.push(phrase);
  }
  const labels=activeLabels(grammar,options.phraseLabels,phrase=>
    variants.get(phrase)?.keys().next().value??options.itemCommands?.get(phrase));
  return {grammar,labels,excludedOov,conflicts:conflictsFor(variants,options)};
}
function manualPreview(hero,p,words,extra={},options={}){
  const vocabulary=hero===INVOKER&&options.spellCommands
    ? {grammar:Object.keys(options.spellCommands),excludedOov:0,conflicts:[]}
    : profileGrammar(variantsOfProfile(p,options),words,options);
  return {
    hero,...vocabulary, mode:'preview', name:heroNames[hero], form:null, mechanics:p.mechanics,
    scream: screamAvailable(null, p, options),
    screamThresholds: screamAllThresholdsFor(p, options),
    dispatch: false, manual: true, gsiHero: null, ...extra,
  };
}
function snapshot(gsi, now = Date.now(), words, options = {}) {
  const manual = options.mode === 'manual' && options.manualHero && Object.hasOwn(catalog, options.manualHero);
  const hero = gsi?.hero;
  if (!gsi) {
    if (manual) return manualPreview(options.manualHero, catalog[options.manualHero], words, { reason: 'no-gsi' }, options);
    return { hero: INVOKER, mode: 'default', name: 'Invoker', grammar: [], form: null, mechanics: [], excludedOov: 0, scream: false, screamThresholds: {}, dispatch: false, manual: false, gsiHero: null };
  }
  if (now - gsi.at >= 5000 || !hero) {
    if (manual) return manualPreview(options.manualHero, catalog[options.manualHero], words, { reason: 'stale-gsi' }, options);
    return { hero: null, mode: 'unavailable', name: '', grammar: [], form: null, mechanics: [], excludedOov: 0, scream: false, screamThresholds: {}, dispatch: false, manual: false, gsiHero: null };
  }
  if (manual && hero !== options.manualHero) {
    const p = catalog[options.manualHero];
    return {
      hero: options.manualHero, mode: 'mismatch', name: heroNames[options.manualHero], grammar: [], form: null,
      mechanics: p.mechanics, excludedOov: 0, scream: false, screamThresholds: {}, dispatch: false, manual: true,
      gsiHero: hero, reason: 'manual hero mismatch',
    };
  }
  if (!Object.hasOwn(catalog, hero)) {
    return { hero: null, mode: 'unavailable', name: '', grammar: [], form: null, mechanics: [], excludedOov: 0, scream: false, screamThresholds: {}, dispatch: false, manual: false, gsiHero: null };
  }
  const p = catalog[hero];
  if (hero === INVOKER) {
    return { hero, mode: 'invoker', name: heroNames[hero], grammar: Object.keys(options.spellCommands||{}), form: null, mechanics: p.mechanics, excludedOov: 0, scream: screamAvailable(gsi, p, options), screamThresholds: screamAllThresholdsFor(p, options), dispatch: true, manual: !!manual, gsiHero: hero };
  }
  const variants = variantsOf(gsi, p, options);
  return {
    hero, ...profileGrammar(variants,words,options), mode: 'active', name: heroNames[hero],
    form: formOf(gsi, p), mechanics: p.mechanics,
    scream: screamAvailable(gsi, p, options),
    screamThresholds: screamAllThresholdsFor(p, options),
    dispatch: true, manual: !!manual, gsiHero: hero,
  };
}
function abilityResult(id, a, key, profile, extra = {}) {
  const intent = a.intents?.[key] || 'cast';
  const desiredForm = intent.startsWith('form:') ? intent.slice(5) : null;
  const behavior = a.behavior || [];
  const target = behavior.includes('Point Target') || behavior.includes('Unit Target');
  const mechanics = a.mechanics || [];
  return {
    kind: 'ability', id, name: displayAbility(id,a.name), hero: profile.hero, mechanics, origin: a.origin, phaseOf: a.phaseOf || null,
    intent, desiredForm, requiresState: intent !== 'cast',
    behavior, target, altCast: a.altCast === true,
    slotIndex: a.slotIndex ?? null, keyName: a.keyName ?? null,
    previewOnly: !['active', 'invoker'].includes(profile.mode), dispatch: ['active', 'invoker'].includes(profile.mode),
    ...extra,
  };
}
function resolve(gsi, phrase, now = Date.now(), words, options = {}) {
  const profile = snapshot(gsi, now, words, options);
  if (!['active', 'preview'].includes(profile.mode)) return null;
  if (profile.mode === 'active' && (!gsi.alive || gsi.selected === false)) return null;
  const key = norm(phrase);
  if (!profile.grammar.includes(key)) return null;
  if(profile.mode==='preview'&&profile.hero===INVOKER&&options.spellCommands){
    const id=options.spellCommands[key];
    if(!id)return null;
    const spell=invokerSpells.get(id);
    return spell?abilityResult(id,spell,key,profile,{...spell,keyName:null}):itemResult(id,profile);
  }
  const variants = profile.mode === 'active' ? variantsOf(gsi, catalog[profile.hero], options) : variantsOfProfile(catalog[profile.hero], options);
  const itemId=options.itemCommands?.get(key);
  if(!variants.has(key) && itemId)return itemResult(itemId,profile);
  const candidates = variants.get(key);
  if (candidates?.size !== 1) return null;
  const [id, a] = candidates.entries().next().value;
  return abilityResult(id, a, key, profile);
}
function itemResult(id, profile) {
  const slot = ITEM_SLOTS.find(s => s.id === id);
  const base = slot ? { ...slot } : { id, name: id, itemName: id };
  return {
    ...base, kind: 'item', hero: profile.hero,
    mechanics: [], origin: 'item', phaseOf: null, intent: 'cast', desiredForm: null,
    requiresState: false, behavior: [], target: false, altCast: false,
    slotIndex: null, keyName: null,
    previewOnly: !['active', 'invoker'].includes(profile.mode),
    dispatch: ['active', 'invoker'].includes(profile.mode),
  };
}
// Use the same priority order for the HUD timer and the action executed on the main thread.
function screamTargets(gsi,profile,options={}){
  const targets=[];
  const seen=new Set();
  function add(id,ability=null){
    const db=profile.screamThresholds[id];
    if(!Number.isFinite(db)||seen.has(db))return;
    seen.add(db);
    const item=isItemThresholdId(id);
    const ms=options.abilityHoldMs?.[id]??(item ? (options.screamHoldMs??500) : defaultHoldMs(id,gsi));
    targets.push({id,db,ms,ability,item});
  }
  if(['active','invoker'].includes(profile.mode)){
    for(const [id,a] of liveAbilities(gsi,catalog[profile.hero]))add(id,a);
    if(profile.mode==='invoker'){
      for(const id of invokerSpells.keys()){
        if(id===CATACLYSM && gsi.scepter===false)continue;
        add(id);
      }
    }
  }else if(profile.mode==='preview'){
    for(const id of Object.keys(profile.screamThresholds))if(!isItemThresholdId(id))add(id);
  }
  for(const id of Object.keys(profile.screamThresholds))if(isItemThresholdId(id))add(id);
  return targets.sort((a,b)=>b.db-a.db);
}
function screamTimers(gsi,p,options){
  return screamTargets(gsi,p,options).map(({id,db,ms})=>({id,db,ms}));
}
/** @returns {ReturnType<typeof abilityResult> | ReturnType<typeof itemResult> | null} */
function resolveScream(gsi, db, now = Date.now(), options = {}) {
  if (options?.screamEnabled !== true || !Number.isFinite(db)) return null;
  const p = snapshot(gsi, now, undefined, options);
  if (!p.scream || !gsi || !gsi.alive || gsi.selected === false) return null;
  const best=screamTargets(gsi,p,options).find(t=>db>=t.db);
  if(!best)return null;
  if(best.item)return itemResult(best.id,p);
  if(p.mode==='invoker' && invokerSpells.has(best.id)){
    const spell=invokerSpells.get(best.id);
    return abilityResult(best.id,spell,'',p,{...spell,keyName:null});
  }
  return best.ability?abilityResult(best.id,best.ability,norm(best.ability.name),p):null;
}
function effectiveAbilityMode(config, keyName) {
  const explicit = config.abilityCastModes?.[keyName] || config.slotCastModes?.[keyName];
  if (explicit === 'click' || explicit === 'quickcast') return explicit;
  if (config.autoSyncBindings !== false && config.syncQuickcast === true) return 'quickcast';
  return config.castMode === 'click' ? 'click' : 'quickcast';
}
function planHero(gsi, spell, config, now = Date.now()) {
  const refuse = reason => ({ refuse: spell.name + ': ' + reason });
  if (!gsi || now - gsi.at >= 5000 || !gsi.hero) return refuse('нет свежих данных GSI');
  if (gsi.hero !== spell.hero) return refuse('герой в GSI не совпадает с профилем');
  if (gsi.alive !== true) return refuse('герой мёртв');
  const live = gsi.abilities?.[spell.id];
  if (!visible(gsi,spell.id)) return refuse('способность недоступна');
  if (Number.isFinite(live.level) && live.level <= 0) return refuse('способность не изучена');
  if (Number.isFinite(live.cooldown) && live.cooldown > 0) return refuse('на перезарядке (' + Math.ceil(live.cooldown) + ' сек)');
  if (live.can_cast === false) return refuse('нельзя применить (мана, контроль или условие)');
  if ((spell.mechanics?.includes('charges') || (Number.isFinite(live.max_charges) && live.max_charges > 0)) && Number.isFinite(live.charges) && live.charges <= 0) return refuse('нет зарядов');
  if (spell.mechanics?.includes('unit-selection') || spell.mechanics?.includes('clone-selection')) {
    if (gsi.selected !== true) return refuse('выбери нужного юнита; GSI не подтверждает выбор');
  }
  if (spell.intent === 'enable' || spell.intent === 'disable') {
    if (typeof live.ability_active !== 'boolean') return refuse('GSI не сообщает состояние переключателя');
    if (spell.intent === 'enable' && live.ability_active === true) return refuse('уже включено');
    if (spell.intent === 'disable' && live.ability_active === false) return refuse('уже выключено');
  }
  if (spell.desiredForm) {
    const p = catalog[spell.hero];
    const form = formOf(gsi, p);
    if (form === 'unknown') return refuse('форма не определена; дождись однозначного GSI');
    if (form === spell.desiredForm) return refuse('форма уже выбрана');
  }
  if (!spell.keyName) return refuse('способность вне шести слотов клавиш');
  if (!config.keys?.[spell.keyName]) return refuse('не назначена клавиша ' + spell.keyName);
  const mode = effectiveAbilityMode(config, spell.keyName);
  const toggle = spell.mechanics?.includes('toggle') || spell.mechanics?.includes('autocast');
  const target = !toggle && spell.target === true;
  return {
    action: 'hero', keyName: spell.keyName, target, altCast: spell.altCast === true,
    mode, toggle, intent: spell.intent, desiredForm: spell.desiredForm,
  };
}
function commandCatalog(hero){
  const profile=catalog[hero];
  return Object.fromEntries(Object.entries({...profile.abilities,...profile.variants})
    .filter(([,a])=>a.commands).map(([id,a])=>[id,a.commands]));
}
function heroList() {
  return Object.entries(catalog).map(([id, p]) => ({ id, name: p.name, displayName:heroNames[id] })).sort((a,b)=>a.displayName.localeCompare(b.displayName,'en'));
}
function profileAbilities(hero, form, options = {}) {
  const p = catalog[hero];
  if (!p) return [];
  const formIds = new Set(Object.values(p.formGroup?.forms || {}).flat());
  const allowed = form && p.formGroup?.forms?.[form] ? new Set(p.formGroup.forms[form]) : null;
  return Object.entries(p.abilities)
    .filter(([id]) => !allowed || allowed.has(id) || id === p.formGroup?.switch || !formIds.has(id))
    .map(([id, a]) => ({
      id, name: displayAbility(id,a.name), phrases: a.phrases.filter(text=>!options.words||supported(options.words,norm(text))), defaultHoldMs:defaultHoldMs(id,options.gsi),
      customPhrases: (options?.customHeroPhrases?.[id] || []).map(norm),
      mechanics: a.mechanics || [], behavior: a.behavior || [],
      phaseOf: a.phaseOf || null, intents: a.intents || null,
    }));
}
function previewAbility(hero, form, gsi) {
  const abilities = profileAbilities(hero, form);
  const current = abilities.find(a => visible(gsi,a.id));
  return current || abilities[0] || null;
}
function profileIdentity(p) {
  return JSON.stringify([p?.hero, p?.mode, p?.manual, p?.gsiHero]);
}
module.exports = {
  activeLabels, validateLabels, commandCatalog, defaultHoldMs, normalizeAbilityHolds, screamTimers, snapshot, resolve, resolveScream, planHero, heroList, effectiveAbilityMode,
  profileAbilities, previewAbility, profileIdentity, normalizeDisabledPhrases,
  normalizeCustomHeroPhrases, validateCustomHeroPhrases, normalizeScreamThresholds, normalizeScreamStartDb, normalizeScreamHoldMs, screamItemThresholdsFor,
  DEFAULT_SCREAM_THRESHOLDS,
  INVOKER, KEY_BY_SLOT, keyNameForSlot, formOf, visible,
};
