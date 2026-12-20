# Аудит профилей героев Voice Invoker на патч 7.42a (19.12.2026)

Проверка выполнена по двум независимым срезам данных:
- **Valve**: SteamTracking/GameTracking-Dota2 @ `a8e2e7c15dde7469cdb35a8440b36f402cc32590` (сборка 7045, 19.12.2026) — файлы `game/dota/pak01_dir/scripts/npc/heroes/npc_dota_hero_*.txt`, реальные слоты `Ability1..Ability9` и поведение способностей из `AbilityDefinitions`.
- **OpenDota**: odota/dotaconstants @ `f39638469a9ef3fef03222ba9dda32153924ca05` (10.10.0, 10.12.2026) — `build/hero_abilities.json`.

## Итог

| Проверка | Значение |
| --- | --- |
| Героев в профилях | 128 (включая Bex & Bogg, `npc_dota_hero_bex`, HeroID 150, добавлен 09.12.2026) |
| Файлов Valve получено и разобрано | 128/128, пустых слотов нет |
| Слотов `Ability1..Ability9` у Valve | 786 |
| Записей геройских способностей в профилях | 645 (+ 20 нейтральных для Doom) |
| Активных слотов Valve, отсутствующих в профиле | **0** |
| Активных способностей OpenDota, отсутствующих в профиле | **0** |
| Пассивных/скрытых/innate слотов Valve вне профиля | 187 (по 1–3 на героя; намеренно: `antimage_mana_break`, `pudge_innate_graft_flesh`, `axe_counter_helix` и т. п.) |
| Записей профиля вне слотов Valve | 46 |
| Записей профиля, отсутствующих в OpenDota | 35 — все помечены `supplemental` |
| Устаревшие/удалённые активные способности в профилях | не найдены |

## Подтверждённые исправления и особые случаи

- **Pudge Eject** удалён Valve: в файле `npc_dota_hero_pudge.txt` он остался только в `AbilityDefinitions`, но отсутствует в слотах `Ability1..Ability9`; из профиля исключён, тест закреплён. Алиасы «выплюнь союзника»/«выкинь союзника» перенесены на Snapfire `snapfire_spit_creep`.
- **Bex & Bogg**: 8 слотов Valve и 8 записей профиля; `bex_tendril_strike` помечен `supplemental` (не слот, вне OpenDota).
- **Kez**: формы `katana`/`sai` (`formGroup`), 8 слотов Valve, 10 записей профиля; вне слотов — `kez_ravens_veil` и `kez_shodo_sai_parry_cancel` (есть в OpenDota, разрешаются только по живому ID).
- **Largo**: формы `normal`/`songs`; `largo_song_good_vibrations` — вне слотов Valve (есть в OpenDota).
- **Invoker**: 9 слотов Valve (сферы, Invoke, пустые/innate), 7 заклинаний (`invoker_emp`, `invoker_alacrity`, `invoker_chaos_meteor`, `invoker_sun_strike`, `invoker_forge_spirit`, `invoker_ice_wall`, `invoker_deafening_blast`) вне слотов — исполняются штатным Invoke-путём.
- **Troll Warlord**: формы `ranged`/`melee`.
- **35 `supplemental`-под-способностей** (фазы/условные: Brewmaster, Lone Druid, Meepo, Ringmaster, Rubick, Lycan, Grimstroke, Visage, Keeper of the Light и др.) — единственные записи, которых нет в OpenDota; удалённых активных способностей среди них нет.

## Патч 7.42 и отдельные бинды

В 7.42 Valve развела бинды заклинаний Invoker, песен Largo и способностей сай Kez. Профили не выводят клавишу или способность из индекса слота GSI: способность выбирается только по живому ID из GSI и однозначной форме (`formGroup`); при конфликте форм состояние `unknown` и фразы отключаются до однозначного пакета. Отдельные бинды не требуют изменений каталога, но физические привязки всё равно проверяются в игре.

## Что статически не проверяется (нужна живая телеметрия)

- Реальные GSI-пакеты состояний форм и юнитов (Kez, Largo, Troll, Brewmaster, Meepo, Lone Druid, Arc Warden, Ringmaster; Rubick/Morphling/Doom с украденными/приобретёнными ID).
- Физические привязки клавиш и отдельные бинды 7.42, окна/выбор/кулдауны.
- Акустическая точность фраз и OOV-токены (`docs/HERO_PROFILE_V3_OOV.txt`, 50 токенов для следующей перекомпиляции V3).
- Не-Invoker маршруты отправляют ввод только при свежем GSI, совпадении героя и подтверждённом состоянии; при неоднозначности команда отклоняется.

## Артефакты

- [Таблица покрытия по всем 128 героям](HERO_COVERAGE_7.42a.ru.md)
- [CSV для отслеживания покрытия](hero-coverage-7.42a.csv)
- Скрипт повторной сверки: `scripts/audit-hero-slots.mjs` (Node 22+, доступ к raw.githubusercontent.com; SHA-источники зафиксированы по умолчанию и переопределяются `VALVE_REF`/`DOTACONSTANTS_REF`).
