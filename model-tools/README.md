# Invoker V2 и Vosk Dota RU V3

Расширенная русская модель на основе vosk-model-small-ru-0.22. Сборка: Kaldi 5.5.1172, OpenFst 1.8.4, OpenGRM 1.3.17, Phonetisaurus 0.3.0. Изменены динамические графы распознавания; акустическая модель и исходный словарь сохранены. Добавлены [44 проверенные фонетические записи](reviewed-stress-additions.dic). Это не переобучение акустической модели.

## Получение модели

Installer уже содержит проверенные V2 и V3. Для ручного восстановления или работы с исходниками скачай:

- V2: [архив GitHub](https://github.com/LuwnFM/Voice-invoker/releases/download/v1.1.0-rc.6/vosk-model-small-ru-invoker.tar.gz) или [Google Drive](https://drive.google.com/file/d/1inyLlShd7d6Lql1MosCWKGdnPUvmKXZD/view), положи без распаковки в `model/vosk-model-small-ru-invoker.tar.gz`. Размер и SHA-256 — в [manifest](../model-manifest.json).
- V3: [архив GitHub](https://github.com/LuwnFM/Voice-invoker/releases/download/v3-model/vosk-model-small-ru-dota-v3.tar.gz), положи без распаковки в `model/vosk-model-small-ru-dota-v3.tar.gz`. Размер и SHA-256 — в [manifest V3](../model-manifest-v3.json). V3 содержит все русские фразы профилей героев; сборка: [Vosk V3 full](https://github.com/LuwnFM/Voice-invoker-but-rusty/actions/runs/50564702097).

Архив исходников GitHub не содержит бинарные модели.

## Разработка

При повторной сборке сохраняй исходный текст Vosk и 81 исходную команду вместе с дополнительными командами из extra.txt. [Инструкция по адаптации Vosk](https://alphacephei.com/vosk/lm). CI проверяет загрузку V2 в Electron и аудиопоток с имитацией микрофона; реальное произношение и качество распознавания проверяются отдельно.
