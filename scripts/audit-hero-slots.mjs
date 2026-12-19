// Repeatable hero coverage audit against the pinned Valve and OpenDota snapshots.
// Usage: node scripts/audit-hero-slots.mjs (Node 22+, network access to raw.githubusercontent.com).
// Optional: VALVE_REF, DOTACONSTANTS_REF override the pinned source commits.
import fs from 'node:fs';
const VALVE_REF = process.env.VALVE_REF || 'a8e2e7c15dde7469cdb35a8440b36f402cc32590';
const DOTACONSTANTS_REF = process.env.DOTACONSTANTS_REF || 'f39638469a9ef3fef03222ba9dda32153924ca05';
const valveBase = 'https://raw.githubusercontent.com/SteamTracking/GameTracking-Dota2/' + VALVE_REF + '/game/dota/pak01_dir/scripts/npc/heroes/';
const constBase = 'https://raw.githubusercontent.com/odota/dotaconstants/' + DOTACONSTANTS_REF + '/build/';
const catalog = JSON.parse(fs.readFileSync('hero-profiles.json', 'utf8'));
const neutral = JSON.parse(fs.readFileSync('neutral-profiles.json', 'utf8'));
async function fetchText(url, tries = 3) {
  let last = { ok: false, status: 0, text: '' };
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (res.ok) return { ok: true, status: res.status, text: await res.text() };
      if (res.status === 404) return { ok: false, status: 404, text: '' };
      last = { ok: false, status: res.status, text: '' };
    } catch (error) { last = { ok: false, status: 0, text: '', error: String(error) }; }
  }
  return last;
}
function parseHeroFile(text) {
  // Real slots only: top-level "AbilityN" keys (two tabs), not draft or definitions.
  const bySlot = new Map();
  const re = /^\t{2}"Ability(\d+)"\s+"([^"]+)"/gm;
  let m;
  while ((m = re.exec(text))) {
    const slot = Number(m[1]);
    const id = m[2];
    if (slot >= 1 && slot <= 9 && id !== 'generic_hidden' && !bySlot.has(slot)) bySlot.set(slot, id);
  }
  const slots = [...bySlot.entries()].sort((a, b) => a[0] - b[0]).map(([slot, id]) => id);
  const defs = new Map();
  const defsStart = text.indexOf('"AbilityDefinitions"');
  if (defsStart >= 0) {
    const section = text.slice(defsStart);
    const blockRe = /^\t{3}"([a-z0-9_]+)"\s*$/gm;
    const starts = [];
    let b;
    while ((b = blockRe.exec(section))) starts.push({ id: b[1], index: b.index, end: blockRe.lastIndex });
    for (let i = 0; i < starts.length; i++) {
      const from = starts[i].end;
      const to = i + 1 < starts.length ? starts[i + 1].index : section.length;
      const body = section.slice(from, to);
      const behavior = /"AbilityBehavior"\s+"([^"]*)"/.exec(body);
      const value = behavior ? behavior[1] : '';
      defs.set(starts[i].id, { behavior: value, innate: /"Innate"\s+"1"/.test(body), passive: value.includes('PASSIVE') || value.includes('HIDDEN') });
    }
  }
  return { slots, defs };
}
function classify(ids, defs) {
  const active = [], quiet = [], unknown = [];
  for (const id of ids) {
    const d = defs.get(id);
    if (!d) unknown.push(id);
    else if (d.passive || d.innate) quiet.push(id);
    else active.push(id);
  }
  return { active, quiet, unknown };
}
const join = list => (list.length ? list.join(', ') : '—');
async function main() {
  const ha = await fetchText(constBase + 'hero_abilities.json');
  let heroAbilities = {};
  if (ha.ok) { try { heroAbilities = JSON.parse(ha.text); } catch { heroAbilities = {}; } }
  console.log('opendota hero_abilities:', ha.ok ? Object.keys(heroAbilities).length : 'fetch failed ' + ha.status);
  const heroes = Object.keys(catalog);
  const rows = [];
  let valveFailures = 0;
  for (let i = 0; i < heroes.length; i += 8) {
    const batch = heroes.slice(i, i + 8);
    const fetched = await Promise.all(batch.map(async heroKey => ({ heroKey, res: await fetchText(valveBase + heroKey + '.txt') })));
    for (const { heroKey, res } of fetched) {
      const profile = catalog[heroKey];
      const valve = res.ok ? parseHeroFile(res.text) : null;
      if (!valve) valveFailures++;
      const valveIds = valve ? valve.slots : [];
      const defs = valve ? valve.defs : new Map();
      const profileIds = Object.keys(profile.abilities);
      const upstreamAll = heroAbilities[heroKey]?.abilities;
      const upstream = Array.isArray(upstreamAll)
        ? [...new Set(upstreamAll.filter(id => id !== 'generic_hidden' && !id.startsWith('special_bonus_')))]
        : null;
      const missingValveRaw = valve ? valveIds.filter(id => !profileIds.includes(id)) : [];
      const missingUpstreamRaw = upstream ? upstream.filter(id => !profileIds.includes(id)) : [];
      const notInUpstream = upstream ? profileIds.filter(id => !upstream.includes(id)) : [];
      const outsideValve = valve ? profileIds.filter(id => !valveIds.includes(id)) : [];
      const missingValve = classify(missingValveRaw, defs);
      const missingUpstream = classify(missingUpstreamRaw, defs);
      const supplemental = profileIds.filter(id => profile.abilities[id].supplemental === true);
      const mechanics = profile.mechanics || [];
      const forms = profile.formGroup?.forms ? Object.keys(profile.formGroup.forms) : [];
      const phrases = profileIds.reduce((n, id) => n + (profile.abilities[id].phrases?.length || 0), 0);
      rows.push({ heroKey, name: profile.name, valveOk: !!valve, valveIds, profileIds, upstream, missingValve, missingUpstream, notInUpstream, outsideValve, supplemental, mechanics, forms, phrases });
    }
    console.log('fetched', Math.min(i + 8, heroes.length), '/', heroes.length);
  }
  const flat = key => rows.flatMap(r => r[key].active.map(id => r.heroKey.replace('npc_dota_hero_', '') + ':' + id));
  const stats = {
    valveRef: VALVE_REF, dotaconstantsRef: DOTACONSTANTS_REF,
    heroes: rows.length, valveFilesFetched: rows.filter(r => r.valveOk).length, valveFilesFailed: valveFailures,
    profileAbilities: rows.reduce((n, r) => n + r.profileIds.length, 0), neutralAbilities: Object.keys(neutral).length,
    valveSlots: rows.reduce((n, r) => n + r.valveIds.length, 0),
    upstreamAbilities: rows.reduce((n, r) => n + (r.upstream ? r.upstream.length : 0), 0),
    missingValveActive: flat('missingValve').length, missingValveQuiet: rows.reduce((n, r) => n + r.missingValve.quiet.length + r.missingValve.unknown.length, 0),
    missingUpstreamActive: flat('missingUpstream').length, missingUpstreamQuiet: rows.reduce((n, r) => n + r.missingUpstream.quiet.length + r.missingUpstream.unknown.length, 0),
    notInUpstream: rows.reduce((n, r) => n + r.notInUpstream.length, 0),
    outsideValve: rows.reduce((n, r) => n + r.outsideValve.length, 0), supplemental: rows.reduce((n, r) => n + r.supplemental.length, 0),
    emptyValveSlots: rows.filter(r => r.valveOk && r.valveIds.length === 0).map(r => r.heroKey),
  };
  fs.mkdirSync('audit', { recursive: true });
  fs.mkdirSync('docs', { recursive: true });
  fs.writeFileSync('audit/summary.json', JSON.stringify({ stats, rows }, null, 1));
  fs.writeFileSync('audit/coverage-compact.txt', rows.map(r => [r.heroKey.replace('npc_dota_hero_', ''), 'V=' + r.valveIds.length, 'P=' + r.profileIds.length, 'U=' + (r.upstream ? r.upstream.length : '?'), 'missV=' + (r.missingValve.active.join('|') || '-'), 'missVpassive=' + (r.missingValve.quiet.length + r.missingValve.unknown.length), 'missU=' + (r.missingUpstream.active.join('|') || '-'), 'missUpassive=' + (r.missingUpstream.quiet.length + r.missingUpstream.unknown.length), 'notU=' + (r.notInUpstream.join('|') || '-'), 'out=' + (r.outsideValve.join('|') || '-'), 'sup=' + r.supplemental.length, 'forms=' + (r.forms.join('|') || '-')].join(' ')).join('\n') + '\n');
  const lines = [];
  lines.push('# Покрытие профилей героев — патч 7.42a');
  lines.push('');
  lines.push('Снимок Valve: SteamTracking/GameTracking-Dota2 @ `' + VALVE_REF + '` (слоты Ability1..Ability9 из npc_dota_hero_*.txt, 19.12.2026).');
  lines.push('Справочник OpenDota: odota/dotaconstants @ `' + DOTACONSTANTS_REF + '` (build/hero_abilities.json).');
  lines.push('');
  lines.push('- Героев в профиле: **' + stats.heroes + '**; файлов Valve получено: **' + stats.valveFilesFetched + '**, ошибок: ' + stats.valveFilesFailed + (stats.emptyValveSlots.length ? '; без слотов: ' + stats.emptyValveSlots.join(', ') : ''));
  lines.push('- Способностей в профилях: **' + stats.profileAbilities + '** (supplemental: ' + stats.supplemental + '); нейтральных для Doom: **' + stats.neutralAbilities + '**');
  lines.push('- Слотов Valve: **' + stats.valveSlots + '**; способностей OpenDota: **' + stats.upstreamAbilities + '**');
  lines.push('- Непокрытые активные слоты Valve: **' + stats.missingValveActive + '**; пассивные/скрытые/innate: ' + stats.missingValveQuiet);
  lines.push('- Непокрытые активные способности OpenDota: **' + stats.missingUpstreamActive + '**; пассивные/скрытые/innate: ' + stats.missingUpstreamQuiet);
  lines.push('- Записи профиля, отсутствующие в OpenDota: **' + stats.notInUpstream + '**');
  lines.push('- Записи профиля вне слотов Valve (условные, скрытые, фазы, доп. способности): **' + stats.outsideValve + '**');
  lines.push('');
  lines.push('## Таблица по героям');
  lines.push('');
  lines.push('| Герой | Valve | Профиль | OpenDota | Пропуски Valve | Пропуски OpenDota | Нет в OpenDota | Вне слотов Valve | Механики | Фраз |');
  lines.push('| --- | ---: | ---: | ---: | --- | --- | --- | --- | --- | ---: |');
  for (const r of rows) {
    lines.push('| ' + r.heroKey.replace('npc_dota_hero_', '') + ' (' + r.name + ') | ' + r.valveIds.length + ' | ' + r.profileIds.length + ' | ' + (r.upstream ? r.upstream.length : '—') + ' | ' + join(r.missingValve.active) + ' | ' + join(r.missingUpstream.active) + ' | ' + join(r.notInUpstream) + ' | ' + join(r.outsideValve) + ' | ' + join([...r.mechanics, ...(r.forms.length ? ['forms: ' + r.forms.join('/')] : [])]) + ' | ' + r.phrases + ' |');
  }
  lines.push('');
  lines.push('## Записи профиля, отсутствующие в OpenDota');
  lines.push('');
  for (const r of rows) {
    if (r.notInUpstream.length) lines.push('- ' + r.heroKey.replace('npc_dota_hero_', '') + ': ' + r.notInUpstream.join(', '));
  }
  lines.push('');
  lines.push('## Пассивные, скрытые и innate записи вне профиля');
  lines.push('');
  for (const r of rows) {
    const quiet = [...r.missingValve.quiet, ...r.missingValve.unknown, ...r.missingUpstream.quiet, ...r.missingUpstream.unknown];
    if (quiet.length) lines.push('- ' + r.heroKey.replace('npc_dota_hero_', '') + ': ' + [...new Set(quiet)].join(', '));
  }
  lines.push('');
  fs.writeFileSync('docs/HERO_COVERAGE_7.42a.ru.md', lines.join('\n') + '\n');
  const csv = ['hero,valve_slots,profile_abilities,opendota_abilities,missing_valve_active,missing_opendota_active,not_in_opendota,outside_valve,mechanics,forms,phrases'];
  for (const r of rows) {
    const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    csv.push([q(r.heroKey), r.valveIds.length, r.profileIds.length, r.upstream ? r.upstream.length : '', q(r.missingValve.active.join('|')), q(r.missingUpstream.active.join('|')), q(r.notInUpstream.join('|')), q(r.outsideValve.join('|')), q(r.mechanics.join('|')), q(r.forms.join('|')), r.phrases].join(','));
  }
  fs.writeFileSync('docs/hero-coverage-7.42a.csv', csv.join('\n') + '\n');
  console.log(JSON.stringify(stats, null, 1));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
