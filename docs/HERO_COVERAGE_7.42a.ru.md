# Покрытие профилей героев — патч 7.42a

Снимок Valve: SteamTracking/GameTracking-Dota2 @ `a8e2e7c15dde7469cdb35a8440b36f402cc32590` (слоты Ability1..Ability9 из npc_dota_hero_*.txt, 19.12.2026).
Справочник OpenDota: odota/dotaconstants @ `f39638469a9ef3fef03222ba9dda32153924ca05` (build/hero_abilities.json).

- Героев в профиле: **128**; файлов Valve получено: **128**, ошибок: 0
- Способностей в профилях: **645** (supplemental: 35); нейтральных для Doom: **20**
- Слотов Valve: **782**; способностей OpenDota: **0**
- Непокрытые активные слоты Valve: **0**; пассивные/скрытые/innate: 188
- Непокрытые активные способности OpenDota: **0**; пассивные/скрытые/innate: 0
- Записи профиля вне слотов Valve (условные, скрытые, фазы, доп. способности): **51**

## Таблица по героям

| Герой | Valve | Профиль | OpenDota | Пропуски Valve (активные) | Пропуски OpenDota (активные) | Вне слотов Valve | Механики | Фраз |
| --- | ---: | ---: | ---: | --- | --- | --- | --- | ---: |
| antimage (антимаг) | 5 | 4 | — | — | — | antimage_counterspell_ally | — | 14 |
| axe (акс) | 5 | 3 | — | — | — | — | — | 13 |
| bane (бейн) | 6 | 5 | — | — | — | — | alt-cast, channel, conditional, follow-up | 16 |
| bloodseeker (бладсикер) | 5 | 4 | — | — | — | bloodseeker_blood_mist | charges, toggle | 11 |
| crystal_maiden (цм) | 7 | 5 | — | — | — | — | channel, conditional, follow-up | 14 |
| drow_ranger (дровка) | 6 | 4 | — | — | — | — | attack-modifier, autocast, channel | 15 |
| earthshaker (шейкер) | 5 | 3 | — | — | — | — | — | 13 |
| juggernaut (джаггернаут) | 5 | 4 | — | — | — | juggernaut_swift_slash | — | 17 |
| mirana (мирана) | 5 | 5 | — | — | — | — | attack-modifier, autocast, charges | 21 |
| morphling (морф) | 7 | 6 | — | — | — | — | attribute-shift, charges, conditional, copied-abilities, follow-up, toggle | 18 |
| nevermore (сф) | 7 | 5 | — | — | — | — | three-ranges | 13 |
| phantom_lancer (пл) | 5 | 3 | — | — | — | — | — | 9 |
| puck (пак) | 6 | 5 | — | — | — | — | alt-cast, channel, follow-up | 17 |
| pudge (пудж) | 5 | 4 | — | — | — | — | channel, toggle | 28 |
| razor (разор) | 5 | 3 | — | — | — | — | — | 9 |
| sand_king (сэнд кинг) | 5 | 4 | — | — | — | — | alt-cast | 15 |
| storm_spirit (шторм) | 5 | 3 | — | — | — | — | continuous-movement | 10 |
| sven (свен) | 5 | 3 | — | — | — | — | — | 8 |
| tiny (тини) | 7 | 5 | — | — | — | — | channel, charges, conditional, follow-up, tree-held | 15 |
| vengefulspirit (венга) | 5 | 3 | — | — | — | — | — | 9 |
| windrunner (вр) | 7 | 6 | — | — | — | — | channel, conditional, follow-up | 20 |
| zuus (зевс) | 7 | 6 | — | — | — | — | attack-modifier, charges, conditional | 16 |
| kunkka (кунка) | 7 | 6 | — | — | — | — | attack-modifier, autocast, charges, conditional, follow-up, marked-return | 20 |
| lina (лина) | 6 | 4 | — | — | — | — | — | 17 |
| lion (лион) | 5 | 4 | — | — | — | — | alt-cast, channel | 14 |
| shadow_shaman (шаман) | 6 | 5 | — | — | — | — | channel | 19 |
| slardar (слардар) | 5 | 3 | — | — | — | — | movement-mode | 10 |
| tidehunter (тайд) | 6 | 5 | — | — | — | — | — | 14 |
| witch_doctor (вич доктор) | 6 | 5 | — | — | — | — | channel, conditional, toggle | 19 |
| lich (лич) | 6 | 6 | — | — | — | — | channel, charges, conditional | 16 |
| riki (рики) | 5 | 3 | — | — | — | — | channel | 12 |
| enigma (энигма) | 5 | 4 | — | — | — | — | channel | 13 |
| tinker (тинкер) | 7 | 6 | — | — | — | — | channel, conditional, refresh | 19 |
| sniper (снайпер) | 6 | 5 | — | — | — | sniper_take_aim_stop | charges, conditional, follow-up | 12 |
| necrolyte (некр) | 6 | 4 | — | — | — | — | conditional | 12 |
| warlock (варлок) | 5 | 4 | — | — | — | — | channel | 10 |
| beastmaster (бистмастер) | 6 | 5 | — | — | — | — | multi-unit | 16 |
| queenofpain (квопа) | 5 | 4 | — | — | — | — | acoustic-scream | 16 |
| venomancer (веномансер) | 5 | 4 | — | — | — | — | charges | 10 |
| faceless_void (войд) | 6 | 4 | — | — | — | — | conditional, follow-up, reverse-time-walk | 14 |
| skeleton_king (вк) | 5 | 3 | — | — | — | — | conditional-reincarnation | 7 |
| death_prophet (дп) | 5 | 4 | — | — | — | — | charges | 10 |
| phantom_assassin (фантомка) | 6 | 4 | — | — | — | — | charges, conditional | 13 |
| pugna (пугна) | 5 | 4 | — | — | — | — | channel | 11 |
| templar_assassin (темпларка) | 7 | 6 | — | — | — | templar_assassin_self_trap | alt-cast, channel, conditional, follow-up, trap-management | 14 |
| viper (вайпер) | 6 | 4 | — | — | — | — | attack-modifier, autocast, charges | 9 |
| luna (луна) | 5 | 3 | — | — | — | — | — | 7 |
| dragon_knight (дк) | 6 | 4 | — | — | — | — | conditional, dragon-form | 10 |
| dazzle (дазл) | 7 | 6 | — | — | — | — | conditional, follow-up, projection | 19 |
| rattletrap (клок) | 8 | 7 | — | — | — | — | charges, conditional, toggle | 18 |
| leshrac (лешрак) | 6 | 5 | — | — | — | — | toggle | 14 |
| furion (фурион) | 6 | 4 | — | — | — | — | — | 9 |
| life_stealer (гуля) | 6 | 4 | — | — | — | — | conditional, follow-up, host-form | 11 |
| dark_seer (дарк сир) | 6 | 4 | — | — | — | — | charges | 13 |
| clinkz (клинкз) | 7 | 6 | — | — | — | — | attack-modifier, autocast, channel, charges | 14 |
| omniknight (омник) | 5 | 4 | — | — | — | — | attack-modifier, autocast | 9 |
| enchantress (энча) | 7 | 5 | — | — | — | — | attack-modifier, autocast, conditional | 13 |
| huskar (хускар) | 5 | 3 | — | — | — | — | attack-modifier, autocast | 7 |
| night_stalker (баланар) | 5 | 3 | — | — | — | — | — | 7 |
| broodmother (бруда) | 6 | 5 | — | — | — | broodmother_spin_web_destroy | channel, charges, conditional, web-management | 12 |
| bounty_hunter (баунти хантер) | 6 | 5 | — | — | — | — | attack-modifier, autocast | 14 |
| weaver (вивер) | 6 | 5 | — | — | — | — | attack-modifier, autocast | 13 |
| jakiro (джакиро) | 6 | 5 | — | — | — | — | attack-modifier, autocast | 15 |
| batrider (бэтрайдер) | 6 | 4 | — | — | — | — | — | 8 |
| chen (чен) | 5 | 5 | — | — | — | — | multi-unit | 11 |
| spectre (спектра) | 6 | 4 | — | — | — | — | follow-up, illusion-travel | 8 |
| ancient_apparition (аппарат) | 6 | 5 | — | — | — | — | attack-modifier, autocast, conditional, follow-up | 11 |
| doom_bringer (дум) | 9 | 4 | — | — | — | — | alt-cast, attack-modifier, autocast, charges, devoured-abilities | 8 |
| ursa (урса) | 5 | 3 | — | — | — | — | charges | 7 |
| spirit_breaker (бара) | 6 | 4 | — | — | — | — | — | 12 |
| gyrocopter (гирокоптер) | 6 | 4 | — | — | — | — | — | 8 |
| alchemist (алхимик) | 7 | 5 | — | — | — | — | charge-release, conditional, follow-up | 12 |
| invoker (инвокер) | 9 | 14 | — | — | — | invoker_emp, invoker_alacrity, invoker_chaos_meteor, invoker_sun_strike, invoker_forge_spirit, invoker_ice_wall, invoker_deafening_blast | conditional, invoke, orb-combination | 34 |
| silencer (сайленсер) | 5 | 4 | — | — | — | — | attack-modifier, autocast, charges | 11 |
| obsidian_destroyer (од) | 5 | 4 | — | — | — | — | attack-modifier, autocast | 9 |
| lycan (ликан) | 6 | 6 | — | — | — | lycan_summon_wolves_hamstring, lycan_summon_wolves_hightail | attack-modifier, autocast, conditional, multi-unit, unit-selection | 15 |
| brewmaster (брюмастер) | 5 | 11 | — | — | — | brewmaster_primal_split_cancel, brewmaster_primal_companion, brewmaster_earth_hurl_boulder, brewmaster_storm_dispel_magic, brewmaster_storm_cyclone, brewmaster_storm_wind_walk, brewmaster_fire_pull | conditional, follow-up, mode-switch, multi-unit, stance-cycle, unit-selection | 30 |
| shadow_demon (шадоу демон) | 7 | 6 | — | — | — | — | charges, follow-up | 14 |
| lone_druid (лон друид) | 5 | 8 | — | — | — | lone_druid_savage_roar_bear, lone_druid_spirit_bear_return, lone_druid_spirit_bear_summon_druid, lone_druid_spirit_bear_fetch | channel, multi-unit, unit-selection | 18 |
| chaos_knight (цк) | 6 | 5 | — | — | — | — | conditional, follow-up | 13 |
| meepo (мипо) | 7 | 6 | — | — | — | meepo_megameepo, meepo_megameepo_fling | alt-cast, clone-selection, conditional, follow-up, multi-unit | 18 |
| treant (трент) | 6 | 5 | — | — | — | — | attack-modifier, autocast, charges, conditional | 11 |
| ogre_magi (огр) | 7 | 5 | — | — | — | — | autocast, conditional | 14 |
| undying (андаинг) | 6 | 5 | — | — | — | — | attack-modifier, golem-form | 13 |
| rubick (рубик) | 9 | 5 | — | — | — | rubick_telekinesis_land_self | conditional, follow-up, stolen-abilities | 18 |
| disruptor (дизраптор) | 6 | 5 | — | — | — | — | charges, conditional | 20 |
| nyx_assassin (никс) | 7 | 6 | — | — | — | — | conditional, follow-up | 15 |
| naga_siren (нага) | 7 | 5 | — | — | — | — | channel, conditional, follow-up, song-cancel | 14 |
| keeper_of_the_light (котл) | 8 | 8 | — | — | — | keeper_of_the_light_recall | alt-cast, channel, charges, conditional, follow-up | 21 |
| wisp (висп) | 8 | 7 | — | — | — | — | conditional, follow-up, spirit-radius, tether | 20 |
| visage (визаж) | 7 | 7 | — | — | — | visage_summon_familiars_recall | alt-cast, multi-unit | 17 |
| slark (сларк) | 6 | 5 | — | — | — | — | attack-modifier, autocast, conditional | 14 |
| medusa (медуза) | 6 | 4 | — | — | — | — | toggle | 10 |
| troll_warlord (тролль) | 6 | 4 | — | — | — | — | mode-switch, weapon-stance, forms: ranged/melee | 11 |
| centaur (кентавр) | 7 | 5 | — | — | — | — | conditional | 12 |
| magnataur (магнус) | 6 | 5 | — | — | — | — | conditional | 19 |
| shredder (тимбер) | 7 | 6 | — | — | — | shredder_twisted_chakram | conditional, follow-up | 15 |
| bristleback (бристлбек) | 6 | 3 | — | — | — | — | autocast, conditional | 9 |
| tusk (таск) | 8 | 7 | — | — | — | — | attack-modifier, autocast, conditional, follow-up | 19 |
| skywrath_mage (скаймаг) | 5 | 4 | — | — | — | — | — | 14 |
| abaddon (абаддон) | 5 | 3 | — | — | — | — | charges | 6 |
| elder_titan (элдер титан) | 7 | 6 | — | — | — | elder_titan_echo_stomp_spirit | channel, conditional, follow-up, multi-unit, unit-selection | 12 |
| legion_commander (легионка) | 5 | 3 | — | — | — | — | — | 7 |
| techies (течис) | 8 | 7 | — | — | — | — | charges, conditional, follow-up, mine-management | 19 |
| ember_spirit (эмбер) | 0 | 5 | — | — | — | ember_spirit_searing_chains, ember_spirit_sleight_of_fist, ember_spirit_flame_guard, ember_spirit_fire_remnant, ember_spirit_activate_fire_remnant | charges, follow-up, remnant-management | 10 |
| earth_spirit (земеля) | 6 | 6 | — | — | — | — | charges, conditional, remnant-management | 13 |
| abyssal_underlord (андерлорд) | 5 | 3 | — | — | — | — | — | 6 |
| terrorblade (террорблейд) | 7 | 6 | — | — | — | — | conditional, metamorphosis | 15 |
| phoenix (феникс) | 9 | 8 | — | — | — | — | conditional, flight, follow-up, ray-control | 21 |
| oracle (оракл) | 7 | 5 | — | — | — | — | channel | 11 |
| winter_wyvern (виверна) | 5 | 4 | — | — | — | — | — | 11 |
| arc_warden (арк варден) | 5 | 4 | — | — | — | — | clone-selection, multi-unit | 9 |
| monkey_king (манки кинг) | 9 | 8 | — | — | — | — | channel, conditional, disguise, follow-up, tree-stance | 20 |
| dark_willow (дарк виллоу) | 6 | 5 | — | — | — | — | — | 10 |
| pangolier (пангольер) | 8 | 6 | — | — | — | — | conditional, follow-up, rolling-form | 17 |
| grimstroke (гримстроук) | 6 | 6 | — | — | — | grimstroke_return | alt-cast, conditional | 13 |
| hoodwink (худвинк) | 8 | 7 | — | — | — | — | alt-cast, charge-release, charges, conditional, follow-up | 20 |
| void_spirit (войд спирит) | 5 | 4 | — | — | — | — | charges | 8 |
| snapfire (снэпфаер) | 7 | 6 | — | — | — | — | charges, conditional, follow-up, swallow-release | 19 |
| mars (марс) | 5 | 4 | — | — | — | — | toggle | 11 |
| ringmaster (рингмастер) | 7 | 12 | — | — | — | ringmaster_funhouse_mirror, ringmaster_whoopee_cushion, ringmaster_strongman_tonic, ringmaster_summon_unicycle, ringmaster_weighted_pie, ringmaster_crystal_ball | channel, charges, conditional, follow-up, random-souvenir, souvenir | 33 |
| dawnbreaker (донбрейкер) | 7 | 4 | — | — | — | — | channel, conditional, follow-up | 9 |
| marci (марси) | 5 | 5 | — | — | — | — | alt-cast | 11 |
| primal_beast (праймал бист) | 7 | 6 | — | — | — | — | channel, charge-release, conditional, follow-up | 15 |
| muerta (муэрта) | 6 | 7 | — | — | — | muerta_ofrenda, muerta_ofrenda_destroy | follow-up, toggle | 17 |
| kez (кез) | 8 | 10 | — | — | — | kez_ravens_veil, kez_shodo_sai_parry_cancel | attack-modifier, conditional, follow-up, linked-cooldowns, mode-switch, parry, weapon-stance, forms: katana/sai | 34 |
| bex (бекс) | 8 | 8 | — | — | — | bex_tendril_strike | conditional, follow-up, summon-management, unit-selection | 22 |
| largo (ларго) | 7 | 7 | — | — | — | largo_song_good_vibrations | charges, conditional, mode-switch, rhythm, rhythm-song, song-mode, forms: normal/songs | 22 |

## Пассивные, скрытые и innate записи вне профиля

- antimage: antimage_mana_break, antimage_persectur
- axe: axe_counter_helix, axe_one_man_army
- bane: bane_ichor_of_nyctasha
- bloodseeker: bloodseeker_thirst, bloodseeker_sanguivore
- crystal_maiden: crystal_maiden_brilliance_aura, crystal_maiden_glacial_guard
- drow_ranger: drow_ranger_trueshot, drow_ranger_marksmanship
- earthshaker: earthshaker_aftershock, earthshaker_slugger
- juggernaut: juggernaut_blade_dance, juggernaut_bladeform
- morphling: morphling_ebb_and_flow
- nevermore: nevermore_dark_lord, nevermore_necromastery
- phantom_lancer: phantom_lancer_illusory_armaments, phantom_lancer_juxtapose
- puck: puck_puckish
- pudge: pudge_innate_graft_flesh
- razor: razor_storm_surge, razor_unstable_current
- sand_king: sandking_caustic_finale
- storm_spirit: storm_spirit_overload, storm_spirit_galvanized
- sven: sven_great_cleave, sven_wrath_of_god
- tiny: tiny_insurmountable, tiny_grow
- vengefulspirit: vengefulspirit_command_aura, vengefulspirit_retribution
- windrunner: windrunner_tailwind
- zuus: zuus_static_field
- kunkka: kunkka_admirals_rum
- lina: lina_fiery_soul, lina_slow_burn
- lion: lion_to_hell_and_back
- shadow_shaman: shadow_shaman_fowl_play
- slardar: slardar_bash, slardar_seaborn_sentinel
- tidehunter: tidehunter_leviathans_catch
- witch_doctor: witch_doctor_gris_gris
- riki: riki_innate_backstab, riki_backstab
- enigma: enigma_event_horizon
- tinker: tinker_eureka
- sniper: sniper_headshot, sniper_keen_scope
- necrolyte: necrolyte_heartstopper_aura, necrolyte_sadist
- warlock: warlock_eldritch_summoning
- beastmaster: beastmaster_inner_beast
- queenofpain: queenofpain_succubus
- venomancer: venomancer_poison_sting
- faceless_void: faceless_void_time_lock, faceless_void_distortion_field
- skeleton_king: skeleton_king_mortal_strike, skeleton_king_vampiric_spirit
- death_prophet: death_prophet_witchcraft
- phantom_assassin: phantom_assassin_immaterial, phantom_assassin_coup_de_grace
- pugna: pugna_oblivion_savant
- templar_assassin: templar_assassin_psi_blades, templar_assassin_inner_peace
- viper: viper_corrosive_skin, viper_predator
- luna: luna_moon_glaive, luna_lunar_blessing
- dragon_knight: dragon_knight_wyrms_wrath, dragon_knight_dragon_blood
- dazzle: dazzle_innate_weave
- rattletrap: rattletrap_armor_power
- leshrac: leshrac_defilement
- furion: furion_curse_of_the_forest, furion_spirit_of_the_forest
- life_stealer: life_stealer_feast, life_stealer_ghoul_frenzy
- dark_seer: dark_seer_normal_punch, dark_seer_aggrandize
- clinkz: clinkz_infernal_shred
- omniknight: omniknight_degen_aura
- enchantress: enchantress_untouchable, enchantress_rabblerouser
- huskar: huskar_berserkers_blood, huskar_blood_magic
- night_stalker: night_stalker_midnight_feast, night_stalker_hunter_in_the_night
- broodmother: broodmother_incapacitating_bite, broodmother_spiders_milk
- bounty_hunter: bounty_hunter_big_game_hunter
- weaver: weaver_threads_of_fate
- jakiro: jakiro_double_trouble
- batrider: batrider_sticky_napalm_application_damage, batrider_smoldering_resin
- spectre: spectre_dispersion, spectre_desolate
- ancient_apparition: ancient_apparition_bone_chill
- doom_bringer: doom_bringer_empty1, doom_bringer_empty2, doom_bringer_lvl_pain, giant_wolf_intimidate, radigull_eggstremism
- ursa: ursa_fury_swipes, ursa_maul
- spirit_breaker: spirit_breaker_greater_bash, spirit_breaker_bull_rush
- gyrocopter: gyrocopter_afterburner, gyrocopter_side_gunner_spawn_ability
- alchemist: alchemist_corrosive_weaponry, alchemist_goblins_greed
- invoker: invoker_empty1, invoker_empty2
- silencer: silencer_brain_drain
- obsidian_destroyer: obsidian_destroyer_equilibrium
- lycan: lycan_feral_impulse, lycan_pack_hunter
- brewmaster: brewmaster_liquid_courage
- shadow_demon: shadow_demon_menace
- lone_druid: lone_druid_spirit_link
- chaos_knight: chaos_knight_chaos_strike
- meepo: meepo_ransack, meepo_geomancy, meepo_divided_we_stand
- treant: treant_natures_guise
- ogre_magi: ogre_magi_dumb_luck, ogre_magi_multicast
- undying: undying_ceaseless_dirge
- rubick: rubick_arcane_supremacy, rubick_empty1, rubick_empty2, rubick_hidden1, rubick_hidden2
- disruptor: disruptor_electromagnetic_repulsion
- nyx_assassin: nyx_assassin_scarab_metabolism
- naga_siren: naga_siren_rip_tide, naga_siren_eelskin
- keeper_of_the_light: keeper_of_the_light_bright_speed
- wisp: wisp_equilibrium
- visage: visage_gravekeepers_cloak
- slark: slark_essence_shift
- medusa: medusa_cold_blooded, medusa_mana_shield
- troll_warlord: troll_warlord_fervor, troll_warlord_berserkers_rage
- centaur: centaur_return, centaur_horsepower
- magnataur: magnataur_solid_core
- shredder: shredder_reactive_armor, shredder_exposure_therapy
- bristleback: bristleback_bristleback, bristleback_warpath, bristleback_prickly
- tusk: tusk_bitter_chill
- skywrath_mage: skywrath_mage_shield_of_the_scion
- abaddon: abaddon_frostmourne, abaddon_withering_mist
- elder_titan: elder_titan_natural_order, elder_titan_momentum
- legion_commander: legion_commander_moment_of_courage, legion_commander_outfight_them
- techies: techies_mutually_assured_destruction
- abyssal_underlord: abyssal_underlord_atrophy_aura, abyssal_underlord_raid_boss
- terrorblade: terrorblade_dark_unity
- phoenix: phoenix_dying_light
- oracle: oracle_diviners_deck, oracle_prognosticate
- winter_wyvern: winter_wyvern_eldwurms_edda
- arc_warden: arc_warden_runic_infusion
- monkey_king: monkey_king_jingu_mastery
- dark_willow: dark_willow_pixie_dust
- pangolier: pangolier_lucky_shot, pangolier_fortune_favors_the_bold
- grimstroke: grimstroke_ink_trail
- hoodwink: hoodwink_mistwoods_wayfarer
- void_spirit: void_spirit_intrinsic_edge
- snapfire: snapfire_boomstick
- mars: mars_dauntless
- ringmaster: ringmaster_empty_souvenir
- dawnbreaker: dawnbreaker_luminosity, dawnbreaker_break_of_dawn, dawnbreaker_land
- primal_beast: primal_beast_colossal
- muerta: muerta_supernatural
- bex: bex_madness
- largo: largo_encore

