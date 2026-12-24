# PilotTune v0.2.0-alpha announcement drafts

Short, honest posts for FPV communities. Every claim below reflects the `v0.2.0-alpha` build (2026-12-24).

Live site: https://mishabuilds.github.io/PilotTune/

License: Apache-2.0. Free and open-source. Runs entirely in the browser: no backend, no account, no login, no telemetry, no external calls.

## EN — Reddit / Discord (r/fpv)

**PilotTune v0.2.0-alpha: offline Betaflight tuning workbench in the browser (Apache-2.0)**

I built PilotTune, a free open-source tuning workbench that runs 100% offline in your browser. No backend, no account, no login, no upload. Load a `diff all` backup and a Blackbox log (or a stick capture for TinyWhoops), review explainable changes, and copy a CLI plan with a rollback block. PilotTune never writes to the FC by itself.

Try it: https://mishabuilds.github.io/PilotTune/

What is in this release:
- **Blackbox Full Loop**: `.bbl` / `.bfl` streaming parser, firmware version gate, manual maneuver labels, FFT and step response, mechanical health check, power/battery-sag diagnostics, gated CLI plan with rollback.
- **Real-log check**: binary `.bbl` parses with 0 errors on 4 real Betaflight 4.5.2 logs. That is still a small sample and only 4.5.2.
- **Migration wizard**: BF 4.5 ↔ 2025.12 / 2026.12+ `diff all`, profile-aware D-term value moves that protect `d_min = 0` / active D, confirmed renames, manual-review flags, and a commented CLI script with no automatic `save`.
- **1S TinyWhoop Stick-First**: works without a Blackbox log. Seven-item backup audit, Gamepad/WebHID stick capture with measured poll vs unique-update rates, symptom questionnaire, safe deltas, and 1S preset references.
- **2D Stick Trainer**: six clean-room drills on a Mode 2 canvas HUD. No VelociDrone or other simulator needed.
- **Field Conductor**: offline voice/beep coach for the 8-maneuver test pack. Beeps work without any TTS voice; pocket checklist is copyable.
- **Rates and throttle views**: Actual Rates + throttle curve previews with an MDI heatmap.
- **Fleet Wear tracking**: local IndexedDB fleet history, compact FFT snapshots, and a wear/noise comparison with a named 6 dB warning threshold.
- **EN / RU interface**, shareable Team Config Card (PNG + compact `#share=` link), and offline reload via service worker `pilottune-shell-v6`.

Honest status and what I still need:
- **WebSerial (Connect FC) is experimental and mock-tested only.** It has never been validated on a real flight controller. The default path stays manual: copy the CLI, paste it yourself.
- **No real BF 2025.12 / 2026.12+ or TinyWhoop logs have been validated yet.**
- **WebHID and measured Gamepad rates** are not validated on real hardware.
- `Roll+Yaw` camera transform and raw-to-standard scales (`V-7`, `V-8`) remain `[VERIFY]`.

If you fly BF 2025.12 / 2026.12+, a TinyWhoop, or want to test WebSerial / WebHID, please try it and send an **anonymous** report through the `real_log_report.yml` issue template: firmware version, what happened, and only sanitized header/details. Never post GPS/home coordinates, craft names, IDs, or an unanonymized log.

## EN — r/TinyWhoop

**PilotTune v0.2.0-alpha: no-Blackbox tuning helper for 1S TinyWhoops**

TinyWhoops often have no usable Blackbox log, so PilotTune added a **Stick-First** path that needs none. Load a BF 4.5 `diff all`, capture sticks with a Gamepad or WebHID (or import a JSON capture), answer a short symptom form, and get safe changes plus 1S LiHV/LiPo and 65/75/85 mm preset references. All rates are measured, and low-rate captures are shown honestly (tremor disabled, CMV degraded). There is also an offline beep/voice Field Conductor, a 2D stick trainer, and a Fleet Wear page for tracking noise over time.

Free, open-source (Apache-2.0), works offline in the browser: https://mishabuilds.github.io/PilotTune/

What I need from whoop pilots: real BF 2025.12 / 2026.12+ or 1S TinyWhoop logs (sanitized) and real WebHID/Gamepad rate reports via `real_log_report.yml`. WebSerial is mock-tested only; manual CLI copy stays the default. Never share GPS/home coordinates, craft IDs, or an unanonymized log.

## EN — Discord short post

**PilotTune v0.2.0-alpha** — free, Apache-2.0, offline browser tuning workbench for Betaflight. No backend, account, or login.

https://mishabuilds.github.io/PilotTune/

- Full Loop: `.bbl`/`.bfl`, FFT, step response, health, power sag, gated CLI plan + rollback
- Migration BF 4.5 ↔ 2025.12/2026.12+ with `d_min = 0` protection
- 1S TinyWhoop Stick-First (no Blackbox), Stick Trainer, offline Field Conductor
- Actual Rates + Throttle + MDI heatmap, Fleet Wear tracking, EN/RU, PNG config card
- 4 real BF 4.5.2 logs parse with 0 errors

Honest limits: WebSerial is experimental and mock-only; real 2025.12/2026.12, TinyWhoop, WebHID and hardware validation still pending. If you can test, send a sanitized report through `real_log_report.yml` (no GPS/IDs/raw logs).

## RU — Telegram FPV-чаты

**PilotTune v0.2.0-alpha: офлайн-стенд настройки Betaflight в браузере (Apache-2.0)**

Сделал PilotTune — бесплатный open-source стенд настройки, который полностью работает офлайн в браузере. Без бэкенда, аккаунта, логина и загрузки файлов на сервер. Загрузите `diff all` и Blackbox-лог (или захват стиков для TinyWhoop), посмотрите понятные изменения и скопируйте CLI-план с блоком отката. Сам в FC PilotTune ничего не пишет.

Попробовать: https://mishabuilds.github.io/PilotTune/

Что есть в релизе:
- **Blackbox Full Loop**: потоковый разбор `.bbl` / `.bfl`, проверка версии прошивки, ручные метки манёвров, FFT и отклик на ступеньку, проверка механики, диагностика просадки питания, CLI-план с откатом.
- **Реальные логи**: бинарный `.bbl` разбирается с 0 ошибок на 4 реальных логах Betaflight 4.5.2. Выборка пока маленькая и только 4.5.2.
- **Мастер миграции**: `diff all` BF 4.5 ↔ 2025.12 / 2026.12+ с переносом значений D-term по профилям, защитой `d_min = 0` / активного D, подтверждёнными переименованиями, флагами ручной проверки и закомментированным CLI-скриптом без автоматического `save`.
- **1S TinyWhoop Stick-First**: режим без Blackbox. Аудит бэкапа из 7 пунктов, захват стиков через Gamepad/WebHID с измеренными частотами опроса и уникальных обновлений, опросник симптомов, безопасные дельты и справочные пресеты 1S.
- **2D-тренажёр стиков**: шесть упражнений на холсте Mode 2. VelociDrone и другой симулятор не нужны.
- **Field Conductor**: офлайн-дирижёр тест-пака голосом и бипами. Бипы работают без голосов TTS; карманный чек-лист можно скопировать.
- **Графики**: Actual Rates + кривая газа + тепловая карта MDI.
- **Fleet Wear**: локальная история флота в IndexedDB, компактные снимки FFT и сравнение износа/шума с порогом предупреждения 6 дБ.
- **Интерфейс EN / RU**, PNG-карточка конфигурации команды (плюс короткая `#share=` ссылка) и офлайн-перезагрузка через service worker `pilottune-shell-v6`.

Честно о статусе и что нужно протестировать:
- **WebSerial (Connect FC) — экспериментальный и проверен только на моках.** На реальном полётнике не проверялся. Основной путь остаётся ручным: скопировать CLI и вставить самому.
- **Реальных логов BF 2025.12 / 2026.12+ и TinyWhoop пока нет.**
- **WebHID и реальные частоты Gamepad** на железе не проверены.
- Преобразование камеры `Roll+Yaw` и масштабы сырых величин (`V-7`, `V-8`) по-прежнему `[VERIFY]`.

Если летаете на BF 2025.12 / 2026.12+, TinyWhoop или готовы проверить WebSerial / WebHID — попробуйте и пришлите **анонимный** отчёт через шаблон issue `real_log_report.yml`: версия прошивки, что произошло и только обезличенные детали заголовка. Не публикуйте GPS/домашние координаты, имена бортов, ID и неанонимизированные логи.
