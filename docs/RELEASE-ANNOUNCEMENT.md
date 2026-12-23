# PilotTune v0.1.0-alpha announcement drafts

Short, honest drafts for FPV communities. Replace nothing with unverified claims: every statement below reflects the `v0.1.0-alpha` build.

Live site: https://mishabuilds.github.io/PilotTune/

## EN (Reddit / Discord)

**PilotTune v0.1.0-alpha: local-first Betaflight tuning that shows its evidence**

I built PilotTune, a browser-only tuning workbench for Betaflight. It reads your `diff all` backup and Blackbox log (or stick capture for TinyWhoops), then proposes changes with old value, new value, reason, confidence, and risk, plus a rollback block. Nothing uploads: no backend, account, telemetry, or LLM.

Try it at https://mishabuilds.github.io/PilotTune/ (two one-click demos, no files needed).

What already works:
- Full Loop: backup gate, streaming `.bbl`/`.bfl` parse, manual maneuver labels, FFT, step response, pilot metrics, mechanical health, gated CLI plan.
- Stick-First / Whoop: backup audit, Gamepad/WebHID capture with honest poll vs update rates, symptom questionnaire, safe deltas.
- BF 4.5.x, 2025.12.x, and 2026.12.x+ version gate; unknown versions rejected.

Honest status:
- Alpha. There is no FC write path: you copy the CLI block and paste it yourself.
- Binary decoding is verified on synthetic fixtures. Four real BF 4.5.2 logs parse with zero terminal errors.
- I still need real logs for BF 2025.12 / 2026.12 and TinyWhoop builds.

If you have one, please send an anonymized report through the `real_log_report.yml` issue template: firmware version, what went wrong, and only sanitized header/excerpt details. Never post an unanonymized log or GPS/craft identifiers.

## RU (Telegram-чаты)

**PilotTune v0.1.0-alpha: локальный тюнинг Betaflight с объяснением каждого шага**

Сделал PilotTune — браузерный тюнинг-воркбенч для Betaflight. Он читает `diff all` бэкап и Blackbox-лог (или стик-захват для ктоупов), а затем предлагает изменения со старым значением, новым, причиной, уверенностью и риском, плюс блок отката. Ничего не уходит в сеть: без бэкенда, аккаунта, телеметрии и LLM.

Попробовать: https://mishabuilds.github.io/PilotTune/ (два демо в один клик, файлы не нужны).

Что уже работает:
- Full Loop: гейт бэкапа, потоковый разбор `.bbl`/`.bfl`, ручные метки манёвров, FFT, step response, метрики пилота, проверка механики, гейтнутый CLI-план.
- Stick-First / Whoop: аудит бэкапа, захват с Gamepad/WebHID с честными частотами опроса и обновлений, опросник симптомов, безопасные дельты.
- Версионный гейт BF 4.5.x, 2025.12.x и 2026.12.x+; неизвестные версии отклоняются.

Честно о статусе:
- Альфа. Записи в FC нет: CLI-блок копируешь и вставляешь сам.
- Бинарный декодер проверен на синтетических фикстурах. Четыре реальных лога BF 4.5.2 разобраны без терминальных ошибок.
- Не хватает реальных логов BF 2025.12 / 2026.12 и ктоупов.

Если такой есть — пришлите анонимизированный отчёт через шаблон issue `real_log_report.yml`: версия прошивки, что пошло не так и только санитизированные строки заголовка/фрагменты. Не публикуйте неанонимизированный лог, GPS и идентификаторы борта.
