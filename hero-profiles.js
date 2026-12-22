'use strict';
const catalog = require('./hero-profiles.json');
const neutral = require('./neutral-profiles.json');
const { ITEM_SLOTS } = require('./items');
const { PREPARE_PREFIXES } = require('./phrase-parser');
const INVOKER = 'npc_dota_hero_invoker';
const RUBICK = 'npc_dota_hero_rubick';
const MORPH = 'npc_dota_hero_morphling';
const DOOM = 'npc_dota_hero_doom_bringer';
// Пороги крика по умолчанию — как в плагине 1.5.1: начало крика −26 дБ,
// потолок тихого крика −17 дБ, порог ульты −9 дБ.
const DEFAULT_SCREAM_THRESHOLDS = Object.freeze({ minDb: -26, quietMaxDb: -17, loudMinDb: -9 });
const DEFAULT_SCREAM_THRESHOLD_DB = DEFAULT_SCREAM_THRESHOLDS.quietMaxDb;
// GSI ability0..ability5 follow the Dota HUD order: primary1..3, ultimate,
// secondary1..2. The same keys are used by Invoker and by every other hero.
const KEY_BY_SLOT = ['quas', 'wex', 'exort', 'invoke', 'slot1', 'slot2'];
const norm = value => String(value || '').toLowerCase().replace(/ё/g, 'е').trim().replace(/\s+/g, ' ');
const cueWords = new Set([...PREPARE_PREFIXES.map(p => p.split(' ')[0]), 'фолиант']);
const globalAbilities = new Map(Object.entries(catalog).flatMap(([owner, p]) =>
  Object.entries(p.abilities).map(([id, a]) => [id, { ...a, owner }])));

function visible(gsi, id) {
  const a = gsi?.abilities?.[id];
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
    if (!a && !isItemThresholdId(id)) continue;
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
      const conflict = [...activeByAbility.entries()].find(([otherId, set]) => otherId !== id && set.has(phrase));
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
function variantsOf(gsi, p, options = {}) {
  const variants = new Map();
  for (const [id, a] of liveAbilities(gsi, p)) {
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
function variantsOfProfile(p, options = {}) {
  const variants = new Map();
  for (const [id, a] of Object.entries(p.abilities)) {
    const phrases = phrasesFor(a, id, options);
    for (const phrase of phrases) addVariants(variants, phrase, id, { ...a, origin: 'own', slotIndex: null, keyName: null });
    if (a.mechanics?.includes('alt-cast')) {
      for (const phrase of phrases) {
        addVariants(variants, 'альт ' + phrase, id, { ...a, origin: 'own', slotIndex: null, keyName: null, altCast: true });
        addVariants(variants, phrase + ' на себя', id, { ...a, origin: 'own', slotIndex: null, keyName: null, altCast: true });
        addVariants(variants, phrase + ' себе', id, { ...a, origin: 'own', slotIndex: null, keyName: null, altCast: true });
      }
    }
  }
  return variants;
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
  return abilityIds.some(id => !gsi || visible(gsi, id)) || itemIds.length > 0;
}
function manualPreview(hero, p, words, extra = {}, options = {}) {
  const variants = variantsOfProfile(p, options);
  const phrases = [...variants].filter(([, ids]) => ids.size === 1).map(([phrase]) => phrase);
  const grammar = grammarFrom(variants, words);
  return {
    hero, mode: 'preview', name: p.name, grammar, form: null, mechanics: p.mechanics,
    excludedOov: phrases.length - grammar.length, scream: screamAvailable(null, p, options),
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
      hero: options.manualHero, mode: 'mismatch', name: p.name, grammar: [], form: null,
      mechanics: p.mechanics, excludedOov: 0, scream: false, screamThresholds: {}, dispatch: false, manual: true,
      gsiHero: hero, reason: 'manual hero mismatch',
    };
  }
  if (!Object.hasOwn(catalog, hero)) {
    return { hero: null, mode: 'unavailable', name: '', grammar: [], form: null, mechanics: [], excludedOov: 0, scream: false, screamThresholds: {}, dispatch: false, manual: false, gsiHero: null };
  }
  const p = catalog[hero];
  if (hero === INVOKER) {
    return { hero, mode: 'invoker', name: p.name, grammar: [], form: null, mechanics: p.mechanics, excludedOov: 0, scream: screamAvailable(gsi, p, options), screamThresholds: screamAllThresholdsFor(p, options), dispatch: true, manual: false, gsiHero: hero };
  }
  const variants = variantsOf(gsi, p, options);
  const phrases = [...variants].filter(([, ids]) => ids.size === 1).map(([phrase]) => phrase);
  const grammar = grammarFrom(variants, words);
  return {
    hero, mode: 'active', name: p.name, grammar,
    form: formOf(gsi, p), mechanics: p.mechanics,
    excludedOov: phrases.length - grammar.length,
    scream: screamAvailable(gsi, p, options),
    screamThresholds: screamAllThresholdsFor(p, options),
    dispatch: true, manual: false, gsiHero: hero,
  };
}
function abilityResult(id, a, key, profile, extra = {}) {
  const intent = a.intents?.[key] || 'cast';
  const desiredForm = intent.startsWith('form:') ? intent.slice(5) : null;
  const behavior = a.behavior || [];
  const target = behavior.includes('Point Target') || behavior.includes('Unit Target');
  const mechanics = a.mechanics || [];
  return {
    kind: 'ability', id, name: a.name, hero: profile.hero, mechanics, origin: a.origin, phaseOf: a.phaseOf || null,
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
  const variants = profile.mode === 'active' ? variantsOf(gsi, catalog[profile.hero], options) : variantsOfProfile(catalog[profile.hero], options);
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
/** @returns {ReturnType<typeof abilityResult> | ReturnType<typeof itemResult> | null} */
function resolveScream(gsi, db, now = Date.now(), options = {}) {
  if (options?.screamEnabled !== true || !Number.isFinite(db)) return null;
  const p = snapshot(gsi, now, undefined, options);
  if (!p.scream || !gsi || !gsi.alive || gsi.selected === false) return null;
  const abilityMode = ['active', 'invoker'].includes(p.mode);
  const itemMode = ['active', 'invoker', 'preview'].includes(p.mode);
  let best = null;
  if (abilityMode) {
    const thresholds = screamThresholdsFor(catalog[p.hero], options);
    const live = liveAbilities(gsi, catalog[p.hero]);
    for (const [id, a] of live) {
      if (!Object.hasOwn(thresholds, id)) continue;
      const threshold = thresholds[id];
      if (!Number.isFinite(threshold) || db < threshold) continue;
      if (!best || threshold > best.threshold) best = { kind: 'ability', id, a, threshold };
    }
  }
  if (itemMode) {
    for (const [id, threshold] of Object.entries(screamItemThresholdsFor(options))) {
      if (!Number.isFinite(threshold) || db < threshold) continue;
      if (!best || threshold > best.threshold) best = { kind: 'item', id, threshold };
    }
  }
  if (!best) return null;
  if (best.kind === 'ability') return abilityResult(best.id, best.a, norm(best.a.name), p);
  return itemResult(best.id, p);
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
  if (!live || live.hidden === true || live.is_hidden === true || live.passive === true) return refuse('способность недоступна');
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
function heroList() {
  return Object.entries(catalog).map(([id, p]) => ({ id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}
function profileAbilities(hero, form, options = {}) {
  const p = catalog[hero];
  if (!p) return [];
  const formIds = new Set(Object.values(p.formGroup?.forms || {}).flat());
  const allowed = form && p.formGroup?.forms?.[form] ? new Set(p.formGroup.forms[form]) : null;
  return Object.entries(p.abilities)
    .filter(([id]) => !allowed || allowed.has(id) || id === p.formGroup?.switch || !formIds.has(id))
    .map(([id, a]) => ({
      id, name: a.name, phrases: a.phrases,
      customPhrases: (options?.customHeroPhrases?.[id] || []).map(norm),
      mechanics: a.mechanics || [], behavior: a.behavior || [],
      phaseOf: a.phaseOf || null, intents: a.intents || null,
    }));
}
function previewAbility(hero, form, gsi) {
  const abilities = profileAbilities(hero, form);
  const live = gsi?.abilities || {};
  const visible = abilities.find(a => live[a.id] && live[a.id].hidden !== true && live[a.id].is_hidden !== true && live[a.id].passive !== true);
  return visible || abilities[0] || null;
}
function profileIdentity(p) {
  return JSON.stringify([p?.hero, p?.mode, p?.manual, p?.gsiHero]);
}
module.exports = {
  snapshot, resolve, resolveScream, planHero, heroList, effectiveAbilityMode,
  profileAbilities, previewAbility, profileIdentity, normalizeDisabledPhrases,
  normalizeCustomHeroPhrases, validateCustomHeroPhrases, normalizeScreamThresholds, normalizeScreamStartDb, normalizeScreamHoldMs, screamItemThresholdsFor,
  DEFAULT_SCREAM_THRESHOLDS,
  INVOKER, KEY_BY_SLOT, keyNameForSlot, formOf, visible,
};
