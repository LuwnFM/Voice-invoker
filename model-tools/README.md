# Invoker V2

Расширенная русская модель на основе vosk-model-small-ru-0.22. Сборка: Kaldi 5.5.1172, OpenFst 1.8.4, OpenGRM 1.3.17, Phonetisaurus 0.3.0. Изменены динамические графы распознавания; акустическая модель и исходный словарь сохранены. Добавлены [44 проверенные фонетические записи](reviewed-stress-additions.dic). Это не переобучение акустической модели.

## Получение модели

Installer уже содержит проверенную V2. Для ручного восстановления или работы с исходниками скачай [архив GitHub](https://github.com/LuwnFM/Voice-invoker/releases/download/v1.1.0-rc.6/vosk-model-small-ru-invoker.tar.gz) или [Google Drive](https://drive.google.com/file/d/1inyLlShd7d6Lql1MosCWKGdnPUvmKXZD/view) и положи без распаковки в `model/vosk-model-small-ru-invoker.tar.gz`. Размер и SHA-256 должны соответствовать [manifest](../model-manifest.json). Архив исходников GitHub не содержит бинарную модель.

## Разработка

При повторной сборке сохраняй исходный текст Vosk и 81 исходную команду вместе с дополнительными командами из extra.txt. [Инструкция по адаптации Vosk](https://alphacephei.com/vosk/lm). CI проверяет загрузку V2 в Electron и аудиопоток с имитацией микрофона; реальное произношение и качество распознавания проверяются отдельно.
