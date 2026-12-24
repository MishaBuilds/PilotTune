/**
 * Russian messages. Typed as `Messages` (every key of the English source),
 * so a missing key fails the TypeScript build.
 */
import type { Messages } from './en';

export const ru: Messages = {
  'app.home': 'Главная PilotTune',
  'app.skipToContent': 'Перейти к содержимому',
  'app.mode': 'Режим',
  'app.modeFullLoop': 'Полный цикл',
  'app.modeStickFirst': 'Stick-First (Whoop)',
  'app.exportSession': 'Экспорт сессии',
  'app.importProject': 'Импорт проекта',
  'app.eyebrow': 'Локальный стенд настройки FPV',
  'app.title': 'Настраивай то, на чём реально летаешь.',
  'app.lede':
    'Файлы остаются на этом устройстве. Без аккаунта, загрузки и сервера. У каждого предложенного изменения есть обоснование, а блок отката возвращает точные старые значения.',
  'app.importRejected': 'Импорт отклонён: {message} Текущее состояние не изменено.',
  'app.importedProject':
    'Импортирован проект с сессиями: {count} (schemaVersion {schema}). Рабочее состояние выше не изменено; импортированный файл проверен как доказательство только для чтения.',
  'app.cameraOverride': 'Переопределить угол камеры',
  'app.cameraAngle': 'Угол камеры (град, 0 допустим; значение из бэкапа: {value})',
  'app.cameraAbsent': 'отсутствует',
  'app.cameraPlaceholder': 'взять из бэкапа',
  'app.footerLicense': 'Apache-2.0',
  'app.footerBrowser': 'Работает в браузере',
  'app.footerCleanRoom': 'Чистая реализация (clean-room)',
  'app.language': 'Язык интерфейса',
  'app.languageToRu': 'Переключить язык интерфейса на русский',
  'app.languageToEn': 'Переключить язык интерфейса на английский',
  'app.share': 'Поделиться',

  'nav.aria': 'Основные разделы',
  'nav.start': 'Старт',
  'nav.tune': 'Тюн',
  'nav.lab': 'Лаборатория',
  'nav.tools': 'Инструменты',
  'nav.startShort': 'Старт',
  'nav.tuneShort': 'Тюн',
  'nav.labShort': 'Лаб',
  'nav.toolsShort': 'Утилиты',

  'start.badge': '100% офлайн · open-source',
  'start.gateTitle': 'Гейты безопасности',
  'start.gateLede': 'Каждая рекомендация на запись сначала проходит эти проверки.',
  'start.gateBackup': 'Бэкап diff all с проверкой версии',
  'start.gateBackupNote': 'Гейт версии прошивки до любого сопоставления ключей.',
  'start.gateSession': 'Одна сессия',
  'start.gateSessionNote': 'Имя борта, дата сборки и git hash должны совпасть с логом.',
  'start.gateHealth': 'Механическое здоровье',
  'start.gateHealthNote': 'Вибрации, клиппинг и моторы — до агрессивной настройки.',
  'start.gateCli': 'Проверенный CLI-план',
  'start.gateCliNote': 'Выбранные изменения плюс точный блок отката.',
  'start.fullLoopTag': 'Полный цикл · 5" / Blackbox',
  'start.fullLoopTitle': 'Настройка по логу полёта',
  'start.fullLoopBody':
    'Загрузите .bbl лог и подходящий diff all: FFT, проверка механики, метрики пилота и безопасный CLI-план с откатом.',
  'start.fullLoopPoint1': 'Проверка diff all на одну сессию до любых советов',
  'start.fullLoopPoint2': 'FFT, фильтры, просадка питания, метрики пилота и здоровье',
  'start.fullLoopPoint3': 'Копирование выбранных CLI-изменений и точного отката',
  'start.openFullLoop': 'Открыть «Полный цикл»',
  'start.tryRaceDemo': 'Демо 5" Race',
  'start.stickTag': 'Stick-First · TinyWhoop',
  'start.stickTitle': 'Настройка без Blackbox',
  'start.stickBody':
    'Проверьте diff all, запишите или импортируйте стики, заполните короткий опросник и получите безопасные дельты 1S и пресеты.',
  'start.stickPoint1': 'Аудит бэкапа из семи пунктов без подстановки умолчаний',
  'start.stickPoint2': 'Измеренная частота стиков и честные предупреждения о низкой частоте',
  'start.stickPoint3': 'Только безопасные рекомендации плюс подсказки пресетов 1S',
  'start.openStickFirst': 'Открыть Stick-First',
  'start.tryWhoopDemo': 'Демо 1S Whoop',
  'start.quickMigrationTitle': 'Миграция BF 4.5 → 2026.12',
  'start.quickMigrationBody': 'Перенос D-term по профилям',
  'start.quickTrainerTitle': 'Тренажёр стиков',
  'start.quickTrainerBody': 'Шесть упражнений на 2D-холсте Mode 2',
  'start.quickConductorTitle': 'Дирижёр тест-пака',
  'start.quickConductorBody': 'Офлайн-тренер голосом и бипами',
  'start.fleetWearDemo': 'Демо износа флота',

  'tune.eyebrow': 'Пошаговый стенд',
  'tune.title': 'Пошаговая настройка',
  'tune.lede': 'Ввод, доказательства, затем проверенный CLI-план. Одна задача за раз.',
  'tune.modeAria': 'Режим настройки',
  'tune.step1': '1. Ввод',
  'tune.step2': '2. Анализ',
  'tune.step3': '3. План и CLI',
  'tune.step1Title': 'Загрузите исходные данные',
  'tune.step1Lede':
    'Начните с diff all, прошедшего проверку версии, затем добавьте данные полёта для выбранного режима.',
  'tune.step2Title': 'Изучите доказательства',
  'tune.step2Lede':
    'Один вид анализа за раз. Подтверждайте метки манёвров, прежде чем опираться на группы.',
  'tune.step3Title': 'Проверьте план',
  'tune.step3Lede':
    'Отметьте только понятные рекомендации, затем скопируйте CLI и блок отката.',
  'tune.continue': 'Продолжить',
  'tune.back': 'Назад',
  'tune.next': 'Далее',
  'tune.statusClass': 'Класс борта',
  'tune.statusFirmware': 'Прошивка',
  'tune.statusDiff': 'Совпадение diff',
  'tune.statusHealth': 'Здоровье',
  'tune.statusMissing': 'не загружено',
  'tune.tabsAria': 'Виды анализа',
  'tune.tabSegments': 'Сегменты',
  'tune.tabFft': 'FFT и фильтры',
  'tune.tabPower': 'Питание',
  'tune.tabPilot': 'Пилот и кривые',
  'tune.kpiHealth': 'Здоровье',
  'tune.kpiHealthSub': 'Допуск агрессивной настройки',
  'tune.kpiRate': 'Частота RX / захвата',
  'tune.kpiRateSub': 'Измеренная эффективная частота',
  'tune.kpiPower': 'Мин. банка',
  'tune.kpiPowerSub': 'Доказательства просадки',
  'tune.kpiPilot': 'MDI пилота',
  'tune.kpiPilotSub': 'Распределение стиков в среднем диапазоне',
  'tune.noData': 'пока нет данных',
  'tune.analysisRunning': 'Анализ выполняется в Worker…',
  'tune.analysisFailed':
    'Анализ не удался в DSP worker: {message}. Импортируйте лог заново и повторите.',
  'tune.stickOnlySegments':
    'Сегменты относятся к логу Blackbox. Stick-First использует весь захват для метрик.',
  'tune.fftUnavailable':
    'FFT и фильтры требуют разобранный лог Blackbox и подтверждённые сегменты; захват стиков не заменяет гироскоп.',
  'tune.openPower': 'Открыть питание',
  'tune.openPilot': 'Открыть пилота и кривые',
  'tune.technicalDetails': 'Технические детали',

  'lab.eyebrow': 'Изучение и калибровка',
  'lab.title': 'Лаборатория',
  'lab.lede': 'Кривые, контроль стиков, перенос rates и справочники питания в одном месте.',
  'lab.tabsAria': 'Инструменты лаборатории',
  'lab.tabRates': 'Rates и кривые',
  'lab.tabTrainer': 'Тренажёр стиков',
  'lab.tabDna': 'Pilot DNA',
  'lab.tabPower': 'Питание',

  'tools.eyebrow': 'Утилиты и поле',
  'tools.title': 'Инструменты',
  'tools.lede': 'Миграция, полевой тренер, локальная история флота и опциональная экспериментальная связь с FC.',
  'tools.tabsAria': 'Разделы инструментов',
  'tools.tabMigration': 'Миграция',
  'tools.tabConductor': 'Дирижёр тест-пака',
  'tools.tabFleet': 'Флот',
  'tools.tabFc': 'Подключение FC',
  'tools.sessionTitle': 'Файл сессии',

  'common.technicalDetails': 'Технические детали',
  'common.close': 'Закрыть',
  'share.closeAria': 'Закрыть карточку конфигурации',

  'technical.intro':
    'Открытые пункты проверки и сырая диагностика не мешают основному сценарию. Ничего не удалено безвозвратно.',
  'technical.v1': 'V-1 · Точные CLI-имена Autotune BF 2026.12 — открыто (чтение в v0.2+).',
  'technical.v2': 'V-2 · Подпись chirp-сегмента в .bbl — открыто (чтение в v0.2+).',
  'technical.v3':
    'V-3 · Различия заголовков .bbl 4.5 и 2026.x — открыто для реальных логов 2025.12 / 2026.12.',
  'technical.v4': 'V-4 · Поддержка Rust blackbox-log WASM — открытая проверка возврата.',
  'technical.v5':
    'V-5 · WebSerial в реальном Android Chrome и реальные частоты Gamepad / WebHID — открытая матрица устройств.',
  'technical.v6': 'V-6 · Проверка совпадения имени перед публикацией — проверено 23.12.2026.',
  'technical.v7':
    'V-7 · Преобразование Roll+Yaw из тела в камеру — выведено математически, ждёт симуляции и подписанных логов.',
  'technical.v8':
    'V-8 · Происхождение масштабов rcCommand / гироскопа / моторов — без проверки зависимые метрики отключены.',
  'technical.v9':
    'V-9 · Точное совпадение кривой газа Betaflight и смысл thr_hover — только предпросмотр.',

  'demo.title': 'Попробовать сейчас',
  'demo.loading': 'загрузка демо…',
  'demo.lede':
    'Файлы не нужны. Оба демо используют синтетические данные с фиксированным seed, сгенерированные в репозитории.',
  'demo.race': 'Демо: 5" Race (бинарный .bbl BF 2026.12)',
  'demo.whoop': 'Демо: 1S TinyWhoop (Stick-First BF 4.5)',

  'panel.backup': '1. Бэкап diff all',
  'panel.fcConnect': 'Подключить FC (WebSerial)',
  'panel.log': 'Лог Blackbox',
  'panel.sameSession': 'Проверка одной сессии',
  'panel.timeline': 'Таймлайн полёта',
  'panel.fft': 'Спектр шума FFT',
  'panel.stepResponse': 'Отклик на ступеньку',
  'panel.curves': 'Кривые Rates и газа',
  'panel.power': 'Питание и просадка батареи',
  'panel.pilotMetrics': 'Метрики пилота',
  'panel.health': 'Проверка механики',
  'panel.stickFirst': 'Режим Stick-First / без Blackbox',
  'panel.dna': 'Перенос Pilot DNA',
  'panel.migration': 'Мастер миграции diff all',
  'panel.plan': 'Рекомендации',
  'panel.fleet': 'История флота',
  'panel.conductor': 'Дирижёр тест-пака',
  'panel.trainer': 'Тренажёр стиков',
  'panel.share': 'Карточка конфигурации команды',

  'fft.group': 'Группа',
  'fft.groupAll': 'Все',
  'fft.groupHover': 'Ховер',
  'fft.groupPunchOuts': 'Punch-outs',
  'fft.groupSplitS': 'Split-S',
  'fft.noAnalysis':
    'Анализа ещё нет. Запустите его после разбора лога; отчётам по группам нужны подтверждённые сегменты манёвра.',
  'fft.quality': 'Качество',
  'fft.unavailable':
    'FFT недоступен для этой группы (нет подтверждённых сегментов или потока гироскопа).',
  'fft.axisAria': 'PSD оси {axis} в дБ по частоте в Гц, от 0 до {max} Гц',
  'fft.psd': 'PSD (дБ)',
  'fft.hzAxis': 'Гц →',
  'fft.hz': 'Гц',
  'fft.caption':
    'PSD по осям: линейная частота в Гц по X, амплитуда в дБ по Y. Чипы пиков ниже показывают Гц и выраженность в дБ.',
  'fft.overlaysAria': 'Наложения фильтров и RPM',
  'fft.tableSummary': 'Статистика по осям',
  'fft.axis': 'Ось',
  'fft.bandRms': 'RMS полосы (град/с)',
  'fft.peaks': 'Пики (Гц, выраженность дБ)',
  'fft.sampleRate':
    'Частота дискретизации {sampleRate} Гц · {samples} отсчётов на сегмент · ресемплинг {method} @ {targetRate} Гц.',
  'fft.unfilteredAvailable': 'FFT нефильтрованного гироскопа: доступен.',
  'fft.unfilteredAbsent': 'FFT нефильтрованного гироскопа: в этом логе отсутствует.',
  'fft.marker.gyroLpfStatic': 'Гиро LPF1 статический · {hz} Гц',
  'fft.marker.gyroLpfDynamic': 'Гиро LPF1 динамический · {min}–{max} Гц',
  'fft.marker.dynNotch': 'Динамический notch{count} · {min}–{max} Гц',
  'fft.marker.rpmBand': 'Полоса RPM-фильтра{details} · {min}–{max} Гц',
  'fft.marker.poles': '{value} полюсов',
  'fft.marker.harmonics': '{value} гармоник',
  'fft.marker.motorPolesNote': 'Полюса моторов · {value} (RPM-полоса не настроена)',
  'fft.marker.rpmLpf': 'RPM LPF-фильтр · {hz} Гц',

  'step.noAnalysis':
    'Анализа ещё нет. Отклик на ступеньку использует только SetpointStream → GyroStream.',
  'step.quality': 'Качество',
  'step.activeWindows': 'активных окон: {count}, окно {window} с (шаг {stride} с)',
  'step.axis': 'Ось',
  'step.delay': 'Задержка (мс)',
  'step.rise': 'Фронт (мс)',
  'step.overshoot': 'Перерегулирование (%)',
  'step.bandwidth': 'Полоса (Гц)',
  'step.trackingRms': 'RMS слежения (град/с)',
  'step.coherence': 'Когерентность',
  'step.unavailable': 'недоступно',
  'step.unavailableMsg':
    'Отклик на ступеньку недоступен: нужны потоки setpoint и гироскопа и хотя бы один подтверждённый сегмент.',

  'conductor.offline':
    'Офлайн-тренер голосом и бипами для тест-пака. Без сети, аккаунта и файлов.',
  'conductor.preset': 'Пресет',
  'conductor.presetAria': 'Пресет тест-пака',
  'conductor.sound': 'Звук',
  'conductor.soundAria': 'Режим звука',
  'conductor.soundVoiceBeeps': 'Голос + бипы',
  'conductor.soundBeeps': 'Только бипы',
  'conductor.soundSilent': 'Тихо, только экран',
  'conductor.volume': 'Громкость {pct}%',
  'conductor.volumeAria': 'Громкость дирижёра',
  'conductor.keepScreenOn': 'Не гасить экран',
  'conductor.wakeUnavailable':
    'Блокировка пробуждения экрана недоступна в этом браузере. Дирижёр всё равно работает.',
  'conductor.wakeRefused': 'Экран не удалось удержать включённым; он может погаснуть.',
  'conductor.statusReady': 'Готов',
  'conductor.statusFlying': 'Полёт',
  'conductor.statusPaused': 'Пауза',
  'conductor.statusComplete': 'Завершено',
  'conductor.start': 'Старт',
  'conductor.pause': 'Пауза',
  'conductor.resume': 'Продолжить',
  'conductor.restart': 'Заново',
  'conductor.prev': 'Назад',
  'conductor.skip': 'Пропустить',
  'conductor.stop': 'Стоп',
  'conductor.prevAria': 'Предыдущий шаг',
  'conductor.skipAria': 'Пропустить шаг',
  'conductor.stopAria': 'Остановить и сбросить',
  'conductor.restartAria': 'Перезапустить тест-пак',
  'conductor.step': 'Шаг {counter}',
  'conductor.pressStart': 'Нажмите «Старт».',
  'conductor.secondsLeft': 'осталось {seconds} с на этом шаге',
  'conductor.progressAria': 'Тест-пак выполнен на {percent} процентов',
  'conductor.total': 'Итого {elapsed} / {total}',
  'conductor.next': 'Далее: {label}',
  'conductor.disarmSave': 'Disarm и сохранение лога',
  'conductor.copyChecklist': 'Скопировать карманный чек-лист',
  'conductor.copied': 'Карманный чек-лист скопирован.',
  'conductor.clipboardUnavailable': 'Буфер обмена недоступен; выделите чек-лист ниже.',
  'conductor.editDurations': 'Изменить длительность шагов',
  'conductor.durationAria': 'Длительность шага «{label}» в секундах',
  'conductor.durationNote':
    'Минимумы не дают манёвру стать слишком коротким. Нечисловые или слишком малые значения поднимаются до минимума.',
  'conductor.afterLandingBefore': 'После посадки загрузите .bbl и diff all в ',
  'conductor.fullLoopLink': '«Полный цикл»',
  'conductor.afterLandingAfter': ' для следующей настройки.',
  'conductor.presetRace5': '5" Race (~75 с)',
  'conductor.presetTinywhoop1s': '1S TinyWhoop (~55 с)',
  'conductor.safetyTinywhoop':
    'Whoop в помещении: следите за потолком и людьми. Punch-outs и Split-S делайте мягче.',
  'conductor.step.arm-takeoff.label': 'Arm и взлёт',
  'conductor.step.arm-takeoff.hint': 'Arm, проверьте режимы и поднимитесь в устойчивый ховер на 2-3 м.',
  'conductor.step.hover.label': 'Ховер',
  'conductor.step.hover.hint': 'Держите ровный ховер. Исправляйте мягко, без резких входов.',
  'conductor.step.slow-throttle-sweeps.label': 'Медленные проходы газа',
  'conductor.step.slow-throttle-sweeps.hint': 'Плавно поднимайте и опускайте газ.',
  'conductor.step.snap-rolls.label': 'Резкие бочки',
  'conductor.step.snap-rolls.hint': 'Резкие броски по крену, затем возврат в горизонт.',
  'conductor.step.snap-flips.label': 'Резкие сальто',
  'conductor.step.snap-flips.hint': 'Резкие перевороты по тангажу. Малые чёткие входы.',
  'conductor.step.yaw-spins.label': 'Вращения по рысканью',
  'conductor.step.yaw-spins.hint': 'Полный разворот в одну сторону, затем в другую. Держите высоту.',
  'conductor.step.punch-outs.label': 'Punch-outs',
  'conductor.step.punch-outs.hint': 'Резкий газ, набор высоты, затем стабилизация. Следите за высотой.',
  'conductor.step.split-s.label': 'Split-S',
  'conductor.step.split-s.hint': 'Набор, бочка, протяжка и выход в горизонт. Делайте выше.',
  'conductor.step.land.label': 'Посадка',
  'conductor.step.land.hint': 'Вернитесь, выровняйтесь и мягко коснитесь земли.',
  'conductor.step.disarm-save.label': 'Disarm и сохранение лога',
  'conductor.step.disarm-save.hint': 'Disarm. Сохраните .bbl и снимите diff all.',

  'trainer.badge': '2D canvas · Mode 2',
  'trainer.canvas.left': 'ЛЕВЫЙ',
  'trainer.canvas.right': 'ПРАВЫЙ',
  'trainer.canvas.thrYaw': 'ГАЗ / РЫСК.',
  'trainer.canvas.pitchRoll': 'ТАНГАЖ / КРЕН',
  'trainer.canvas.zones': 'зоны стика: 0-30 / 30-70 / 70-100%',
  'trainer.canvas.thr': 'ГАЗ',
  'trainer.canvas.yaw': 'РЫСК.',
  'trainer.intro':
    'Шесть коротких упражнений, написанных с нуля: «Удержание центра» (CPR), «Проход газа», «Резкие остановки» (CMV), «Слалом ворот» (MDI), «Повороты рысканьем» и «Свободная разминка». Каждый прогон пишет реальный RawStickStream с измеренными частотами, а не номинальные 1000 Hz.',
  'trainer.exercise': 'Упражнение',
  'trainer.inputSource': 'Источник ввода',
  'trainer.inputAria': 'Источник ввода тренажёра',
  'trainer.sourceDemo': 'Демо-ввод (мышь / клавиши)',
  'trainer.sourceGamepad': 'Геймпад (USB-аппаратура)',
  'trainer.sourceWebhid': 'WebHID (экспериментально)',
  'trainer.connectHid': 'Подключить WebHID',
  'trainer.demoWarning':
    'Демо-ввод показывает только интерфейс. Мышь и клавиши не заменяют реальную аппаратуру для калибровки rates.',
  'trainer.webhidWarning':
    'WebHID экспериментальный: раскладка отчётов зависит от устройства.',
  'trainer.webhidStatus': 'Статус: {status}.',
  'trainer.webhidUnavailable':
    'WebHID недоступен в этом браузере (проверка hid в navigator).',
  'trainer.poll': 'Опрос: {rate}',
  'trainer.update': 'Уникальные обновления: {rate}',
  'trainer.lowRateChip': '< 100 Hz: тремор отключён, CMV ухудшен',
  'trainer.rateOk': 'частота в норме',
  'trainer.start': 'Старт',
  'trainer.fullSession': 'Полная сессия',
  'trainer.pause': 'Пауза',
  'trainer.resume': 'Продолжить',
  'trainer.skip': 'Пропустить',
  'trainer.stop': 'Стоп',
  'trainer.reset': 'Сброс',
  'trainer.apply': 'Применить захват к сессии',
  'trainer.nothingRecorded': 'Пока ничего не записано: сначала запустите упражнение.',
  'trainer.appliedDemo':
    'Демо-захват применён к сессии (помечен как демо). Мышь и клавиши не являются данными калибровки аппаратуры.',
  'trainer.applied':
    'Захват тренажёра применён к сессии: метрики пилота и heatmap MDI обновлены.',
  'trainer.fullSessionOption': 'Полная сессия (все шесть)',
  'trainer.exerciseOption': '{title} ({seconds} с)',
  'trainer.readoutNoExercise': 'Упражнение не запущено.',
  'trainer.readout':
    '{title}: {elapsed} / {duration} с · RMS {rms} · в зоне {inZone}% · всего {overall}%',
  'trainer.canvasAria':
    'Холст 2D-тренажёра стиков с индикаторами Mode 2. Упражнение: {exercise}. Координаты цели и положение стиков рисуются в реальном времени.',
  'trainer.none': 'нет',
  'trainer.recordedSource':
    'Источник записи: {source} · Раскладка Mode 2: левый стик газ/рысканье, правый стик тангаж/крен.',
  'trainer.demoSource': 'демо-поток (помечен как демо)',
  'trainer.ex.center-hold.title': 'Удержание центра',
  'trainer.ex.center-hold.description':
    'Держите прицел внутри малого центрального кольца (проверка CPR).',
  'trainer.ex.throttle-sweep.title': 'Проход газа',
  'trainer.ex.throttle-sweep.description': 'Плавно ведите маркер газа 15% → 85% → 15%.',
  'trainer.ex.snap-stops.title': 'Резкие остановки',
  'trainer.ex.snap-stops.description':
    'Цель перескакивает по сторонам; резко переходите и точно останавливайтесь (CMV).',
  'trainer.ex.gate-slalom.title': 'Слалом ворот',
  'trainer.ex.gate-slalom.description':
    'Плавно проходите движущиеся 2D-ворота в полосе MDI 30-70%.',
  'trainer.ex.yaw-turns.title': 'Повороты рысканьем',
  'trainer.ex.yaw-turns.description': 'Держите и меняйте скорость рысканья вслед за целью.',
  'trainer.ex.free-warmup.title': 'Свободная разминка',
  'trainer.ex.free-warmup.description': 'Свободный полёт со следом и полосами зон стиков.',

  'plan.craftProfile': 'Профиль борта',
  'plan.blocked': 'Заблокировано.',
  'plan.build': 'Построить план изменений',
  'plan.rebuild': 'Перестроить план',
  'plan.analysisBusy': 'анализ выполняется',
  'plan.staleBlocked':
    'Данные изменились после построения плана. Старый план скрыт; его нельзя копировать, опубликовать или применить. Перестройте план.',
  'plan.writeRecommendations': 'запись рекомендаций',
  'plan.writeAllowed': 'разрешена',
  'plan.writeBlocked': 'заблокирована',
  'plan.firmware': 'прошивка',
  'plan.tableCaption': 'Предложенные изменения настроек',
  'plan.colInclude': 'Включить',
  'plan.colKey': 'Ключ',
  'plan.colOld': 'Было',
  'plan.colNew': 'Стало',
  'plan.colWhy': 'Почему',
  'plan.colConfidence': 'Уверенность',
  'plan.colClamp': 'Ограничение',
  'plan.includeAria': 'Включить рекомендацию для {key}',
  'plan.risk': 'риск: {risk}',
  'plan.clamped': 'ограничено (запрошено {value})',
  'plan.no': 'нет',
  'plan.noDeltas':
    'Изменений нет. Правила отработали, но все предложения были пропущены, совпали или не поддались оценке — смотрите диагностику.',
  'plan.selected': 'Выбрано {selected} из {total}',
  'plan.selectAll': 'Выбрать все',
  'plan.none': 'Снять все',
  'plan.diagnostics': 'Диагностика (не блокирует)',
  'plan.noDiagnostics': 'Нет диагностики.',
  'plan.pairedUnchecked': 'Парное правило не выбрано.',
  'plan.cliHeading': 'CLI ({count} выбрано)',
  'plan.rollbackHeading': 'CLI отката',
  'plan.noSelection': 'Рекомендации не выбраны.',
  'plan.copyCli': 'Копировать CLI',
  'plan.copyRollback': 'Копировать откат CLI',
  'plan.cardListAria': 'Рекомендуемые изменения настроек',
  'plan.summaryHint': 'Копируются только выбранные изменения.',
  'plan.reasonCode': 'Код причины',
  'plan.technicalDetails': 'Технические детали',
  'plan.gateFirmware': 'Версия прошивки отклонена проверкой версии.',
  'plan.gateBackup': 'Загруженный diff all не прошёл проверку версии.',
  'plan.gateLog': 'Лог Blackbox ещё не разобран.',
  'plan.gateSameSession': 'Статус проверки одной сессии: {status}.',
  'plan.gateAudit': 'Аудит Stick-First ещё не выполнен.',
  'plan.gateCapture': 'Захват стиков не записан.',
  'plan.gateCaptureShort': 'Захват стиков слишком короткий; метрик недостаточно.',
  'plan.gateQuestionnaire': 'Опросник симптомов не сохранён.',
  'plan.blockerBackupMissing': 'Нет diff all, прошедшего проверку версии; план нельзя построить.',
  'plan.pairedWarning':
    'feedforward_jitter_factor выбран без feedforward_transition = 0. Оставьте парный безопасный сброс или снимите оба пункта.',
  'risk.low': 'низкий',
  'risk.medium': 'средний',
  'risk.high': 'высокий',
  'plan.clipboardUnavailable':
    'Clipboard API недоступен в этом контексте браузера. Кнопки копирования покажут выделяемый текст.',
  'plan.copied': 'Скопировано в буфер обмена.',
  'plan.fallback': 'Доступ к буферу обмена запрещён — выделите текст ниже и скопируйте вручную.',
  'plan.cliBlock': 'Блок CLI',
  'plan.rollbackBlock': 'Блок отката',
  'plan.pasteNote':
    'Вставьте в CLI Betaflight сами. PilotTune никогда не пишет в полётный контроллер. Применить → проверить → новый лог.',
  'plan.gatesPassed':
    'Проверки пройдены. Постройте план, чтобы увидеть изменения с причинами, уверенностью и риском.',
  'plan.cliPreviewAria': 'Выбранные команды CLI',
  'plan.rollbackPreviewAria': 'Выбранные команды CLI отката',

  'share.lede':
    'Карточка команды 1200×630 в PNG плюс компактная ссылка. Обе несут только малые проверенные поля: ни сырого .bbl, ни сырого diff all.',
  'share.canvasAria':
    'Предпросмотр карточки конфигурации PilotTune: борт, прошивка, угол камеры, Actual Rates, бейдж здоровья и выбранные изменения.',
  'share.download': 'Скачать PNG',
  'share.copyLink': 'Копировать ссылку',
  'share.copied': 'Ссылка скопирована.',
  'share.fallback': 'Буфер обмена недоступен; выделите ссылку ниже.',
  'share.invalid': 'Не удалось создать ссылку: {message}',
  'share.noRaw': 'В карточке и ссылке нет сырого .bbl и текста diff all.',
  'share.linkAria': 'Ссылка на конфигурацию',
  'share.bannerTitle': 'Обнаружена ссылка на конфигурацию',
  'share.bannerSummary':
    'Класс {craftClass} · BF {version} · камера {angle} · {rates} · изменений: {deltas}',
  'share.bannerRates': 'Actual Rates присутствуют',
  'share.bannerNoRates': 'без rates',
  'share.bannerLoad': 'Загрузить в предпросмотр',
  'share.bannerToDna': 'Перенести в DNA Transfer',
  'share.bannerDismiss': 'Закрыть',
  'share.bannerInvalid': 'Ссылка неверна: {message} Ничего не изменено.',
  'share.unknown': 'неизвестно',
  'share.dnaLoaded':
    'Rates из общей конфигурации загружены в DNA Transfer (класс источника и угол применены).',
  'share.dnaNoRates':
    'В общей конфигурации нет Actual Rates; DNA Transfer сохраняет текущие значения.',
  'share.degrees': '{deg} град',

  'reason.BACKUP_MISSING.title': 'Бэкап не загружен',
  'reason.BACKUP_MISSING.why':
    'Для плана нужен бэкап diff all, прошедший проверку версии прошивки. Загрузите его перед построением изменений.',
  'reason.FF_TRANSITION_RESET_FOR_JITTER.title': 'Сброс transition feedforward',
  'reason.FF_TRANSITION_RESET_FOR_JITTER.why':
    'Компенсация джиттера активна, пока transition не равен нулю. При transition = 0 feedforward не даёт всплесков при реверсах стика.',
  'reason.D_BASE_PEAK_RENAME.title': 'Ключ D-term переименован',
  'reason.D_BASE_PEAK_RENAME.why':
    'В этом семействе прошивок базовый и пиковый D-term называются иначе. Значение то же; меняется только ключ CLI.',
  'reason.MECHANICAL_HEALTH_BLOCK.title': 'Блокировка по механике',
  'reason.MECHANICAL_HEALTH_BLOCK.why':
    'Проверка вибраций, клиппинга, пропусков или моторов не пройдена. Агрессивная настройка усилила бы аппаратную проблему.',
  'reason.SAME_SESSION_MISMATCH.title': 'Бэкап и лог не совпадают',
  'reason.SAME_SESSION_MISMATCH.why':
    'Бэкап и лог расходятся по идентичности борта. Изменения могли бы попасть в чужую конфигурацию.',
  'reason.SAME_SESSION_INSUFFICIENT_IDENTITY.title': 'Недостаточно идентичности',
  'reason.SAME_SESSION_INSUFFICIENT_IDENTITY.why':
    'Нет имени борта, даты сборки или git hash, поэтому нельзя доказать, что бэкап и лог от одного борта.',
  'reason.MISSING_CLI_VALUE.title': 'Настройки нет в бэкапе',
  'reason.MISSING_CLI_VALUE.why':
    'Ключ отсутствует в бэкапе. PilotTune никогда не подставляет умолчание, поэтому правило пропущено.',
  'reason.STEP_LIMIT_CLAMPED.title': 'Применён лимит шага',
  'reason.STEP_LIMIT_CLAMPED.why':
    'Правило запросило изменение больше жёсткого лимита шага на ось. Предлагается безопасное ограниченное значение.',
  'reason.D_GAIN_STEP_CLAMPED.title': 'Применён лимит шага D',
  'reason.D_GAIN_STEP_CLAMPED.why':
    'Запрошенное изменение D-term уменьшено до жёсткого шага, чтобы D не прыгнул резко.',
  'reason.FILTER_STEP_CLAMPED.title': 'Применён лимит шага фильтра',
  'reason.FILTER_STEP_CLAMPED.why':
    'Запрошенное изменение фильтра уменьшено до жёсткого лимита, чтобы один план не сдвинул фильтр слишком далеко.',
  'reason.FEEDFORWARD_STEP_CLAMPED.title': 'Применён лимит шага feedforward',
  'reason.FEEDFORWARD_STEP_CLAMPED.why':
    'Запрошенное изменение feedforward уменьшено до жёсткого лимита ради предсказуемого отклика стика.',
  'reason.PI_STEP_CLAMPED.title': 'Применён лимит шага PI',
  'reason.PI_STEP_CLAMPED.why':
    'Запрошенное изменение P или I уменьшено до жёсткого лимита, чтобы план остался в безопасном бюджете шага.',
  'reason.LOW_EFFECTIVE_RX_RATE.title': 'Низкая частота обновления RC',
  'reason.LOW_EFFECTIVE_RX_RATE.why':
    'Обновления стиков приходят медленно. Анализ тремора отключён, метрики движения камеры помечены как ухудшенные.',
  'reason.MOTOR_POLES_REVIEW.title': 'Похоже, число полюсов неверно',
  'reason.MOTOR_POLES_REVIEW.why':
    'motor_poles не совпадает с подсказкой профиля борта. Для советов по RPM-фильтру нужно реальное число полюсов.',
  'reason.RPM_FILTER_MOTOR_POLES.title': 'RPM-фильтру нужны полюса моторов',
  'reason.RPM_FILTER_MOTOR_POLES.why':
    'Число полюсов не подтверждено, поэтому изменения RPM-фильтра подавлены до чистой проверки железа.',
  'reason.CONFLICT_NO_CHANGE.title': 'Конфликт правил',
  'reason.CONFLICT_NO_CHANGE.why':
    'Два правила предложили разные изменения одного ключа, и безопасного победителя нет. Ничего не изменено.',
  'reason.PROFILE_WEIGHT_DECISION.title': 'Веса профиля',
  'reason.PROFILE_WEIGHT_DECISION.why':
    'Это предложение исходит из весов выбранного профиля борта, а не из защитного ограничения. Оценивайте его с этим в виду.',
  'reason.NO_CONFIRMED_SEGMENTS.title': 'Нет подтверждённых сегментов',
  'reason.NO_CONFIRMED_SEGMENTS.why':
    'Подтверждённых меток манёвров нет, поэтому у анализа меньше целевых доказательств. Подтвердите сегменты для точных советов.',

  'common.none': 'нет',
  'common.unknown': 'неизвестно',
  'common.missing': 'отсутствует',
  'common.unavailable': 'недоступно',
  'common.hzUnit': 'Гц',
  'common.hz': '{value} Гц',
  'common.seconds': '{value} с',
  'common.degPerSec': 'град/с',
  'common.stickPct': 'Стик, % →',
  'common.reviewBeforePaste':
    'проверьте перед вставкой · сначала сохраните diff all',
  'common.previewOnly': 'только предпросмотр · сначала сохраните diff all',

  'status.ok': 'норма',
  'status.degraded': 'ухудшено',
  'status.disabled': 'отключено',
  'status.missing': 'отсутствует',
  'status.pass': 'пройдено',
  'status.caution': 'внимание',
  'status.fail': 'провал',
  'status.insufficient-data': 'недостаточно данных',
  'status.present': 'есть',
  'status.verified': 'подтверждено',
  'status.mismatch': 'несовпадение',
  'status.firmware-mismatch': 'несовпадение прошивок',
  'status.insufficient-identity': 'недостаточно данных борта',
  'status.missing-backup': 'нет бэкапа',
  'status.not-applicable-stick-first': 'не применяется к Stick-First',
  'status.warn': 'предупреждение',
  'status.insufficient': 'недостаточно данных',

  'backup.hashing': 'хеширование…',
  'backup.pasteLabel': 'Вставьте вывод `diff all`',
  'backup.parse': 'Разобрать вставленный бэкап',
  'backup.loadFile': 'Загрузить файл .txt',
  'backup.empty':
    'Бэкап не загружен. Разбор сначала запускает проверку версии прошивки.',
  'backup.unsupportedTitle': 'Неподдерживаемая версия прошивки.',
  'backup.rawVersion': 'Исходная версия:',
  'backup.gateCode': '— код проверки',
  'backup.rejectionNote': 'Дальнейшая обработка этого бэкапа не выполняется.',
  'backup.firmware': 'Прошивка',
  'backup.family': '(семейство {family})',
  'backup.craftName': 'Имя борта',
  'backup.buildDate': 'Дата сборки',
  'backup.gitHash': 'Git hash',
  'backup.sha256': 'SHA-256 бэкапа',

  'log.parsing': 'разбор…',
  'log.chooseFile': 'Выбрать файл лога',
  'log.abortParse': 'Прервать разбор',
  'log.empty':
    'Лог не загружен. Лог передаётся чанками по 1 МиБ через Web Worker; главный поток остаётся отзывчивым.',
  'log.aborted': 'Разбор прерван пользователем.',
  'log.rejected': 'Лог отклонён.',
  'log.rawVersion': 'исходная версия',
  'log.progressAria': 'Разбор лога в worker',
  'log.parsingProgress':
    'Разбор в Worker · получено кадров: {frames} · чанки по 1 МиБ, главный поток свободен',
  'log.file': 'Файл',
  'log.logFirmware': 'Прошивка лога',
  'log.frames': 'Кадры',
  'log.duration': 'Длительность',
  'log.parseIssues': 'Проблемы разбора',
  'log.fileSha': 'SHA-256 файла',
  'log.retentionLimited':
    'Лог слишком большой, чтобы безопасно удерживать все декодированные кадры в памяти. Сводка разбора показана, но анализ этого файла отключён; разделите лог или используйте меньший фрагмент полёта.',
  'log.flightInside': 'Полёт в этом файле (сессий: {count})',
  'log.selectFlightAria': 'Выбрать полёт из этого лога',
  'log.recompute': 'Пересчитать анализ',
  'log.run': 'Запустить анализ',
  'log.computing': 'вычисления в worker…',
  'log.bytes': 'байт',
  'log.flight': 'Полёт',
  'log.sampleRate': 'Частота дискретизации',
  'log.maxThrottle': 'Макс. газ',
  'log.minVbat': 'Мин. vbat',
  'log.maxGyro': 'Макс. гироскоп',
  'log.optionFlight': 'Полёт {index}',
  'log.optionFrames': 'кадров: {count}',

  'sameSession.empty':
    'Загрузите бэкап diff all и лог, чтобы сравнить их идентичность.',
  'sameSession.verified':
    'Идентичность бэкапа и лога совпадает хотя бы по одному полю и не имеет противоречий. Рекомендации на запись разрешены после прохождения остальных гейтов.',
  'sameSession.blockedBefore': 'Рекомендации на запись заблокированы: статус',
  'sameSession.blockedAfter': '. Блок CLI не будет сформирован.',
  'sameSession.caption': 'Поля идентичности бэкапа и лога',
  'sameSession.field': 'Поле',
  'sameSession.backup': 'Бэкап',
  'sameSession.log': 'Лог',
  'sameSession.result': 'Результат',
  'sameSession.backupSha': 'SHA-256 бэкапа',
  'sameSession.missingOneSide': 'нет на одной стороне',
  'sameSession.match': '✓ совпадает',
  'sameSession.mismatch': '✗ не совпадает',

  'health.empty': 'Доказательств по механике пока нет.',
  'health.emptyStickFirst': 'Сначала загрузите бэкап diff all.',
  'health.emptyFullLoop': 'Запустите анализ после разбора лога.',
  'health.scope': 'Область',
  'health.aggressiveTuning': 'агрессивная настройка',
  'health.allowed': 'разрешена',
  'health.blocked': 'заблокирована',
  'health.colCheck': 'Проверка',
  'health.colStatus': 'Статус',
  'health.colMeasured': 'Измерено',
  'health.colThreshold': 'Порог',
  'health.colMessage': 'Сообщение',
  'health.stickFirstNote':
    'Здоровье в режиме Stick-First всегда «недостаточно данных»: доказательств динамики полёта нет, поэтому агрессивные правила в этом режиме не запускаются.',

  'stickFirst.auditTitle': 'Аудит бэкапа',
  'stickFirst.auditEmpty':
    'Загрузите бэкап `diff all` выше. Аудит проверяет семь обязательных пунктов и никогда не подставляет недостающие значения по умолчанию.',
  'stickFirst.colItem': 'Пункт',
  'stickFirst.colPresence': 'Наличие',
  'stickFirst.colRawSummary': 'Сырая сводка',
  'stickFirst.colCliKeys': 'Ключи CLI',
  'stickFirst.captureTitle': 'Захват стиков',
  'stickFirst.startGamepad': 'Начать захват (Gamepad)',
  'stickFirst.startWebhid': 'Начать захват (WebHID)',
  'stickFirst.stop': 'Остановить захват',
  'stickFirst.importJson': 'Импортировать JSON захвата',
  'stickFirst.webhidUnavailableBefore':
    'WebHID недоступен в этом браузере (проверка ',
  'stickFirst.webhidUnavailableAfter':
    '). Захват через Gamepad и импорт JSON захвата всё равно работают.',
  'stickFirst.webhidStatus': 'Статус WebHID:',
  'stickFirst.recording':
    'Запись… отсчётов: {samples}, прошло {elapsed} с. Опрос браузера: {poll} · уникальные обновления осей: {update}.',
  'stickFirst.insufficient':
    'Захват короче 1.0 с — сессии недостаточно; метрики отключены, план построить нельзя.',
  'stickFirst.samples': 'Отсчёты',
  'stickFirst.duration': 'Длительность',
  'stickFirst.pollRate': 'Частота опроса браузера',
  'stickFirst.uniqueUpdates': 'Уникальные обновления осей',
  'stickFirst.lowRateChip':
    '< 100 Гц уникальных обновлений: тремор отключён, CMV ухудшен',
  'stickFirst.rateOk': 'частота в норме',
  'stickFirst.computeMetrics': 'Рассчитать метрики стиков',

  'questionnaire.symptom.propwash': 'Пропвош',
  'questionnaire.symptom.high-frequency-oscillation':
    'Высокочастотные колебания',
  'questionnaire.symptom.low-frequency-wobble': 'Низкочастотное покачивание',
  'questionnaire.symptom.hot-motors': 'Нагрев моторов',
  'questionnaire.symptom.weak-punch': 'Слабый панч',
  'questionnaire.symptom.yaw-twitch': 'Дёрганье по рысканью',
  'questionnaire.symptom.throttle-nonlinearity': 'Нелинейность газа',
  'questionnaire.symptom.desync-or-dropout': 'Десинк или пропадание связи',
  'questionnaire.symptom.other': 'Другое',
  'questionnaire.goal.racing-precision': 'Точность в гонке',
  'questionnaire.goal.freestyle-flow': 'Плавность фристайла',
  'questionnaire.goal.indoor-control': 'Контроль в помещении',
  'questionnaire.goal.other': 'Другое',
  'questionnaire.symptomsTitle': 'Симптомы полёта',
  'questionnaire.symptomsLegend': 'Симптомы полёта и их серьёзность',
  'questionnaire.severity': 'Серьёзность',
  'questionnaire.severity.mild': 'слабая',
  'questionnaire.severity.moderate': 'умеренная',
  'questionnaire.severity.severe': 'сильная',
  'questionnaire.notes': 'Заметки',
  'questionnaire.goalsTitle': 'Цели',
  'questionnaire.goalsLegend': 'Цели полёта',
  'questionnaire.otherNotes': 'Другие заметки',
  'questionnaire.save': 'Сохранить опросник',
  'questionnaire.saved': 'сохранено',

  'migration.ledeBefore':
    'Переносит значения D-term по профилям (а не просто переименовывает), сохраняет принадлежность ',
  'migration.ledeBetween': ' / ',
  'migration.ledeAfter':
    ' и помечает каждый неподтверждённый ключ для ручной проверки. Ничего не сохраняется и не пишется в FC.',
  'migration.chip': 'diff all на входе, CLI на выходе',
  'migration.targetFirmware': 'Целевая прошивка',
  'migration.targetFirmwareAria': 'Целевая прошивка для миграции',
  'migration.tryDemo': 'Демо: diff BF 4.5',
  'migration.loadFile': 'Загрузить файл diff all',
  'migration.pasteLabel': 'Вставьте вывод `diff all` от BF 4.5',
  'migration.pasteAria': 'Вставьте вывод diff all от BF 4.5 для миграции',
  'migration.blocked': 'Миграция заблокирована.',
  'migration.copyCli': 'Копировать мигрированный CLI',
  'migration.saveManual': 'сохранение вручную',
  'migration.copyNoteCopied':
    'Мигрированный CLI скопирован. Проверьте каждую помеченную строку перед вставкой.',
  'migration.copyNoteFallback':
    'Буфер обмена недоступен; выделите скрипт ниже.',
  'migration.caption': '{title} — миграция',
  'migration.tableRenamed': 'Переименовано / перенесено значение',
  'migration.tableRemoved': 'Удалено',
  'migration.tableManual': 'Нужна ручная проверка',
  'migration.tableDefaults': 'Сдвиг умолчаний',
  'migration.colSection': 'Секция',
  'migration.colKey': 'Ключ',
  'migration.colOld': 'Было',
  'migration.colNew': 'Стало',
  'migration.colNote': 'Примечание',
  'migration.scriptSummary': 'Скрипт CLI для миграции (предпросмотр)',
  'migration.scriptAria': 'Скрипт CLI для миграции',

  'dna.presetRace': '5" Race 55°',
  'dna.presetFreestyle': '5" Freestyle 30°',
  'dna.presetWhoop': 'TinyWhoop 25°',
  'dna.presetCustom': 'Свой',
  'dna.originSession': 'rates из сессии',
  'dna.originImported': 'импорт Pilot DNA',
  'dna.originExample': 'пример rates',
  'dna.lede':
    'Переносит Actual Rates между классами дронов и углами камеры. Геометрия наклона — условность из первых принципов, а не замена ощущениям в полёте; см. «Технические детали».',
  'dna.useSession': 'Взять rates текущей сессии',
  'dna.exportJson': 'Экспортировать JSON Pilot DNA',
  'dna.importJson': 'Импортировать JSON Pilot DNA',
  'dna.importAria': 'Импортировать JSON Pilot DNA',
  'dna.dnaErrorBefore': 'Импорт Pilot DNA отклонён:',
  'dna.dnaErrorAfter': 'Текущие rates не изменены.',
  'dna.sourcePreset': 'Пресет источника',
  'dna.sourcePresetAria': 'Пресет класса и угла камеры источника',
  'dna.targetPreset': 'Пресет цели',
  'dna.targetPresetAria': 'Пресет класса и угла камеры цели',
  'dna.sourceAngle': 'Угол источника · {deg}°',
  'dna.sourceAngleAria': 'Угол камеры источника в градусах',
  'dna.targetAngle': 'Угол цели · {deg}°',
  'dna.targetAngleAria': 'Угол камеры цели в градусах',
  'dna.blend': 'Смешивание компенсации наклона · {pct}%',
  'dna.blendAria': 'Процент смешивания компенсации наклона',
  'dna.centerScale': 'Масштаб центра · {value}×',
  'dna.centerScaleAria': 'Множитель чувствительности в центре',
  'dna.maxScale': 'Масштаб максимума · {value}×',
  'dna.maxScaleAria': 'Множитель максимальной скорости',
  'dna.chartTitle': 'Источник (сплошная) и цель (пунктир)',
  'dna.chartAria':
    '{axis} Actual Rates: по горизонтали процент стика, по вертикали градусы в секунду. Сплошная линия — источник, пунктир — перенесённая цель. Диапазон по вертикали ±{max} градусов в секунду.',
  'dna.chartCaption': '{axis} · ±{max} град/с · центр {center}, максимум {maxRate}',
  'dna.legendSource': 'Источник',
  'dna.legendTarget': 'Цель',
  'dna.beforeAfter': 'До → после',
  'dna.yawScale':
    'масштаб рысканья {scale} (физический {physical}, смешивание {blend}%)',
  'dna.clamped': 'ограничено',
  'dna.withinCorridor': 'в допустимом коридоре',
  'dna.tableAria': 'Сравнение rates Pilot DNA до и после',
  'dna.colAxis': 'Ось',
  'dna.colCenter': 'Центр, град/с',
  'dna.colMax': 'Максимум, град/с',
  'dna.colExpo': 'Экспо, %',
  'dna.colYawRoll': 'рыск/крен',
  'dna.warningsAria': 'Предупреждения переноса',
  'dna.caption':
    'Проекция рысканья на основе плоского координированного виража. Углы камеры ограничены 5–75° для формулы, а масштаб рысканья — 0.6–1.8. Метки классов — только метаданные; rates меняют лишь видимые ползунки масштаба. Открытые пункты проверки — в «Технических деталях».',
  'dna.copyCli': 'Копировать CLI цели',
  'dna.copyNoteCopied':
    'CLI цели скопирован. Проверьте перед вставкой: сначала сохраните `diff all`.',
  'dna.copyNoteFallback':
    'Буфер обмена недоступен; выделите текст CLI цели ниже.',
  'dna.targetCliAria': 'CLI rates цели',
  'dna.needBackup':
    'Сначала загрузите бэкап `diff all`, прошедший проверку.',
  'dna.onlyActual': 'rates_type = {type}. Переносить можно только ACTUAL rates.',
  'dna.incomplete':
    'Actual Rates roll/pitch/yaw в этом бэкапе заполнены не полностью.',
  'dna.loadedWithAngle':
    'Загружены rates сессии и угол камеры {deg}° ({source}).',
  'dna.loadedNoAngle':
    'Загружены rates сессии. Угол камеры отсутствует: задайте угол источника вручную.',
  'dna.exported':
    'Pilot DNA экспортирован. Внутри только rates, класс и угол камеры: без текста лога и бэкапа.',
  'dna.importReadError': 'Не удалось прочитать файл.',
  'dna.imported': 'Pilot DNA импортирован. Бэкап и план не изменены.',

  'fleet.chip': 'IndexedDB · хранится на этом устройстве',
  'fleet.loading': 'Открытие локального хранилища…',
  'fleet.unavailable':
    'IndexedDB недоступна или заблокирована (приватное окно?). История флота отключена; экспорт и импорт JSON выше всё равно работают.',
  'fleet.quadName': 'Название дрона',
  'fleet.quadNamePlaceholder': 'например, гоночный дрон #1',
  'fleet.class': 'Класс',
  'fleet.notes': 'Заметки',
  'fleet.notesPlaceholder': 'моторы, пропеллеры, рама…',
  'fleet.addQuad': 'Добавить дрон',
  'fleet.activeQuad': 'Активный дрон',
  'fleet.selectPlaceholder': 'выберите…',
  'fleet.saveCurrent': 'Сохранить текущую сессию в гараж',
  'fleet.exportGarage': 'Экспортировать JSON гаража',
  'fleet.addImported': 'Добавить импортированный проект в гараж',
  'fleet.quadsTitle': 'Дроны',
  'fleet.quadsEmpty': 'Дронов пока нет. Добавьте выше.',
  'fleet.quadsCaption': 'Сохранённые дроны и их сессии',
  'fleet.colQuad': 'Дрон',
  'fleet.colClass': 'Класс',
  'fleet.colSessions': 'Сессии',
  'fleet.colActions': 'Действия',
  'fleet.deleteQuad': 'Удалить дрон',
  'fleet.sessionsTitle': 'Сохранённые сессии',
  'fleet.sessionsEmpty': 'Сохранённых сессий пока нет.',
  'fleet.sessionsCaption': 'Сохранённые сессии',
  'fleet.colSaved': 'Сохранено',
  'fleet.colMode': 'Режим',
  'fleet.colFft': 'FFT',
  'fleet.fftNone': 'нет',
  'fleet.fftSnapshot': 'снимок',
  'fleet.open': 'Открыть',
  'fleet.delete': 'Удалить',
  'fleet.openedTitle': 'Открытая сессия',
  'fleet.modeProfile': 'Режим / профиль',
  'fleet.planDeltas': 'Изменения плана',
  'fleet.recordId': 'ID записи',
  'fleet.backupSha': 'SHA-256 бэкапа',
  'fleet.exportThis': 'Экспортировать эту сессию в JSON',
  'fleet.compareTitle': 'Сравнение износа и шума',
  'fleet.tryDemo': 'Демо: сравнение износа флота',
  'fleet.demoHint':
    'Создаёт демо-дрон с сессиями нового и изношенного подшипника.',
  'fleet.compareLabel': 'Сравнить две последние сессии дрона',
  'fleet.compareEmpty':
    'Сохраните хотя бы две сессии с данными FFT для этого дрона, чтобы сравнить шум.',
  'fleet.statusLabel': 'Статус:',
  'fleet.warnThreshold': '· порог предупреждения {db} дБ',
  'fleet.insufficientFft': 'Недостаточно данных FFT в одной из сессий.',
  'fleet.chartAria':
    'Изменение шума по полосам и осям в дБ: изношенная сессия минус новая',
  'fleet.tableCaption': 'Разница шума по полосам и осям',
  'fleet.colBand': 'Полоса',
  'fleet.colAxis': 'Ось',
  'fleet.colPreviousDb': 'Предыдущий дБ',
  'fleet.colCurrentDb': 'Текущий дБ',
  'fleet.colDelta': 'Разница',
  'fleet.colStatus': 'Статус',
  'fleet.clearAll': 'Очистить все локальные данные',
  'fleet.confirmDeleteSession': 'Удалить сохранённую сессию?',
  'fleet.confirmDeleteQuad':
    'Удалить «{name}» и все его сохранённые сессии?',
  'fleet.confirmClearAll':
    'Удалить всех дронов и сохранённые сессии на этом устройстве?',
  'fleet.noticeDemoLoaded':
    'Демо износа загружено: новый и изношенный подшипник (+12–18 дБ около 350 Гц).',
  'fleet.noticeDemoUnavailable':
    'IndexedDB недоступна, поэтому демо износа нельзя сохранить.',
  'fleet.noticeQuadAdded': 'Дрон «{name}» добавлен.',
  'fleet.noticeNothingToSave':
    'Пока нечего сохранять: сначала загрузите бэкап или лог.',
  'fleet.noticeAddQuadFirst': 'Сначала добавьте или выберите дрона.',
  'fleet.noticeSavedNoFft':
    'Сессия сохранена (в этой сессии нет снимка FFT).',
  'fleet.noticeSavedWithFft':
    'Сессия сохранена со сжатым снимком FFT.',
  'fleet.noticeSessionDeleted': 'Сессия удалена.',
  'fleet.noticeQuadDeleted': 'Дрон и его сессии удалены.',
  'fleet.noticeAllCleared': 'Все локальные данные флота очищены.',
  'fleet.noticeSelectQuad': 'Выберите дрона для импортированных сессий.',
  'fleet.noticeImported':
    'Добавлено импортированных сессий: {count}.',

  'fc.chip': 'экспериментально / не проверено на реальном FC',
  'fc.lede':
    'Необязательный ускоритель. Обычный путь остаётся ручным: загрузите бэкап `.txt` и сами вставьте блок CLI в Betaflight. Здесь всё проверено только на моках; реальной проверки на FC ещё нет.',
  'fc.unsupported':
    'WebSerial не поддерживается в этом браузере. Ручной путь с бэкапом и буфером обмена всё равно работает.',
  'fc.connect': 'Подключить FC',
  'fc.disconnect': 'Отключить',
  'fc.connectionClosed': 'закрыто',
  'fc.connectionConnecting': 'подключение',
  'fc.connectionOpen': 'открыто',
  'fc.firmware': 'Прошивка',
  'fc.variant': 'Вариант',
  'fc.mspApi': 'MSP API',
  'fc.protocol': '(протокол {version})',
  'fc.unknown': 'неизвестно',
  'fc.readBackup': 'Прочитать бэкап diff all',
  'fc.sessionBackupSha': 'SHA-256 бэкапа сессии:',
  'fc.confirmBackup':
    'Я сохранил этот бэкап и подтверждаю, что он совпадает с бэкапом открытого плана перед записью.',
  'fc.msgBackupMismatch':
    'SHA-256 бэкапа сессии отличается от бэкапа открытого плана. Запись заблокирована до совпадения.',
  'fc.applyPlan': 'Применить CLI плана (без сохранения)',
  'fc.rollback': 'Откат (без сохранения)',
  'fc.saveToFc': 'Сохранить в FC (явно)',
  'fc.writeBlockedNote':
    'Запись заблокирована, пока бэкап этой же сессии не прочитан и не подтверждён. `save` — отдельный явный шаг, он никогда не повторяется автоматически.',
  'fc.planNeeded':
    'Сначала постройте разрешённый план изменений; до этого кнопки применения отключены.',
  'fc.msgConnected': 'Подключено. Прочитайте diff all до любой записи.',
  'fc.msgBackupCaptured':
    'diff all получен ({chars} символов). Сохраните его и подтвердите перед записью.',
  'fc.confirmSend':
    'Отправить в FC команд CLI ({kind}): {count}? Настройки изменятся, но НЕ сохранятся. Сохранение — отдельный шаг.',
  'fc.kindPlan': 'план',
  'fc.kindRollback': 'откат',
  'fc.msgSent':
    'Отправлено команд: {count}. Пока ничего не сохранено. Проверьте, затем явно сохраните или откатитесь.',
  'fc.msgStopped':
    'Остановлено на команде {index}: {command}. Пакет не выполнен; сохранение заблокировано.',
  'fc.confirmSave':
    'Сохранить применённые настройки CLI и перезагрузить FC? Делайте это только после успешного выполнения всего пакета. Если сохранение зависло — не повторяйте вслепую.',
  'fc.msgSavedRebooted': 'save отправлен; FC перезагрузился, порт закрыт.',
  'fc.msgSavedAnswered': 'save отправлен; FC ответил.',

  'curves.empty':
    'Загрузите бэкап `diff all`, прошедший проверку, чтобы прочитать rates и настройки кривой газа.',
  'curves.ratesWarningNoType':
    'rates_type отсутствует в бэкапе и заголовке лога, поэтому подтвердить ACTUAL rates нельзя.',
  'curves.ratesWarningType':
    'rates_type = {type}. В этом бэкапе не используются ACTUAL rates, поэтому кривая Actual Rates не строится.',
  'curves.axisLabel': 'Ось',
  'curves.axisAria': 'Ось rates',
  'curves.ratesChartAria':
    'Кривая Actual Rates для оси {axis}: по горизонтали процент стика, по вертикали градусы в секунду. Сплошная линия — текущая, пунктир — предпросмотр. Полоса тепловой карты под графиком показывает время на каждом отклонении стика; полоса MDI 30–70% обведена.',
  'curves.heatmapLabel':
    'Доля времени отклонения стика · {axis} · полоса MDI обведена',
  'curves.heatmapAria':
    'Тепловая карта отклонений для {axis}: {center}% ниже 30, {mid}% в полосе MDI 30–70, {edge}% выше 70.',
  'curves.legendCurrent': 'Текущая',
  'curves.legendPreview': 'Предпросмотр (пунктир)',
  'curves.heatmapUnavailable':
    'Тепловая карта стика недоступна: масштаб rcCommand не проверен. См. «Технические детали».',
  'curves.mdiBand':
    'Полоса MDI 30–70%: {mid}% активного времени {axis} · 0–30%: {center}% · 70–100%: {edge}%.',
  'curves.heatmapCaptionBefore':
    'Только Roll/Pitch/Yaw. Газ (rcCommand[3]) записывается ',
  'curves.heatmapCaptionAfterWord': 'после',
  'curves.heatmapCaptionAfter':
    ' кривой газа, поэтому он не входит в эту тепловую карту отклонений стика.',
  'curves.centerLabel': 'Центр · rc_rate {value}',
  'curves.centerAria': 'Предпросмотр чувствительности в центре, rc_rate',
  'curves.maxLabel': 'Максимум · srate {value}',
  'curves.maxAria': 'Предпросмотр максимальной скорости, srate',
  'curves.expoLabel': 'Экспо · {value}%',
  'curves.expoAria': 'Предпросмотр экспоненты rates в процентах',
  'curves.reset': 'Сбросить к текущим',
  'curves.copyCli': 'Копировать CLI предпросмотра',
  'curves.ratesPreviewAria': 'CLI предпросмотра rates',
  'curves.throttleTitle': 'Кривая газа',
  'curves.throttleMissing':
    'thr_mid или thr_expo отсутствует в бэкапе; кривая газа не угадывается.',
  'curves.throttleChartAria':
    'Кривая газа: по горизонтали положение стика, по вертикали выход газа в процентах. Сплошная линия — текущая, пунктир — предпросмотр.',
  'curves.throttleOut': 'Выход газа, %',
  'curves.hoverMarker': 'маркер thr_hover',
  'curves.hoverValue': 'thr_hover {value} (не проверено)',
  'curves.throttleSummary': 'thr_mid {mid} · thr_expo {expo} · лимит {limit}',
  'curves.limitWarning':
    'Для throttle_limit_type нужен throttle_limit_percent, которого нет в бэкапе; предпросмотр показывает отсутствие лимита, а не подставляет его.',
  'curves.throttleCaption':
    'Предпросмотр PilotTune по thr_mid / thr_expo; точное совпадение с кривой газа Betaflight и смысл thr_hover не проверены — см. «Технические детали».',
  'curves.midLabel': 'Середина · thr_mid {value}',
  'curves.midAria': 'Предпросмотр середины газа, thr_mid',
  'curves.throttleExpoLabel': 'Экспо · thr_expo {value}',
  'curves.throttleExpoAria': 'Предпросмотр экспоненты газа в процентах',
  'curves.throttlePreviewAria': 'CLI предпросмотра газа',
  'curves.copyNoteCopied':
    'CLI предпросмотра скопирован. Только предпросмотр: сначала сохраните diff all.',
  'curves.copyNoteFallback':
    'Буфер обмена недоступен; выделите текст предпросмотра ниже.',

  'power.unitCell': 'В / банку',
  'power.unitPack': 'В на пакет',
  'power.graphAriaEmpty':
    'График напряжения батареи от газа: анализа ещё нет.',
  'power.graphAria':
    'Напряжение батареи от процента газа. {unit}. Источник {source}. Минимум на банку: {cellMin}. Просадка: {sag}.',
  'power.volts': '{value} В',
  'power.presetsTitle': 'Пресеты 1S TinyWhoop',
  'power.presetsLede':
    'Только справочные пресеты. Они никогда не перезаписывают ваш `diff all` и план изменений, а скопированный текст не применяется автоматически.',
  'power.chemistry': 'Химия батареи',
  'power.chemistryAria': 'Пресет химии батареи',
  'power.frame': 'Рама / моторы / пропеллеры',
  'power.frameAria': 'Пресет рамы и моторов',
  'power.checklistAria': 'Чек-лист химии',
  'power.active': 'активно',
  'power.guidance': 'рекомендация',
  'power.copyPreset': 'Копировать справочный CLI пресета',
  'power.copyPresetCopied':
    'Справочный пресет скопирован. Проверьте каждую строку; сначала сохраните diff all.',
  'power.copyPresetFallback':
    'Буфер обмена недоступен; выделите справочный текст ниже.',
  'power.presetAria': 'Справочный CLI пресета 1S TinyWhoop',
  'power.stickFirstNote':
    'В режиме Stick-First нет кривой vbat из Blackbox: лога полёта нет, поэтому просадку нельзя измерить. Пресеты выше — рекомендации, а не доказательства.',
  'power.parseFirst':
    'Разберите лог Blackbox, чтобы прочитать его столбцы vbat и газа.',
  'power.runAnalysis':
    'Запустите анализ, чтобы построить отчёт по питанию; либо в этом логе ещё не запускалась DSP-обработка.',
  'power.insufficient':
    'Недостаточно данных: {reasons}. Значения напряжения не выдумываются.',
  'power.voltageViewAria': 'Вид напряжения',
  'power.perCell': 'На банку',
  'power.pack': 'На пакет',
  'power.estimated': 'оценочно',
  'power.samples': 'отсчётов: {count}',
  'power.legend': 'vbat ({unit}) · источник {source} · 10 корзин газа',
  'power.minCell': 'Мин. на банку',
  'power.sag': 'Просадка ΔV',
  'power.packValue': '{value} на пакет',
  'power.perCellValue': '{value} на банку',
  'power.breakpoint': 'точка излома {value}',
  'power.zeroIsValue': '0 — реальное значение (выключено)',
  'power.cellCountEstimated':
    'оценено по vbatStart (force_battery_cell_count отсутствует)',
  'power.cellCountCli': 'прочитано из force_battery_cell_count',
  'power.cellCountUnavailable': 'недоступно',
  'power.caption':
    'Газ указан после кривой газа. Число банок: {cellCount}. Сырой vbat использует санти-вольты Betaflight (raw / 100 В).',
  'power.currentUnavailable':
    'Канал тока недоступен: внутреннее сопротивление (мΩ) не вычисляется и не угадывается.',
  'power.currentUnverified':
    'Столбец тока есть, но масштаб ампер не проверен: мΩ остаётся недоступным.',
  'power.hintsAria': 'Подсказки по питанию',
  'power.axisThrottle': 'Газ, % →',

  'metrics.metricCpr': 'CPR (радиус точности в центре)',
  'metrics.metricCmv': 'CMV (комфортная максимальная скорость)',
  'metrics.metricMdi': 'MDI (индекс распределения в среднем диапазоне)',
  'metrics.metricTremor': 'Тремор',
  'metrics.unitStickPerS': 'стик/с',
  'metrics.inputChip': 'ввод: {source} · {rate} RX',
  'metrics.empty': 'Метрик пока нет.',
  'metrics.emptyStickFirst':
    'Запишите или импортируйте захват стиков, затем рассчитайте метрики.',
  'metrics.emptyFullLoop':
    'Запустите анализ после разбора лога и подтверждения меток.',
  'metrics.metric': 'Метрика',
  'metrics.value': 'Значение',
  'metrics.quality': 'Качество',
  'metrics.throttleTitle': 'Кривая газа ({phase})',
  'metrics.throttleDisabled': 'Кривая газа отключена: {quality}',
  'metrics.histogramAria':
    'Гистограмма доли времени газа, 20 корзин от 0 до 1',
  'metrics.throttleAxis': 'газ →',
  'metrics.histogramCaption':
    'Высота столбца — доля времени в корзине газа; вертикальная ось — относительная доля времени (%), а не количество.',
  'metrics.cameraTitle': 'Вид камеры при Roll+Yaw',
  'metrics.cameraNotApplicable':
    'Неприменимо без потока setpoint (в Stick-First нет вида камеры).',
  'metrics.cameraAngle': 'Угол камеры:',
  'metrics.cameraMissing': 'отсутствует или неверен',
  'metrics.noSource': 'без источника',
  'metrics.rollCamP95': 'Крен камеры |p95| (град/с)',
  'metrics.yawCamP95': 'Рысканье камеры |p95| (град/с)',
  'metrics.cameraDetails':
    'Преобразование камеры — непроверенная условность из первых принципов (Roll+Yaw из тела в камеру). Проверка знаков в симуляции и подписанных реальных логах всё ещё открыта.',

  'timeline.stickRoll': 'Стик: крен',
  'timeline.stickPitch': 'Стик: тангаж',
  'timeline.stickYaw': 'Стик: рысканье',
  'timeline.throttle': 'Газ',
  'timeline.setpointRoll': 'Setpoint: крен',
  'timeline.setpointPitch': 'Setpoint: тангаж',
  'timeline.setpointYaw': 'Setpoint: рысканье',
  'timeline.gyroRoll': 'Гироскоп: крен',
  'timeline.gyroPitch': 'Гироскоп: тангаж',
  'timeline.gyroYaw': 'Гироскоп: рысканье',
  'timeline.unitNorm': 'норм.',
  'timeline.unitRaw': 'сырые',
  'timeline.rawChip': 'сырые единицы стиков (масштаб не проверен)',
  'timeline.empty':
    'Лог ещё не разобран. Разметьте восемь манёвров после загрузки лога; только подтверждённые метки попадают в анализ и настройку.',
  'timeline.chartAria':
    'Обзор стиков, setpoint и гироскопа в прореженном виде с наложением сегментов; каждая дорожка масштабируется автоматически и подписана единицей и диапазоном значений',
  'timeline.caption':
    'Ось времени в секундах. Каждая дорожка масштабируется независимо; подпись показывает единицу и диапазон значений. Сплошная полоса — подтверждённый сегмент, пунктир — эвристическая подсказка.',
  'timeline.maneuver': 'Манёвр',
  'timeline.startS': 'Начало (с)',
  'timeline.endS': 'Конец (с)',
  'timeline.addSegment': 'Добавить подтверждённый сегмент',
  'timeline.confirmedTitle': 'Подтверждённые сегменты',
  'timeline.confirmedEmpty':
    'Подтверждённых сегментов пока нет. Группы анализа отключены, пока хотя бы один сегмент не подтверждён.',
  'timeline.colKind': 'Тип',
  'timeline.colStart': 'Начало (с)',
  'timeline.colEnd': 'Конец (с)',
  'timeline.colOrigin': 'Происхождение',
  'timeline.colActions': 'Действия',
  'timeline.kindAria': 'Тип сегмента',
  'timeline.startAria': 'Начало сегмента (с)',
  'timeline.endAria': 'Конец сегмента (с)',
  'timeline.heuristic': 'эвристика',
  'timeline.manual': 'вручную',
  'timeline.delete': 'Удалить',
  'timeline.hintsTitle': 'Эвристические подсказки',
  'timeline.hintsEmpty':
    'Неподтверждённых подсказок нет. Подсказки не попадают в анализ, пока вы их не примете.',
  'timeline.accept': 'Принять',
  'timeline.editManual': 'Сделать ручным',
  'timeline.reject': 'Отклонить',

  'dna.notApplicable': 'н/д',
  'dna.cliSourceComment':
    '# Перенос Pilot DNA: источник {source}°, цель {target}°',
  'dna.cliBlendComment':
    '# смешивание компенсации наклона {pct}% (проверьте геометрию камеры)',
  'dna.cliReviewComment':
    '# Проверьте перед вставкой. Сначала сохраните `diff all`.',

  'maneuver.hover': 'Зависание',
  'maneuver.slow-throttle-sweeps': 'Медленные проходы газа',
  'maneuver.snap-rolls': 'Резкие бочки',
  'maneuver.snap-flips': 'Резкие сальто',
  'maneuver.yaw-spins': 'Вращения по рысканью',
  'maneuver.punch-outs': 'Punch-outs',
  'maneuver.split-s': 'Split-S',
  'maneuver.land': 'Посадка',

  'common.panelLoading': 'Загрузка панели…',
  'common.panelLoadFailed':
    'Не удалось загрузить панель. Проверьте соединение или перезагрузите страницу.',
  'common.reload': 'Перезагрузить',

  'profile.5-inch-racing': '5" гонка',
  'profile.5-inch-freestyle': '5" фристайл',
  'profile.tinywhoop-1s': '1S TinyWhoop',
  'profile.unknown': 'неизвестно',

  'fleet.bandFrame': 'Рама / пропвош',
  'fleet.bandMotor': 'Мотор',

  'conductor.checklistTitle': 'Тест-пак PilotTune — {preset}',
  'conductor.totalLine': 'Всего: {total}',
  'conductor.safetyLine': 'Безопасность: {note}',
  'conductor.afterLandingLine':
    'После посадки: загрузите .bbl и `diff all` в «Полный цикл».',
  'conductor.soundFallback':
    'Голос недоступен на этом устройстве (нет голосов TTS). Используются только бипы.',

  'capture.errorInvalidJson': 'Файл захвата — некорректный JSON.',
  'capture.webhidUnsupported':
    'WebHID недоступен в этом браузере; используйте адаптер Gamepad или импортируйте JSON захвата.',
  'capture.webhidDenied':
    'Доступ к WebHID отклонён; разрешите устройство в браузере и повторите.',
  'capture.webhidNoDevice': 'HID-устройство не выбрано.',
  'capture.warningUnknown':
    'Частота уникальных обновлений стиков неизвестна (опросов: {polls}); тремор отключён, CMV помечен как ухудшенный.',
  'capture.warningLowRate':
    'Частота уникальных обновлений стиков {rate} Гц ниже {low} Гц; тремор отключён, CMV помечен как ухудшенный.',

  'demo.error.backupRejected': 'Демо-бэкап отклонён гейтом версии прошивки.',
  'demo.error.logNotParsed': 'Демо-лог не разобран; диагностика — в панели лога.',
  'demo.notice.raceLoaded':
    'Демо 5" Race загружено: согласованный бэкап и бинарный лог, сценарные демо-метки, анализ в Worker запущен.',
  'demo.error.stickNotJson': 'Демо-захват стиков — некорректный JSON.',
  'demo.notice.whoopLoaded':
    'Демо TinyWhoop загружено: бэкап BF 4.5 и захват стиков 60 Гц; тремор отключён, CMV ухудшен по замыслу.',

  'health.msg.noTimestampsForValidity':
    'Нет меток времени потоков, чтобы проверить валидность сигнала.',
  'health.msg.nonMonotonicTimestamps': 'Метки времени потока не строго возрастают.',
  'health.msg.parseEvidenceUnavailable':
    'Данные разбора недоступны; проверить валидность кадров нельзя.',
  'health.msg.tooManyMalformed': 'Повреждено более 10% кадров.',
  'health.msg.minorParseIssues': 'В логе есть мелкие проблемы разбора.',
  'health.msg.timestampsClean':
    'Метки времени монотонны, проблем разбора не зафиксировано.',
  'health.msg.noTimelineForDropouts':
    'Нет шкалы времени потоков, чтобы измерить пропуски в логе.',
  'health.msg.noValidIntervals': 'Нет валидных интервалов между кадрами для оценки пропусков.',
  'health.msg.gapOver1s': 'Найден разрыв в логе длиннее 1.0 с.',
  'health.msg.lostTimeOver5': 'Доля потерянного времени превышает 5%.',
  'health.msg.lostTimeOver05': 'Доля потерянного времени превышает 0.5%.',
  'health.msg.noDropouts': 'Значимых пропусков в логе не обнаружено.',
  'health.msg.noGyroForClipping': 'Нет GyroStream для оценки клиппинга.',
  'health.msg.gyroScaleUnverified':
    'Полная шкала гироскопа отсутствует или не проверена (V-8); клиппинг оценить нельзя.',
  'health.msg.noInFlightClippingSamples': 'Нет выборок в полёте для оценки клиппинга.',
  'health.msg.gyroSaturation': 'Насыщение гироскопа более чем в 0.1% выборок в полёте.',
  'health.msg.gyroSampleAtClip':
    'Хотя бы одна выборка гироскопа в полёте достигла порога клиппинга.',
  'health.msg.noGyroSampleAtClip':
    'Ни одна выборка гироскопа в полёте не достигла порога клиппинга.',
  'health.msg.noMotorStreamSat':
    'Нет MotorStream (нормализация моторов V-8 не проверена или отсутствует).',
  'health.msg.noInFlightMotorSamples': 'Нет выборок моторов в полёте.',
  'health.msg.motorSatOver2':
    'Выходы моторов на уровне 0.98 и выше более чем в 2% выборок в полёте.',
  'health.msg.motorSatOver05':
    'Выходы моторов на уровне 0.98 и выше более чем в 0.5% выборок в полёте.',
  'health.msg.motorBelowSat': 'Выходы моторов в полёте остаются ниже порога насыщения.',
  'health.msg.hoverNoMotorStream': 'Зависание размечено, но MotorStream недоступен.',
  'health.msg.hoverTooShort': 'Подтверждённое время зависания меньше 1.0 с.',
  'health.msg.hoverNoMotorSamples':
    'Нет выборок моторов внутри подтверждённых сегментов зависания.',
  'health.msg.motorImbalanceFail':
    'Разброс средних по моторам в зависании достиг порога отказа.',
  'health.msg.motorImbalanceCaution':
    'Разброс средних по моторам в зависании достиг порога предупреждения.',
  'health.msg.motorImbalanceOk': 'Средние по моторам в зависании сбалансированы.',
  'health.msg.noGyroForVibration': 'Нет GyroStream для оценки вибраций.',
  'health.msg.vibrationUnavailable': 'Спектр вибраций недоступен: {reasons}.',
  'health.msg.vibrationRmsFail':
    'RMS полосы превышает 500 град/с хотя бы по одной оси.',
  'health.msg.vibrationRmsCaution':
    'RMS полосы превышает 200 град/с хотя бы по одной оси.',
  'health.msg.vibrationPeak':
    'Найден узкополосный пик с выраженностью не менее 12 дБ.',
  'health.msg.vibrationOk': 'RMS вибраций и выраженность пиков в пределах порогов.',
  'health.msg.motorPolesMatches': 'motor_poles совпадает с ожиданием профиля.',
  'health.msg.motorPolesDiffers':
    'motor_poles отличается от ожидания профиля; проверьте перед советами по RPM-фильтру.',
  'health.msg.motorPolesUnknownProfile':
    'Профиль неизвестен; сравнить motor_poles с ожиданием нельзя.',
  'health.msg.motorPolesMissing': 'motor_poles отсутствует в аудите железа.',
  'health.msg.motorPolesMatchesHint': 'motor_poles совпадает с подсказкой профиля.',
  'health.msg.motorPolesStatus': 'статус motor_poles: {status}',

  'health.threshold.signalValidity':
    'не возрастающее время или >10% повреждённых кадров — отказ',
  'health.threshold.signalValidityMalformed': '> 10% повреждённых кадров — отказ',
  'health.threshold.signalValidityIssue': 'любая проблема разбора — предупреждение',
  'health.threshold.logDropouts':
    'разрыв > max(100 мс, 10× медианного интервала); потеря >5% времени или разрыв >1.0 с — отказ',
  'health.threshold.gyroClipping':
    '>= 0.98 от полной шкалы в >0.1% выборок в полёте — отказ; любая выборка — предупреждение',
  'health.threshold.motorSaturation':
    '>= 0.98 в >2% выборок в полёте — отказ; >0.5% — предупреждение',
  'health.threshold.motorImbalance':
    'разброс средних по моторам в подтверждённом Hover (>=1 с всего): >=0.15 — отказ, >=0.08 — предупреждение',
  'health.threshold.vibration':
    '40 Гц–0.45 fs RMS >500 град/с — отказ; >200 град/с или выраженность пика >=12 дБ — предупреждение',
  'health.threshold.motorPoles':
    'отсутствует = недостаточно данных; расхождение с ожиданием профиля = предупреждение',

  'power.hint.missingSagComp':
    'vbat_sag_compensation отсутствует в бэкапе; компенсацию просадки нельзя проверить.',
  'power.hint.missingSagCompShort': 'vbat_sag_compensation отсутствует в бэкапе.',
  'power.hint.sagWithCompOff':
    'Просадка на банку {sag} В при vbat_sag_compensation = 0. Компенсация выключена; отклик газа просядет под нагрузкой.',
  'power.hint.compActive':
    'vbat_sag_compensation = {value} активна. Она поднимает газ при просадке, но не добавляет ёмкость батареи.',
  'power.hint.tpaDisabled':
    'tpa_rate = 0: TPA отключена (0 — реальное значение, а не отсутствие).',
  'power.hint.tpaHighRate':
    'tpa_rate = {rate} при tpa_breakpoint = {breakpoint}: ослабление начинается рано и сильно. Проверьте, что оно не смягчает весь диапазон газа.',
  'power.hint.tpaIncomplete':
    'tpa_mode / tpa_rate / tpa_breakpoint неполны в бэкапе; TPA нельзя проверить.',
  'power.hint.thrustLinearHigh':
    'thrust_linear = {value} высоко: малый газ получает большой подъём. Проверьте ощущение в зависании, прежде чем повышать дальше.',
  'power.note.maxCell': 'Потолок полного заряда для этой химии.',
  'power.note.warningCell':
    'Консервативное предупреждение 1S под просадкой; проверьте перед включением.',
  'power.note.minCell': 'Консервативный нижний порог 1S; проверьте перед включением.',
  'power.warn.voltageSag1s':
    '1S сильно проседает под нагрузкой: 3.5 В/банку возможны уже в зависании. Считайте пороги предупреждения и минимума отправной точкой.',
  'power.warn.motorPoles':
    'motor_poles должен совпадать с даташитом мотора; неверное значение ломает расчёт RPM-фильтра.',

  'migration.error.sameTarget':
    'Исходная и целевая прошивки совпадают; выберите другую цель.',
  'migration.error.unsupportedPair':
    'Поддерживается только миграция BF 4.5 ↔ 2025.12/2026.12+.',
  'migration.error.noVersionHeader':
    'Заголовок `# version` не найден. Вставьте полный вывод `diff all`, чтобы проверить исходную прошивку.',
  'migration.error.sourceFamily':
    'Версия источника {version} — это {family}, а не выбранная {from}. Правила для {from} не применялись.',
  'migration.warn.saveRemoved':
    'В исходнике была строка `save`; она удалена. Вставьте, проверьте и сохраните сами.',
  'migration.warn.feedforwardConflict':
    '{section}: feedforward_jitter_factor = {jitter} и feedforward_transition = {transition} активны одновременно. Рекомендуется: set feedforward_transition = 0.',
  'migration.header.upgrade2026':
    'Обновление до 2026.12 сбрасывает настройки на умолчания. Примените этот скрипт заново после обновления.',
  'migration.header.pidUnits':
    'Вкладка PID 2026.12 показывает физические единицы, а не сырые CLI-значения. Не путайте их ([VERIFY] сопоставление сырого CLI).',
  'migration.header.dMovedForward':
    'Значения D-term перенесены (не просто переименованы). Проверьте каждую строку d_* / d_max_*.',
  'migration.header.dMovedBack':
    'Значения D-term перенесены обратно в раскладку 4.5 d_min_* / d_*. Проверьте каждую строку.',
  'migration.msg.dynamicDOff':
    'Dynamic D был выключен; наивная перестановка обнулила бы активный D!',
  'migration.msg.baseFloorToD':
    'Базовый D (пол) переходит в d_*; пиковый D — в d_max_*.',
  'migration.msg.dMaxOff':
    'D Max был выключен; активный D остаётся в d_* и не обнуляется.',
  'migration.msg.baseFloorToDMin':
    'Базовый D (пол) переходит в d_min_*; D Max — в d_*.',
  'migration.msg.debugRemoved': 'debug_mode = GYRO_SCALED удалён в 2025.12+.',
  'migration.msg.gyroScaledReplacement':
    'GYRO_SCALED больше не существует. В 2025.12+ замена — MULTI_GYRO_SCALED; она не подставляется автоматически, проверьте вручную.',
  'migration.msg.alignmentVerify':
    'Выравнивание гироскопа/платы и runtime-выравнивание — [VERIFY] между семействами. Подтвердите физическую ориентацию после обновления.',
  'migration.msg.renamedFamilies': 'Ключ переименован между семействами.',
  'migration.msg.renamedIdle':
    'Переименовано. Умолчание 550 (700 на щёточных) действует только при отсутствии ключа; вставленное значение сохраняется.',
  'migration.msg.wrongFamilyDPair':
    '{key} относится к другому семейству прошивок. Проверьте дамп и пару D вручную.',
  'migration.msg.wrongFamilyKey':
    '{key} относится к другому семейству прошивок. Проверьте, не смешан ли дамп.',
  'migration.msg.unexpectedDKey':
    'Неожиданный ключ D для этого семейства; не мигрирован.',
  'migration.msg.incompleteDPair':
    'В diff только один ключ из пары D. Второй может совпадать с умолчанием и быть опущен. Запустите `dump all` или проверьте пару D вручную.',
  'migration.msg.incompleteDPairReview':
    'Неполная пара D; запустите `dump all` или проверьте оба значения D вручную.',
  'migration.msg.invalidDPair':
    'Пара D не является конечным неотрицательным числом. Ничего не мигрировано.',
  'migration.msg.nonNumericD': 'Нечисловое или отрицательное значение D; не мигрировано.',
  'migration.msg.unexpectedKey':
    'Неожиданный ключ для этого семейства; не переименован.',
  'migration.msg.defaultSmooth45ToModern':
    'Умолчание изменилось с 25 (4.5) на 65 (2025.12+).',
  'migration.msg.defaultAveraging45ToModern':
    'Умолчание изменилось с OFF (4.5) на 2_POINT (2025.12+).',
  'migration.msg.defaultSmoothModernTo45':
    'Умолчание изменилось с 65 (2025.12+) на 25 (4.5).',
  'migration.msg.defaultAveragingModernTo45':
    'Умолчание изменилось с 2_POINT (2025.12+) на OFF (4.5).',
  'migration.msg.carriedFrom45Smooth': 'Перенесено из 4.5. Теперь умолчание 65, а не 25.',
  'migration.msg.carriedFrom45Averaging':
    'Перенесено из 4.5. Теперь умолчание 2_POINT, а не OFF.',
  'migration.msg.carriedTo45Smooth': 'Перенесено в 4.5. Теперь умолчание 25, а не 65.',
  'migration.msg.carriedTo45Averaging':
    'Перенесено в 4.5. Теперь умолчание OFF, а не 2_POINT.',
  'migration.allProfiles': 'все профили',
};
