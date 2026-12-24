/**
 * English messages: the source dictionary. `MessageKey` is derived from this
 * object, so every other locale must cover exactly these keys (a missing key
 * in `ru.ts` is a TypeScript error).
 */
export const en = {
  'app.home': 'PilotTune home',
  'app.skipToContent': 'Skip to content',
  'app.mode': 'Mode',
  'app.modeFullLoop': 'Full Loop',
  'app.modeStickFirst': 'Stick-First / Whoop',
  'app.exportSession': 'Export session',
  'app.importProject': 'Import project',
  'app.eyebrow': 'Local-first FPV tuning workbench',
  'app.title': 'Tune what you actually fly.',
  'app.lede':
    'Files stay on this device. No account, no upload, no server. Every proposed change carries its evidence, and a rollback block restores the exact old values.',
  'app.importRejected': 'Import rejected: {message} Current state is unchanged.',
  'app.importedProject':
    'Imported project with {count} session(s) (schemaVersion {schema}). The working state above is unchanged; the imported file is validated read-only evidence.',
  'app.cameraOverride': 'Camera angle override',
  'app.cameraAngle': 'Camera angle (deg, 0 valid; backup value: {value})',
  'app.cameraAbsent': 'absent',
  'app.cameraPlaceholder': 'use backup value',
  'app.footerLicense': 'Apache-2.0',
  'app.footerBrowser': 'Runs in your browser',
  'app.footerCleanRoom': 'Clean-room implementation',
  'app.language': 'Interface language',
  'app.languageToRu': 'Switch interface language to Russian',
  'app.languageToEn': 'Switch interface language to English',
  'app.share': 'Share',

  'nav.aria': 'Main sections',
  'nav.start': 'Start',
  'nav.tune': 'Tune',
  'nav.lab': 'Lab',
  'nav.tools': 'Tools',
  'nav.startShort': 'Start',
  'nav.tuneShort': 'Tune',
  'nav.labShort': 'Lab',
  'nav.toolsShort': 'Tools',

  'start.badge': '100% offline · open-source',
  'start.gateTitle': 'Safety gates',
  'start.gateLede': 'Every write recommendation passes these checks first.',
  'start.gateBackup': 'Gated diff all backup',
  'start.gateBackupNote': 'Firmware version gate before any key mapping.',
  'start.gateSession': 'Same-session identity',
  'start.gateSessionNote': 'Craft name, build date and git hash must match the log.',
  'start.gateHealth': 'Mechanical health',
  'start.gateHealthNote': 'Vibration, clipping and motor checks before aggressive tuning.',
  'start.gateCli': 'Reviewed CLI plan',
  'start.gateCliNote': 'Selected changes plus the exact rollback block.',
  'start.fullLoopTag': 'Full Loop · 5" / Blackbox',
  'start.fullLoopTitle': 'Tune from a flight log',
  'start.fullLoopBody':
    'Load a .bbl log and a matching diff all backup for FFT, mechanical health, pilot metrics, and a safe CLI plan with rollback.',
  'start.fullLoopPoint1': 'Same-session diff all gate before any write advice',
  'start.fullLoopPoint2': 'FFT, filters, power sag, pilot metrics, and health checks',
  'start.fullLoopPoint3': 'Copy selected CLI changes and the exact rollback block',
  'start.openFullLoop': 'Open Full Loop',
  'start.tryRaceDemo': 'Try 5" Race demo',
  'start.stickTag': 'Stick-First · TinyWhoop',
  'start.stickTitle': 'Tune without a Blackbox',
  'start.stickBody':
    'Audit a diff all backup, capture or import sticks, answer a short symptom form, and get safe 1S deltas and preset references.',
  'start.stickPoint1': 'Seven-item backup audit, no assumed defaults',
  'start.stickPoint2': 'Measured stick capture rates and honest low-rate warnings',
  'start.stickPoint3': 'Safe-only recommendations plus 1S preset guidance',
  'start.openStickFirst': 'Open Stick-First',
  'start.tryWhoopDemo': 'Try 1S Whoop demo',
  'start.quickMigrationTitle': 'Migrate BF 4.5 → 2026.12',
  'start.quickMigrationBody': 'Move D-term values profile by profile',
  'start.quickTrainerTitle': 'Stick Trainer',
  'start.quickTrainerBody': 'Six drills on a Mode 2 canvas HUD',
  'start.quickConductorTitle': 'Field Conductor',
  'start.quickConductorBody': 'Offline voice and beep test-pack coach',
  'start.fleetWearDemo': 'Fleet Wear Demo',

  'tune.eyebrow': 'Step-by-step workbench',
  'tune.title': 'Guided tune',
  'tune.lede': 'Input, evidence, then a reviewed CLI plan. One task at a time.',
  'tune.modeAria': 'Tune mode',
  'tune.step1': '1. Input',
  'tune.step2': '2. Analysis',
  'tune.step3': '3. Plan & CLI',
  'tune.step1Title': 'Load your inputs',
  'tune.step1Lede':
    'Start with a firmware-gated diff all backup, then add the flight data for the selected mode.',
  'tune.step2Title': 'Read the evidence',
  'tune.step2Lede':
    'One analysis view at a time. Confirm maneuver labels before relying on grouped results.',
  'tune.step3Title': 'Review your plan',
  'tune.step3Lede':
    'Select only the recommendations you understand, then copy the CLI and rollback blocks.',
  'tune.continue': 'Continue',
  'tune.back': 'Back',
  'tune.next': 'Next',
  'tune.statusClass': 'Craft class',
  'tune.statusFirmware': 'Firmware',
  'tune.statusDiff': 'Diff match',
  'tune.statusHealth': 'Health',
  'tune.statusMissing': 'not loaded',
  'tune.tabsAria': 'Analysis views',
  'tune.tabSegments': 'Segments',
  'tune.tabFft': 'FFT & Filters',
  'tune.tabPower': 'Power',
  'tune.tabPilot': 'Pilot & Curves',
  'tune.kpiHealth': 'Health',
  'tune.kpiHealthSub': 'Aggressive tuning gate',
  'tune.kpiRate': 'RX / capture rate',
  'tune.kpiRateSub': 'Measured effective rate',
  'tune.kpiPower': 'Min cell',
  'tune.kpiPowerSub': 'Battery sag evidence',
  'tune.kpiPilot': 'Pilot MDI',
  'tune.kpiPilotSub': 'Mid-range stick distribution',
  'tune.noData': 'not available yet',
  'tune.analysisRunning': 'Analysis running in Worker…',
  'tune.analysisFailed': 'Analysis failed in the DSP worker: {message}. Re-import the log and try again.',
  'tune.stickOnlySegments':
    'Segments belong to a Blackbox log. Stick-First uses the whole capture for metrics.',
  'tune.fftUnavailable':
    'FFT and filters need a parsed Blackbox log and confirmed segments; stick capture is never used as gyro data.',
  'tune.openPower': 'Open Power view',
  'tune.openPilot': 'Open Pilot & Curves',
  'tune.technicalDetails': 'Technical details',

  'lab.eyebrow': 'Explore and calibrate',
  'lab.title': 'Lab',
  'lab.lede': 'Curves, stick control, rate transfer, and power references in one focused space.',
  'lab.tabsAria': 'Lab tools',
  'lab.tabRates': 'Rates & Curves',
  'lab.tabTrainer': 'Stick Trainer',
  'lab.tabDna': 'Pilot DNA',
  'lab.tabPower': 'Power',

  'tools.eyebrow': 'Utilities and field kit',
  'tools.title': 'Tools',
  'tools.lede': 'Migration, field coaching, local fleet history, and the optional experimental FC link.',
  'tools.tabsAria': 'Tool sections',
  'tools.tabMigration': 'Migration',
  'tools.tabConductor': 'Field Conductor',
  'tools.tabFleet': 'Fleet',
  'tools.tabFc': 'FC Connect',
  'tools.sessionTitle': 'Session file',

  'common.technicalDetails': 'Technical details',
  'common.close': 'Close',
  'share.closeAria': 'Close share card',

  'technical.intro':
    'Open verification items and raw diagnostics stay out of the default workflow. Nothing is hidden permanently.',
  'technical.v1': 'V-1 · Exact BF 2026.12 Autotune CLI names — open (v0.2+ reader).',
  'technical.v2': 'V-2 · Chirp segment signature in .bbl — open (v0.2+ reader).',
  'technical.v3':
    'V-3 · .bbl header delta between 4.5 and 2026.x — open for real 2025.12 / 2026.12 logs.',
  'technical.v4': 'V-4 · Rust blackbox-log WASM support — open return path check.',
  'technical.v5':
    'V-5 · WebSerial on real Android Chrome / real Gamepad and WebHID rate — open hardware matrix.',
  'technical.v6': 'V-6 · Name collision check before publishing — checked on 2026-12-23.',
  'technical.v7':
    'V-7 · Roll+Yaw body-to-camera transform — derived from first principles, awaits simulation and signed logs.',
  'technical.v8':
    'V-8 · rcCommand / gyro / motor scale provenance — unverified scale disables dependent metrics.',
  'technical.v9':
    'V-9 · Exact Betaflight throttle-curve parity and thr_hover semantics — preview only.',

  'demo.title': 'Try it now',
  'demo.loading': 'loading demo…',
  'demo.lede': 'No files needed. Both demos use synthetic, seeded data generated in the repository.',
  'demo.race': 'Try Demo: 5" Race (BF 2026.12 binary .bbl)',
  'demo.whoop': 'Try Demo: 1S TinyWhoop (Stick-First BF 4.5)',

  'panel.backup': '1. diff all backup',
  'panel.fcConnect': 'Connect FC (WebSerial)',
  'panel.log': 'Blackbox log',
  'panel.sameSession': 'Same-session check',
  'panel.timeline': 'Flight timeline',
  'panel.fft': 'FFT noise spectrum',
  'panel.stepResponse': 'Step response',
  'panel.curves': 'Rates & throttle curves',
  'panel.power': 'Power & battery sag',
  'panel.pilotMetrics': 'Pilot metrics',
  'panel.health': 'Mechanical health check',
  'panel.stickFirst': 'Stick-First / No-blackbox mode',
  'panel.dna': 'Pilot DNA transfer',
  'panel.migration': 'diff all migration wizard',
  'panel.plan': 'Recommendations',
  'panel.fleet': 'Fleet history',
  'panel.conductor': 'Field Conductor',
  'panel.trainer': 'Stick Trainer',
  'panel.share': 'Share Team Config Card',

  'fft.group': 'Group',
  'fft.groupAll': 'All',
  'fft.groupHover': 'Hover',
  'fft.groupPunchOuts': 'Punch-outs',
  'fft.groupSplitS': 'Split-S',
  'fft.noAnalysis':
    'No analysis yet. Run the analysis after the log parses; group reports need confirmed segments for that maneuver.',
  'fft.quality': 'Quality',
  'fft.unavailable': 'FFT unavailable for this group (no confirmed segments or no gyro stream).',
  'fft.axisAria': 'PSD {axis} axis in dB over frequency in Hz, 0 to {max} Hz',
  'fft.psd': 'PSD (dB)',
  'fft.hzAxis': 'Hz →',
  'fft.hz': 'Hz',
  'fft.caption':
    'PSD per axis: linear frequency in Hz on X, magnitude in dB on Y. Peak chips below list Hz and prominence in dB.',
  'fft.overlaysAria': 'Filter and RPM overlays',
  'fft.tableSummary': 'Axis statistics',
  'fft.axis': 'Axis',
  'fft.bandRms': 'Band RMS (deg/s)',
  'fft.peaks': 'Peaks (Hz, prominence dB)',
  'fft.sampleRate':
    'Sample rate {sampleRate} Hz · {samples} samples per segment · resample {method} @ {targetRate} Hz.',
  'fft.unfilteredAvailable': 'Unfiltered gyro FFT: available.',
  'fft.unfilteredAbsent': 'Unfiltered gyro FFT: absent in this log.',
  'fft.marker.gyroLpfStatic': 'Gyro LPF1 static · {hz} Hz',
  'fft.marker.gyroLpfDynamic': 'Gyro LPF1 dynamic · {min}–{max} Hz',
  'fft.marker.dynNotch': 'Dynamic notch{count} · {min}–{max} Hz',
  'fft.marker.rpmBand': 'RPM filter band{details} · {min}–{max} Hz',
  'fft.marker.poles': '{value} poles',
  'fft.marker.harmonics': '{value} harmonics',
  'fft.marker.motorPolesNote': 'Motor poles · {value} (no RPM band configured)',
  'fft.marker.rpmLpf': 'RPM filter LPF · {hz} Hz',

  'step.noAnalysis': 'No analysis yet. Step response uses SetpointStream → GyroStream only.',
  'step.quality': 'Quality',
  'step.activeWindows': '{count} active windows of {window} s (stride {stride} s)',
  'step.axis': 'Axis',
  'step.delay': 'Delay (ms)',
  'step.rise': 'Rise (ms)',
  'step.overshoot': 'Overshoot (%)',
  'step.bandwidth': 'Bandwidth (Hz)',
  'step.trackingRms': 'Tracking RMS (deg/s)',
  'step.coherence': 'Coherence',
  'step.unavailable': 'unavailable',
  'step.unavailableMsg':
    'Step response unavailable: it requires both setpoint and gyro streams and at least one confirmed segment.',

  'conductor.offline':
    'Offline voice/beep coach for the test pack. No network, no account, no files.',
  'conductor.preset': 'Preset',
  'conductor.presetAria': 'Test-pack preset',
  'conductor.sound': 'Sound',
  'conductor.soundAria': 'Sound mode',
  'conductor.soundVoiceBeeps': 'Voice + Beeps',
  'conductor.soundBeeps': 'Beeps only',
  'conductor.soundSilent': 'Silent visual',
  'conductor.volume': 'Volume {pct}%',
  'conductor.volumeAria': 'Conductor volume',
  'conductor.keepScreenOn': 'Keep screen on',
  'conductor.wakeUnavailable':
    'Screen wake lock is not available in this browser. The conductor still runs.',
  'conductor.wakeRefused': 'Screen wake lock was refused; the screen may dim.',
  'conductor.statusReady': 'Ready',
  'conductor.statusFlying': 'Flying',
  'conductor.statusPaused': 'Paused',
  'conductor.statusComplete': 'Complete',
  'conductor.start': 'Start',
  'conductor.pause': 'Pause',
  'conductor.resume': 'Resume',
  'conductor.restart': 'Restart',
  'conductor.prev': 'Prev',
  'conductor.skip': 'Skip',
  'conductor.stop': 'Stop',
  'conductor.prevAria': 'Previous step',
  'conductor.skipAria': 'Skip step',
  'conductor.stopAria': 'Stop and reset',
  'conductor.restartAria': 'Restart test pack',
  'conductor.step': 'Step {counter}',
  'conductor.pressStart': 'Press Start.',
  'conductor.secondsLeft': '{seconds} seconds left in this step',
  'conductor.progressAria': 'Test pack {percent} percent complete',
  'conductor.total': 'Total {elapsed} / {total}',
  'conductor.next': 'Next: {label}',
  'conductor.disarmSave': 'Disarm & save log',
  'conductor.copyChecklist': 'Copy pocket checklist',
  'conductor.copied': 'Pocket checklist copied.',
  'conductor.clipboardUnavailable': 'Clipboard unavailable; select the checklist below.',
  'conductor.editDurations': 'Edit step durations',
  'conductor.durationAria': '{label} duration in seconds',
  'conductor.durationNote':
    'Minimums keep each maneuver long enough to be useful. Non-finite or too-small values clamp to the minimum.',
  'conductor.afterLandingBefore': 'After landing, load the .bbl and diff all into ',
  'conductor.fullLoopLink': 'Full Loop',
  'conductor.afterLandingAfter': ' for the next tune.',
  'conductor.presetRace5': '5" Race (~75s)',
  'conductor.presetTinywhoop1s': '1S TinyWhoop (~55s)',
  'conductor.safetyTinywhoop':
    'Indoor whoop: mind the ceiling and people. Keep Punch-outs and Split-S shallow.',
  'conductor.step.arm-takeoff.label': 'Arm & takeoff',
  'conductor.step.arm-takeoff.hint': 'Arm, check modes, and take off to a stable hover at 2-3 m.',
  'conductor.step.hover.label': 'Hover',
  'conductor.step.hover.hint': 'Hold a steady hover. Correct gently, no big inputs.',
  'conductor.step.slow-throttle-sweeps.label': 'Slow throttle sweeps',
  'conductor.step.slow-throttle-sweeps.hint': 'Sweep throttle slowly up and down. Keep it smooth.',
  'conductor.step.snap-rolls.label': 'Snap rolls',
  'conductor.step.snap-rolls.hint': 'Sharp roll flicks, then return to level.',
  'conductor.step.snap-flips.label': 'Snap flips',
  'conductor.step.snap-flips.hint': 'Sharp pitch flips. Small, crisp inputs.',
  'conductor.step.yaw-spins.label': 'Yaw spins',
  'conductor.step.yaw-spins.hint': 'Full yaw one way, then the other. Hold altitude.',
  'conductor.step.punch-outs.label': 'Punch-outs',
  'conductor.step.punch-outs.hint': 'Punch throttle, climb, then settle. Watch altitude.',
  'conductor.step.split-s.label': 'Split-S',
  'conductor.step.split-s.hint': 'Climb, roll, pull through, and exit level. Keep it high.',
  'conductor.step.land.label': 'Land',
  'conductor.step.land.hint': 'Fly back, line up, and touch down gently.',
  'conductor.step.disarm-save.label': 'Disarm & save log',
  'conductor.step.disarm-save.hint': 'Disarm. Save the .bbl and capture diff all.',

  'trainer.badge': '2D canvas · Mode 2',
  'trainer.canvas.left': 'LEFT',
  'trainer.canvas.right': 'RIGHT',
  'trainer.canvas.thrYaw': 'THR / YAW',
  'trainer.canvas.pitchRoll': 'PITCH / ROLL',
  'trainer.canvas.zones': 'stick zones: 0-30 / 30-70 / 70-100%',
  'trainer.canvas.thr': 'THR',
  'trainer.canvas.yaw': 'YAW',
  'trainer.intro':
    'Six short clean-room drills: Center Hold (CPR), Throttle Sweep, Snap Stops (CMV), Gate Slalom (MDI), Yaw Turns, and Free Warmup. Every run records a real RawStickStream with measured rates, never a nominal 1000 Hz.',
  'trainer.exercise': 'Exercise',
  'trainer.inputSource': 'Input source',
  'trainer.inputAria': 'Trainer input source',
  'trainer.sourceDemo': 'Demo Input (Pointer / Keys)',
  'trainer.sourceGamepad': 'Gamepad (USB radio)',
  'trainer.sourceWebhid': 'WebHID (experimental)',
  'trainer.connectHid': 'Connect WebHID',
  'trainer.demoWarning':
    'Demo input demonstrates the UI only. Pointer and keys do not replace a real radio for rate calibration.',
  'trainer.webhidWarning':
    'WebHID is experimental: the report layout is device-specific.',
  'trainer.webhidStatus': 'Status: {status}.',
  'trainer.webhidUnavailable':
    'WebHID is not available in this browser (feature-detected as hid in navigator).',
  'trainer.poll': 'Poll: {rate}',
  'trainer.update': 'Unique updates: {rate}',
  'trainer.lowRateChip': '< 100 Hz: tremor disabled, CMV degraded',
  'trainer.rateOk': 'rate ok',
  'trainer.start': 'Start',
  'trainer.fullSession': 'Run Full Session',
  'trainer.pause': 'Pause',
  'trainer.resume': 'Resume',
  'trainer.skip': 'Skip',
  'trainer.stop': 'Stop',
  'trainer.reset': 'Reset',
  'trainer.apply': 'Apply capture to session',
  'trainer.nothingRecorded': 'Nothing recorded yet: run an exercise first.',
  'trainer.appliedDemo':
    'Applied demo capture to the session (marked demo). Pointer/keys is not radio calibration data.',
  'trainer.applied':
    'Applied trainer capture to the session: pilot metrics and the MDI heatmap are updated.',
  'trainer.fullSessionOption': 'Full Session (all six)',
  'trainer.exerciseOption': '{title} ({seconds} s)',
  'trainer.readoutNoExercise': 'No exercise running.',
  'trainer.readout':
    '{title}: {elapsed} / {duration} s · RMS {rms} · in zone {inZone}% · overall {overall}%',
  'trainer.canvasAria':
    '2D stick trainer canvas with Mode 2 stick indicators. Exercise: {exercise}. Target coordinates and your stick position are drawn live.',
  'trainer.none': 'none',
  'trainer.recordedSource':
    'Recorded source: {source} · Mode 2 mapping: left stick throttle/yaw, right stick pitch/roll.',
  'trainer.demoSource': 'demo transport (labelled demo)',
  'trainer.ex.center-hold.title': 'Center Hold',
  'trainer.ex.center-hold.description': 'Hold the crosshair inside the small center ring (checks CPR).',
  'trainer.ex.throttle-sweep.title': 'Throttle Sweep',
  'trainer.ex.throttle-sweep.description': 'Track the throttle marker smoothly 15% -> 85% -> 15%.',
  'trainer.ex.snap-stops.title': 'Snap Stops',
  'trainer.ex.snap-stops.description':
    'The target jumps sides; transition sharply and stop exactly (CMV).',
  'trainer.ex.gate-slalom.title': 'Gate Slalom',
  'trainer.ex.gate-slalom.description':
    'Weave smoothly through moving 2D gates in the 30-70% MDI band.',
  'trainer.ex.yaw-turns.title': 'Yaw Turns',
  'trainer.ex.yaw-turns.description': 'Hold and change yaw rate to follow the running target.',
  'trainer.ex.free-warmup.title': 'Free Warmup',
  'trainer.ex.free-warmup.description': 'Free flight with a live trail and stick-zone bars.',

  'plan.craftProfile': 'Craft profile',
  'plan.blocked': 'Blocked.',
  'plan.build': 'Build change plan',
  'plan.rebuild': 'Rebuild plan',
  'plan.analysisBusy': 'analysis running',
  'plan.staleBlocked':
    'Evidence changed after this plan was built. The old plan is hidden and cannot be copied, shared, or applied. Rebuild the plan.',
  'plan.writeRecommendations': 'write recommendations',
  'plan.writeAllowed': 'allowed',
  'plan.writeBlocked': 'blocked',
  'plan.firmware': 'firmware',
  'plan.tableCaption': 'Proposed setting changes',
  'plan.colInclude': 'Include',
  'plan.colKey': 'Key',
  'plan.colOld': 'Old',
  'plan.colNew': 'New',
  'plan.colWhy': 'Why',
  'plan.colConfidence': 'Confidence',
  'plan.colClamp': 'Clamp',
  'plan.includeAria': 'Include recommendation for {key}',
  'plan.risk': '{risk} risk',
  'plan.clamped': 'clamped (requested {value})',
  'plan.no': 'no',
  'plan.noDeltas':
    'No deltas. The plan ran its rules; every proposal was skipped, tied, or unevaluable — see diagnostics.',
  'plan.selected': '{selected} of {total} selected',
  'plan.selectAll': 'Select all',
  'plan.none': 'None',
  'plan.diagnostics': 'Diagnostics (non-blocking)',
  'plan.noDiagnostics': 'No diagnostics.',
  'plan.pairedUnchecked': 'Paired rule unchecked.',
  'plan.cliHeading': 'CLI ({count} selected)',
  'plan.rollbackHeading': 'Rollback CLI',
  'plan.noSelection': 'No recommendations selected.',
  'plan.copyCli': 'Copy CLI',
  'plan.copyRollback': 'Copy Rollback CLI',
  'plan.cardListAria': 'Recommended settings changes',
  'plan.summaryHint': 'Only selected changes are copied.',
  'plan.reasonCode': 'Reason code',
  'plan.technicalDetails': 'Technical details',
  'plan.gateFirmware': 'Firmware version was rejected by the version gate.',
  'plan.gateBackup': 'No gated diff all backup loaded.',
  'plan.gateLog': 'No Blackbox log parsed yet.',
  'plan.gateSameSession': 'Same-session gate status: {status}.',
  'plan.gateAudit': 'No Stick-First audit yet.',
  'plan.gateCapture': 'No stick capture recorded.',
  'plan.gateCaptureShort': 'Stick capture is too short; metrics are insufficient.',
  'plan.gateQuestionnaire': 'Flight symptom questionnaire is not saved.',
  'plan.blockerBackupMissing': 'No gated diff all backup loaded; no plan can be built.',
  'plan.pairedWarning':
    'feedforward_jitter_factor is selected without feedforward_transition = 0. Keep the safety reset selected or uncheck both.',
  'risk.low': 'low',
  'risk.medium': 'medium',
  'risk.high': 'high',
  'plan.clipboardUnavailable':
    'Clipboard API is unavailable in this browser context. Copy buttons will show selectable text instead.',
  'plan.copied': 'Copied to clipboard.',
  'plan.fallback': 'Clipboard permission denied — select the text below and copy manually.',
  'plan.cliBlock': 'CLI block',
  'plan.rollbackBlock': 'Rollback block',
  'plan.pasteNote':
    'Paste into the Betaflight CLI yourself. PilotTune never writes to a flight controller. Apply → test → re-log.',
  'plan.gatesPassed': 'Gates passed. Build the plan to see deltas with reasons, confidence, and risk.',
  'plan.cliPreviewAria': 'Selected CLI commands',
  'plan.rollbackPreviewAria': 'Selected rollback CLI commands',

  'share.lede':
    'A 1200×630 team card as PNG plus a compact link. Both carry only small validated fields: no raw .bbl and no raw diff all.',
  'share.canvasAria':
    'Preview of the PilotTune team config card: craft, firmware, camera angle, Actual Rates, health badge and selected deltas.',
  'share.download': 'Download PNG',
  'share.copyLink': 'Copy share link',
  'share.copied': 'Share link copied.',
  'share.fallback': 'Clipboard unavailable; select the link below.',
  'share.invalid': 'Could not create the share link: {message}',
  'share.noRaw': 'The card and the link contain no raw .bbl and no diff all text.',
  'share.linkAria': 'Shareable config link',
  'share.bannerTitle': 'Shared config link detected',
  'share.bannerSummary':
    'Class {craftClass} · BF {version} · camera {angle} · {rates} · {deltas} delta(s)',
  'share.bannerRates': 'Actual Rates present',
  'share.bannerNoRates': 'no rates',
  'share.bannerLoad': 'Load into preview',
  'share.bannerToDna': 'Send to DNA Transfer',
  'share.bannerDismiss': 'Dismiss',
  'share.bannerInvalid': 'This shared link is invalid: {message} Nothing was changed.',
  'share.unknown': 'unknown',
  'share.dnaLoaded': 'Shared config rates loaded into DNA Transfer (source class and angle applied).',
  'share.dnaNoRates': 'The shared config has no Actual Rates; DNA Transfer keeps its current values.',
  'share.degrees': '{deg} deg',

  'reason.BACKUP_MISSING.title': 'No backup loaded',
  'reason.BACKUP_MISSING.why':
    'A plan needs a firmware-gated diff all backup. Load one before building changes.',
  'reason.FF_TRANSITION_RESET_FOR_JITTER.title': 'Feedforward transition reset',
  'reason.FF_TRANSITION_RESET_FOR_JITTER.why':
    'Jitter compensation is active while transition is non-zero. Setting transition to 0 stops feedforward from spiking on stick reversals.',
  'reason.D_BASE_PEAK_RENAME.title': 'D-term key renamed',
  'reason.D_BASE_PEAK_RENAME.why':
    'This firmware family names the base and peak D-term differently. The value is the same; only the CLI key changes.',
  'reason.MECHANICAL_HEALTH_BLOCK.title': 'Mechanical health block',
  'reason.MECHANICAL_HEALTH_BLOCK.why':
    'A vibration, clipping, dropout or motor check did not pass. Aggressive tuning would amplify a hardware problem.',
  'reason.SAME_SESSION_MISMATCH.title': 'Backup and log differ',
  'reason.SAME_SESSION_MISMATCH.why':
    'The backup and log disagree on craft identity. Changes could land on the wrong configuration.',
  'reason.SAME_SESSION_INSUFFICIENT_IDENTITY.title': 'Not enough identity',
  'reason.SAME_SESSION_INSUFFICIENT_IDENTITY.why':
    'Craft name, build date or git hash is missing, so the backup and log cannot be proven to belong together.',
  'reason.MISSING_CLI_VALUE.title': 'Setting missing in backup',
  'reason.MISSING_CLI_VALUE.why':
    'The key is absent from the backup. PilotTune never assumes a default, so the related rule is skipped.',
  'reason.STEP_LIMIT_CLAMPED.title': 'Step limit applied',
  'reason.STEP_LIMIT_CLAMPED.why':
    'The rule asked for a larger change than the hard per-axis step cap allows. The safe capped value is proposed.',
  'reason.D_GAIN_STEP_CLAMPED.title': 'D gain step limit applied',
  'reason.D_GAIN_STEP_CLAMPED.why':
    'The requested D-term change was reduced to the hard step cap to avoid a sudden jump in D gain.',
  'reason.FILTER_STEP_CLAMPED.title': 'Filter step limit applied',
  'reason.FILTER_STEP_CLAMPED.why':
    'The requested filter change was reduced to the hard cap so one plan cannot move a filter too far.',
  'reason.FEEDFORWARD_STEP_CLAMPED.title': 'Feedforward step limit applied',
  'reason.FEEDFORWARD_STEP_CLAMPED.why':
    'The requested feedforward change was reduced to the hard cap to keep stick response predictable.',
  'reason.PI_STEP_CLAMPED.title': 'PI step limit applied',
  'reason.PI_STEP_CLAMPED.why':
    'The requested P or I change was reduced to the hard cap so the plan stays inside the safe step budget.',
  'reason.LOW_EFFECTIVE_RX_RATE.title': 'Low RC update rate',
  'reason.LOW_EFFECTIVE_RX_RATE.why':
    'Stick updates arrive slowly. Tremor analysis is disabled and camera-movement metrics are marked degraded.',
  'reason.MOTOR_POLES_REVIEW.title': 'Motor poles look off',
  'reason.MOTOR_POLES_REVIEW.why':
    'motor_poles does not match the craft profile hint. RPM-filter advice needs the real pole count.',
  'reason.RPM_FILTER_MOTOR_POLES.title': 'RPM filter needs motor poles',
  'reason.RPM_FILTER_MOTOR_POLES.why':
    'Motor poles are not confirmed, so RPM-filter changes are suppressed until the hardware audit is clean.',
  'reason.CONFLICT_NO_CHANGE.title': 'Rules conflict',
  'reason.CONFLICT_NO_CHANGE.why':
    'Two rules proposed different changes for the same key and no safe winner exists. Nothing is changed.',
  'reason.PROFILE_WEIGHT_DECISION.title': 'Profile weighting',
  'reason.PROFILE_WEIGHT_DECISION.why':
    'This proposal comes from the selected craft profile weights, not from a safety guardrail. Review it with that in mind.',
  'reason.NO_CONFIRMED_SEGMENTS.title': 'No confirmed flight segments',
  'reason.NO_CONFIRMED_SEGMENTS.why':
    'No maneuver labels are confirmed, so the analysis has less targeted evidence. Confirm segments for sharper advice.',

  'common.none': 'none',
  'common.unknown': 'unknown',
  'common.missing': 'missing',
  'common.unavailable': 'unavailable',
  'common.hzUnit': 'Hz',
  'common.hz': '{value} Hz',
  'common.seconds': '{value} s',
  'common.degPerSec': 'deg/s',
  'common.stickPct': 'Stick % →',
  'common.reviewBeforePaste': 'review before pasting · save diff all first',
  'common.previewOnly': 'preview only · save diff all first',

  'status.ok': 'ok',
  'status.degraded': 'degraded',
  'status.disabled': 'disabled',
  'status.missing': 'missing',
  'status.pass': 'pass',
  'status.caution': 'caution',
  'status.fail': 'fail',
  'status.insufficient-data': 'insufficient-data',
  'status.present': 'present',
  'status.verified': 'verified',
  'status.mismatch': 'mismatch',
  'status.firmware-mismatch': 'firmware-mismatch',
  'status.insufficient-identity': 'insufficient-identity',
  'status.missing-backup': 'missing-backup',
  'status.not-applicable-stick-first': 'not-applicable-stick-first',
  'status.warn': 'warn',
  'status.insufficient': 'insufficient',

  'backup.hashing': 'hashing…',
  'backup.pasteLabel': 'Paste `diff all` output',
  'backup.parse': 'Parse pasted backup',
  'backup.loadFile': 'Load .txt file',
  'backup.empty':
    'No backup loaded. Parsing runs the firmware version gate before anything else.',
  'backup.unsupportedTitle': 'Unsupported firmware version.',
  'backup.rawVersion': 'Raw version:',
  'backup.gateCode': '— gate code',
  'backup.rejectionNote': 'No further processing happens for this backup.',
  'backup.firmware': 'Firmware',
  'backup.family': '(family {family})',
  'backup.craftName': 'Craft name',
  'backup.buildDate': 'Build date',
  'backup.gitHash': 'Git hash',
  'backup.sha256': 'Backup SHA-256',

  'log.parsing': 'parsing…',
  'log.chooseFile': 'Choose log file',
  'log.abortParse': 'Abort parse',
  'log.empty':
    'No log loaded. The log streams in 1 MiB chunks through a Web Worker; the main thread stays responsive.',
  'log.aborted': 'Parse aborted by the user.',
  'log.rejected': 'Log rejected.',
  'log.rawVersion': 'raw version',
  'log.progressAria': 'Parsing log in worker',
  'log.parsingProgress':
    'Parsing in Worker · frames received so far: {frames} · 1 MiB chunks, main thread free',
  'log.file': 'File',
  'log.logFirmware': 'Log firmware',
  'log.frames': 'Frames',
  'log.duration': 'Duration',
  'log.parseIssues': 'Parse issues',
  'log.fileSha': 'File SHA-256',
  'log.retentionLimited':
    'This log is too large to keep all decoded frames safely in memory. Parsing summaries are shown, but analysis is disabled for this file; split the log or use a smaller flight extract.',
  'log.flightInside': 'Flight inside this file ({count} sessions)',
  'log.selectFlightAria': 'Select flight inside this log',
  'log.recompute': 'Recompute analysis',
  'log.run': 'Run analysis',
  'log.computing': 'computing in worker…',
  'log.bytes': 'bytes',
  'log.flight': 'Flight',
  'log.sampleRate': 'Sample rate',
  'log.maxThrottle': 'Max throttle',
  'log.minVbat': 'Min vbat',
  'log.maxGyro': 'Max gyro',
  'log.optionFlight': 'Flight {index}',
  'log.optionFrames': '{count} frames',

  'sameSession.empty': 'Load a diff all backup and a log to compare their identity.',
  'sameSession.verified':
    'Backup and log identity agree on at least one field with no contradictions. Write recommendations are allowed once the other gates pass.',
  'sameSession.blockedBefore': 'Write recommendations are blocked: status',
  'sameSession.blockedAfter': '. No CLI block will be generated.',
  'sameSession.caption': 'Identity fields of the backup and the log',
  'sameSession.field': 'Field',
  'sameSession.backup': 'Backup',
  'sameSession.log': 'Log',
  'sameSession.result': 'Result',
  'sameSession.backupSha': 'Backup SHA-256',
  'sameSession.missingOneSide': 'missing on one side',
  'sameSession.match': '✓ match',
  'sameSession.mismatch': '✗ mismatch',

  'health.empty': 'No health evidence yet.',
  'health.emptyStickFirst': 'Load a diff all backup first.',
  'health.emptyFullLoop': 'Run the analysis after the log parses.',
  'health.scope': 'Scope',
  'health.aggressiveTuning': 'aggressive tuning',
  'health.allowed': 'allowed',
  'health.blocked': 'blocked',
  'health.colCheck': 'Check',
  'health.colStatus': 'Status',
  'health.colMeasured': 'Measured',
  'health.colThreshold': 'Threshold',
  'health.colMessage': 'Message',
  'health.stickFirstNote':
    'Stick-First health is always insufficient-data: no flight-dynamics evidence exists, so aggressive rules never run in this mode.',

  'stickFirst.auditTitle': 'Backup audit',
  'stickFirst.auditEmpty':
    'Load a `diff all` backup above. The audit checks seven required items and never fills missing values with defaults.',
  'stickFirst.colItem': 'Item',
  'stickFirst.colPresence': 'Presence',
  'stickFirst.colRawSummary': 'Raw summary',
  'stickFirst.colCliKeys': 'CLI keys',
  'stickFirst.captureTitle': 'Stick capture',
  'stickFirst.startGamepad': 'Start capture (Gamepad)',
  'stickFirst.startWebhid': 'Start capture (WebHID)',
  'stickFirst.stop': 'Stop capture',
  'stickFirst.importJson': 'Import capture JSON',
  'stickFirst.webhidUnavailableBefore':
    'WebHID is not available in this browser (feature-detected as ',
  'stickFirst.webhidUnavailableAfter':
    '). Gamepad capture and capture JSON import still work.',
  'stickFirst.webhidStatus': 'WebHID status:',
  'stickFirst.recording':
    'Recording… {samples} samples over {elapsed} s. Browser poll: {poll} · unique axis updates: {update}.',
  'stickFirst.insufficient':
    'Capture is shorter than 1.0 s — the session is insufficient; metrics stay disabled and no plan can be built.',
  'stickFirst.samples': 'Samples',
  'stickFirst.duration': 'Duration',
  'stickFirst.pollRate': 'Browser poll rate',
  'stickFirst.uniqueUpdates': 'Unique axis updates',
  'stickFirst.lowRateChip': '< 100 Hz unique updates: tremor disabled, CMV degraded',
  'stickFirst.rateOk': 'rate ok',
  'stickFirst.computeMetrics': 'Compute stick metrics',

  'questionnaire.symptom.propwash': 'Propwash',
  'questionnaire.symptom.high-frequency-oscillation': 'High-frequency oscillation',
  'questionnaire.symptom.low-frequency-wobble': 'Low-frequency wobble',
  'questionnaire.symptom.hot-motors': 'Hot motors',
  'questionnaire.symptom.weak-punch': 'Weak punch',
  'questionnaire.symptom.yaw-twitch': 'Yaw twitch',
  'questionnaire.symptom.throttle-nonlinearity': 'Throttle nonlinearity',
  'questionnaire.symptom.desync-or-dropout': 'Desync or dropout',
  'questionnaire.symptom.other': 'Other',
  'questionnaire.goal.racing-precision': 'Racing precision',
  'questionnaire.goal.freestyle-flow': 'Freestyle flow',
  'questionnaire.goal.indoor-control': 'Indoor control',
  'questionnaire.goal.other': 'Other',
  'questionnaire.symptomsTitle': 'Flight symptoms',
  'questionnaire.symptomsLegend': 'Flight symptoms with severity',
  'questionnaire.severity': 'Severity',
  'questionnaire.severity.mild': 'mild',
  'questionnaire.severity.moderate': 'moderate',
  'questionnaire.severity.severe': 'severe',
  'questionnaire.notes': 'Notes',
  'questionnaire.goalsTitle': 'Goals',
  'questionnaire.goalsLegend': 'Flight goals',
  'questionnaire.otherNotes': 'Other notes',
  'questionnaire.save': 'Save questionnaire',
  'questionnaire.saved': 'saved',

  'migration.ledeBefore':
    'Moves D-term values profile by profile (not a rename-only swap), keeps ',
  'migration.ledeBetween': ' / ',
  'migration.ledeAfter':
    ' ownership, and flags every unconfirmed key for manual review. Nothing is saved or written to the FC.',
  'migration.chip': 'diff all in, CLI out',
  'migration.targetFirmware': 'Target firmware',
  'migration.targetFirmwareAria': 'Target firmware for the migration',
  'migration.tryDemo': 'Try Demo: BF 4.5 diff',
  'migration.loadFile': 'Load diff all file',
  'migration.pasteLabel': 'Paste BF 4.5 `diff all` output',
  'migration.pasteAria': 'Paste BF 4.5 diff all output for migration',
  'migration.blocked': 'Migration blocked.',
  'migration.copyCli': 'Copy migrated CLI',
  'migration.saveManual': 'save is manual',
  'migration.copyNoteCopied':
    'Migrated CLI copied. Review every flagged line before pasting.',
  'migration.copyNoteFallback': 'Clipboard unavailable; select the script below.',
  'migration.caption': '{title} during migration',
  'migration.tableRenamed': 'Renamed / Value-Moved',
  'migration.tableRemoved': 'Removed',
  'migration.tableManual': 'Manual Review',
  'migration.tableDefaults': 'Default Shifts',
  'migration.colSection': 'Section',
  'migration.colKey': 'Key',
  'migration.colOld': 'Old',
  'migration.colNew': 'New',
  'migration.colNote': 'Note',
  'migration.scriptSummary': 'Migrated CLI script (preview)',
  'migration.scriptAria': 'Migrated CLI script',

  'dna.presetRace': '5" Race 55°',
  'dna.presetFreestyle': '5" Freestyle 30°',
  'dna.presetWhoop': 'TinyWhoop 25°',
  'dna.presetCustom': 'Custom',
  'dna.originSession': 'session rates',
  'dna.originImported': 'imported DNA',
  'dna.originExample': 'example rates',
  'dna.lede':
    'Carry Actual Rates between quad classes and camera angles. The tilt geometry is a first-principles convention, not a substitute for flight feel — see Technical details.',
  'dna.useSession': 'Use current session rates',
  'dna.exportJson': 'Export DNA JSON',
  'dna.importJson': 'Import DNA JSON',
  'dna.importAria': 'Import Pilot DNA JSON',
  'dna.dnaErrorBefore': 'DNA import rejected:',
  'dna.dnaErrorAfter': 'Current rates are unchanged.',
  'dna.sourcePreset': 'Source preset',
  'dna.sourcePresetAria': 'Source class and camera-angle preset',
  'dna.targetPreset': 'Target preset',
  'dna.targetPresetAria': 'Target class and camera-angle preset',
  'dna.sourceAngle': 'Source angle · {deg}°',
  'dna.sourceAngleAria': 'Source camera angle in degrees',
  'dna.targetAngle': 'Target angle · {deg}°',
  'dna.targetAngleAria': 'Target camera angle in degrees',
  'dna.blend': 'Tilt compensation blend · {pct}%',
  'dna.blendAria': 'Tilt compensation blend percent',
  'dna.centerScale': 'Center scale · {value}×',
  'dna.centerScaleAria': 'Center sensitivity multiplier',
  'dna.maxScale': 'Max scale · {value}×',
  'dna.maxScaleAria': 'Maximum rate multiplier',
  'dna.chartTitle': 'Source (solid) vs target (dashed)',
  'dna.chartAria':
    '{axis} Actual Rates, stick percent horizontal, degrees per second vertical. Solid line is the source, dashed is the transferred target. Vertical range plus or minus {max} degrees per second.',
  'dna.chartCaption': '{axis} · ±{max} deg/s · {center} center, {maxRate} max',
  'dna.legendSource': 'Source',
  'dna.legendTarget': 'Target',
  'dna.beforeAfter': 'Before → after',
  'dna.yawScale': 'yaw scale {scale} (physical {physical}, blend {blend}%)',
  'dna.clamped': 'clamped',
  'dna.withinCorridor': 'within corridor',
  'dna.tableAria': 'Pilot DNA rate comparison, before and after',
  'dna.colAxis': 'Axis',
  'dna.colCenter': 'Center deg/s',
  'dna.colMax': 'Max deg/s',
  'dna.colExpo': 'Expo %',
  'dna.colYawRoll': 'yaw/roll',
  'dna.warningsAria': 'Transfer warnings',
  'dna.caption':
    'Yaw projection from a flat coordinated turn. Camera angles are clamped to 5–75° for the formula and the yaw scale to 0.6–1.8. Class labels are metadata; only the visible scale sliders change the rates. See Technical details for open verification items.',
  'dna.copyCli': 'Copy Target CLI',
  'dna.copyNoteCopied':
    'Target CLI copied. Review before pasting: save `diff all` first.',
  'dna.copyNoteFallback':
    'Clipboard unavailable; select the target CLI text below.',
  'dna.targetCliAria': 'Target rates CLI',
  'dna.needBackup': 'Load a gated `diff all` backup first.',
  'dna.onlyActual': 'rates_type is {type}. Only ACTUAL rates can be transferred.',
  'dna.incomplete': 'roll/pitch/yaw Actual Rates are incomplete in this backup.',
  'dna.loadedWithAngle':
    'Loaded session rates and camera angle {deg}° ({source}).',
  'dna.loadedNoAngle':
    'Loaded session rates. Camera angle is absent: set the source angle manually.',
  'dna.exported':
    'Pilot DNA exported. It contains rates, class and camera angle only: no log or backup text.',
  'dna.importReadError': 'The file could not be read.',
  'dna.imported': 'Pilot DNA imported. The backup and plan are unchanged.',

  'fleet.chip': 'IndexedDB · stays on this device',
  'fleet.loading': 'Opening local storage…',
  'fleet.unavailable':
    'IndexedDB is unavailable or blocked (private window?). Fleet history is disabled; JSON export/import above still works.',
  'fleet.quadName': 'Quad name',
  'fleet.quadNamePlaceholder': 'e.g. Race quad #1',
  'fleet.class': 'Class',
  'fleet.notes': 'Notes',
  'fleet.notesPlaceholder': 'motors, props, frame…',
  'fleet.addQuad': 'Add quad',
  'fleet.activeQuad': 'Active quad',
  'fleet.selectPlaceholder': 'select…',
  'fleet.saveCurrent': 'Save current session to garage',
  'fleet.exportGarage': 'Export garage JSON',
  'fleet.addImported': 'Add imported project to garage',
  'fleet.quadsTitle': 'Quads',
  'fleet.quadsEmpty': 'No quads yet. Add one above.',
  'fleet.quadsCaption': 'Saved quads and their sessions',
  'fleet.colQuad': 'Quad',
  'fleet.colClass': 'Class',
  'fleet.colSessions': 'Sessions',
  'fleet.colActions': 'Actions',
  'fleet.deleteQuad': 'Delete quad',
  'fleet.sessionsTitle': 'Saved sessions',
  'fleet.sessionsEmpty': 'No saved sessions yet.',
  'fleet.sessionsCaption': 'Saved sessions',
  'fleet.colSaved': 'Saved',
  'fleet.colMode': 'Mode',
  'fleet.colFft': 'FFT',
  'fleet.fftNone': 'none',
  'fleet.fftSnapshot': 'snapshot',
  'fleet.open': 'Open',
  'fleet.delete': 'Delete',
  'fleet.openedTitle': 'Opened session',
  'fleet.modeProfile': 'Mode / profile',
  'fleet.planDeltas': 'Plan deltas',
  'fleet.recordId': 'Record id',
  'fleet.backupSha': 'Backup SHA-256',
  'fleet.exportThis': 'Export this session JSON',
  'fleet.compareTitle': 'Wear / noise comparison',
  'fleet.tryDemo': 'Try Demo: Fleet Wear Compare',
  'fleet.demoHint':
    'Seeds one demo quad with a fresh and a worn-bearing session.',
  'fleet.compareLabel': 'Compare latest two sessions of',
  'fleet.compareEmpty':
    'Save at least two sessions with FFT data for this quad to compare noise.',
  'fleet.statusLabel': 'Status:',
  'fleet.warnThreshold': '· warn threshold {db} dB',
  'fleet.insufficientFft': 'Insufficient FFT data in one of the sessions.',
  'fleet.chartAria':
    'Noise change by band and axis in dB, worn session minus fresh session',
  'fleet.tableCaption': 'Noise delta by band and axis',
  'fleet.colBand': 'Band',
  'fleet.colAxis': 'Axis',
  'fleet.colPreviousDb': 'Previous dB',
  'fleet.colCurrentDb': 'Current dB',
  'fleet.colDelta': 'Delta',
  'fleet.colStatus': 'Status',
  'fleet.clearAll': 'Clear all local data',
  'fleet.confirmDeleteSession': 'Delete this saved session?',
  'fleet.confirmDeleteQuad':
    'Delete "{name}" and all its saved sessions?',
  'fleet.confirmClearAll':
    'Delete every quad and saved session on this device?',
  'fleet.noticeDemoLoaded':
    'Fleet wear demo loaded: fresh vs worn bearing (+12–18 dB around 350 Hz).',
  'fleet.noticeDemoUnavailable':
    'IndexedDB is unavailable, so the wear demo cannot be saved.',
  'fleet.noticeQuadAdded': 'Quad "{name}" added.',
  'fleet.noticeNothingToSave':
    'Nothing to save yet: load a backup or a log first.',
  'fleet.noticeAddQuadFirst': 'Add or select a quad first.',
  'fleet.noticeSavedNoFft':
    'Session saved (no FFT snapshot in this session).',
  'fleet.noticeSavedWithFft': 'Session saved with a compact FFT snapshot.',
  'fleet.noticeSessionDeleted': 'Session deleted.',
  'fleet.noticeQuadDeleted': 'Quad and its sessions deleted.',
  'fleet.noticeAllCleared': 'All local fleet data cleared.',
  'fleet.noticeSelectQuad': 'Select a quad for the imported sessions.',
  'fleet.noticeImported':
    '{count} imported session(s) added to the garage.',

  'fc.chip': 'experimental / untested on real FC',
  'fc.lede':
    'Optional shortcut. The default path stays manual: load a `.txt` backup and paste the CLI block into Betaflight yourself. Everything here is mock-tested only; no physical FC validation yet.',
  'fc.unsupported':
    'WebSerial is unsupported in this browser. The manual backup and clipboard path still works.',
  'fc.connect': 'Connect FC',
  'fc.disconnect': 'Disconnect',
  'fc.connectionClosed': 'closed',
  'fc.connectionConnecting': 'connecting',
  'fc.connectionOpen': 'open',
  'fc.firmware': 'Firmware',
  'fc.variant': 'Variant',
  'fc.mspApi': 'MSP API',
  'fc.protocol': '(protocol {version})',
  'fc.unknown': 'unknown',
  'fc.readBackup': 'Read diff all backup',
  'fc.sessionBackupSha': 'Session backup SHA-256:',
  'fc.confirmBackup':
    'I saved this backup and confirm it matches the open plan backup before writing.',
  'fc.msgBackupMismatch':
    'Session backup SHA-256 differs from the open plan backup. Writes stay blocked until they match.',
  'fc.applyPlan': 'Apply plan CLI (no save)',
  'fc.rollback': 'Rollback (no save)',
  'fc.saveToFc': 'Save to FC (explicit)',
  'fc.writeBlockedNote':
    'Writes are blocked until a same-session backup is read and confirmed. `save` is a separate explicit step and is never retried automatically.',
  'fc.planNeeded':
    'Build an allowed change plan first; the apply buttons stay disabled until then.',
  'fc.msgConnected': 'Connected. Read diff all before any write.',
  'fc.msgBackupCaptured':
    'diff all captured ({chars} chars). Save it and confirm before writing.',
  'fc.confirmSend':
    'Send {count} {kind} CLI command(s) to the FC? This changes settings but does NOT save them. Save is a separate step.',
  'fc.kindPlan': 'plan',
  'fc.kindRollback': 'rollback',
  'fc.msgSent':
    '{count} command(s) sent. Nothing is saved yet. Test, then save explicitly or roll back.',
  'fc.msgStopped':
    'Stopped at command {index}: {command}. Batch failed; save is blocked.',
  'fc.confirmSave':
    'Save the applied CLI settings and reboot the FC? Only do this after the full batch succeeded. If save times out, do not retry blindly.',
  'fc.msgSavedRebooted': 'save sent; the FC rebooted and the port closed.',
  'fc.msgSavedAnswered': 'save sent; the FC answered.',

  'curves.empty':
    'Load a gated `diff all` backup to read rates and throttle-curve settings.',
  'curves.ratesWarningNoType':
    'rates_type is not in the backup or log header, so ACTUAL rates cannot be confirmed.',
  'curves.ratesWarningType':
    'rates_type = {type}. This backup does not use ACTUAL rates, so no Actual Rates curve is drawn.',
  'curves.axisLabel': 'Axis',
  'curves.axisAria': 'Rates axis',
  'curves.ratesChartAria':
    'Actual Rates curve for {axis}: stick percent on the horizontal axis, degrees per second on the vertical axis. Solid line is current, dashed is preview. A heatmap strip under the plot shows time spent at each stick deflection, with the 30 to 70 percent MDI band outlined.',
  'curves.heatmapLabel':
    'Stick deflection time-share · {axis} · MDI band outlined',
  'curves.heatmapAria':
    'Deflection heatmap for {axis}: {center} percent below 30, {mid} percent in the 30 to 70 MDI band, {edge} percent above 70.',
  'curves.legendCurrent': 'Current',
  'curves.legendPreview': 'Preview (dashed)',
  'curves.heatmapUnavailable':
    'Stick heatmap unavailable: the rcCommand scale is unverified. See Technical details.',
  'curves.mdiBand':
    'MDI band 30–70%: {mid}% of {axis} active time · 0–30% {center}% · 70–100% {edge}%.',
  'curves.heatmapCaptionBefore':
    'Roll/Pitch/Yaw only. Throttle (rcCommand[3]) is recorded ',
  'curves.heatmapCaptionAfterWord': 'after',
  'curves.heatmapCaptionAfter':
    ' the throttle curve, so it is not part of this stick-deflection heatmap.',
  'curves.centerLabel': 'Center · rc_rate {value}',
  'curves.centerAria': 'Preview center sensitivity, rc_rate',
  'curves.maxLabel': 'Max · srate {value}',
  'curves.maxAria': 'Preview maximum rate, srate',
  'curves.expoLabel': 'Expo · {value}%',
  'curves.expoAria': 'Preview rate expo percent',
  'curves.reset': 'Reset to current',
  'curves.copyCli': 'Copy preview CLI',
  'curves.ratesPreviewAria': 'Rates preview CLI',
  'curves.throttleTitle': 'Throttle curve',
  'curves.throttleMissing':
    'thr_mid or thr_expo is missing from the backup; no throttle curve is guessed.',
  'curves.throttleChartAria':
    'Throttle curve: stick position on the horizontal axis, throttle output percent on the vertical axis. Solid line is current, dashed is preview.',
  'curves.throttleOut': 'Throttle out %',
  'curves.hoverMarker': 'thr_hover marker',
  'curves.hoverValue': 'thr_hover {value} (unverified)',
  'curves.throttleSummary': 'thr_mid {mid} · thr_expo {expo} · limit {limit}',
  'curves.limitWarning':
    'throttle_limit_type needs a throttle_limit_percent that the backup does not carry; the preview shows no limit rather than assuming one.',
  'curves.throttleCaption':
    'PilotTune preview from thr_mid / thr_expo; exact Betaflight throttle-curve parity and thr_hover semantics are unverified — see Technical details.',
  'curves.midLabel': 'Mid · thr_mid {value}',
  'curves.midAria': 'Preview throttle midpoint, thr_mid',
  'curves.throttleExpoLabel': 'Expo · thr_expo {value}',
  'curves.throttleExpoAria': 'Preview throttle expo percent',
  'curves.throttlePreviewAria': 'Throttle preview CLI',
  'curves.copyNoteCopied':
    'Preview CLI copied. Preview only: save your diff all first.',
  'curves.copyNoteFallback':
    'Clipboard unavailable; select the preview text below.',

  'power.unitCell': 'V / cell',
  'power.unitPack': 'V pack',
  'power.graphAriaEmpty':
    'Battery voltage versus throttle chart: no analysis yet.',
  'power.graphAria':
    'Battery voltage versus throttle percent. {unit}. Source {source}. Minimum cell {cellMin}. Sag {sag}.',
  'power.volts': '{value} V',
  'power.presetsTitle': '1S TinyWhoop presets',
  'power.presetsLede':
    'Preset references only. They never overwrite your `diff all` or the change plan, and the copied text is not applied automatically.',
  'power.chemistry': 'Battery chemistry',
  'power.chemistryAria': 'Battery chemistry preset',
  'power.frame': 'Frame / motors / props',
  'power.frameAria': 'Frame and motor preset',
  'power.checklistAria': 'Chemistry checklist',
  'power.active': 'active',
  'power.guidance': 'guidance',
  'power.copyPreset': 'Copy preset reference CLI',
  'power.copyPresetCopied':
    'Preset reference copied. Review every line; save your diff all first.',
  'power.copyPresetFallback':
    'Clipboard unavailable; select the reference text below.',
  'power.presetAria': '1S TinyWhoop preset reference CLI',
  'power.stickFirstNote':
    'No Blackbox vbat curve in Stick-First mode: there is no flight log, so sag cannot be measured. The presets above are guidance, not evidence.',
  'power.parseFirst':
    'Parse a Blackbox log to read its vbat and throttle columns.',
  'power.runAnalysis':
    'Run the analysis to build the power report, or this log had no DSP run yet.',
  'power.insufficient':
    'Insufficient data: {reasons}. No voltage values are invented.',
  'power.voltageViewAria': 'Voltage view',
  'power.perCell': 'Per cell',
  'power.pack': 'Pack',
  'power.estimated': 'estimated',
  'power.samples': '{count} samples',
  'power.legend': 'vbat ({unit}) · source {source} · 10 throttle bins',
  'power.minCell': 'Min cell',
  'power.sag': 'Sag ΔV',
  'power.packValue': '{value} pack',
  'power.perCellValue': '{value} per cell',
  'power.breakpoint': 'breakpoint {value}',
  'power.zeroIsValue': '0 is a real value (off)',
  'power.cellCountEstimated':
    'estimated from vbatStart (force_battery_cell_count absent)',
  'power.cellCountCli': 'read from force_battery_cell_count',
  'power.cellCountUnavailable': 'unavailable',
  'power.caption':
    'Throttle is post-throttle-curve. Cell count is {cellCount}. Raw vbat uses Betaflight centivolts (raw / 100 V).',
  'power.currentUnavailable':
    'Current channel unavailable: internal resistance (mΩ) is not computed and never guessed.',
  'power.currentUnverified':
    'Current column present, but its amp scale is unverified: mΩ stays unavailable.',
  'power.hintsAria': 'Power hints',
  'power.axisThrottle': 'Throttle % →',

  'metrics.metricCpr': 'CPR (center precision radius)',
  'metrics.metricCmv': 'CMV (comfortable max velocity)',
  'metrics.metricMdi': 'MDI (mid-range distribution index)',
  'metrics.metricTremor': 'Tremor',
  'metrics.unitStickPerS': 'stick/s',
  'metrics.inputChip': 'input: {source} · {rate} RX',
  'metrics.empty': 'No metrics yet.',
  'metrics.emptyStickFirst': 'Record or import a stick capture, then compute metrics.',
  'metrics.emptyFullLoop':
    'Run the analysis after the log parses and labels are confirmed.',
  'metrics.metric': 'Metric',
  'metrics.value': 'Value',
  'metrics.quality': 'Quality',
  'metrics.throttleTitle': 'Throttle curve ({phase})',
  'metrics.throttleDisabled': 'Throttle curve disabled: {quality}',
  'metrics.histogramAria':
    'Throttle time-share histogram, 20 bins from 0 to 1',
  'metrics.throttleAxis': 'throttle →',
  'metrics.histogramCaption':
    'Bar height = time share per throttle bin; the vertical axis is relative time share (%), not a count.',
  'metrics.cameraTitle': 'Roll+Yaw camera view',
  'metrics.cameraNotApplicable':
    'Not applicable without a setpoint stream (Stick-First has no camera view).',
  'metrics.cameraAngle': 'Camera angle:',
  'metrics.cameraMissing': 'missing or invalid',
  'metrics.noSource': 'no source',
  'metrics.rollCamP95': 'Roll cam |p95| (deg/s)',
  'metrics.yawCamP95': 'Yaw cam |p95| (deg/s)',
  'metrics.cameraDetails':
    'Camera transform is an unverified first-principles convention (Roll+Yaw body to camera view). Sign validation in simulation and signed real logs stays open.',

  'timeline.stickRoll': 'Stick roll',
  'timeline.stickPitch': 'Stick pitch',
  'timeline.stickYaw': 'Stick yaw',
  'timeline.throttle': 'Throttle',
  'timeline.setpointRoll': 'Setpoint roll',
  'timeline.setpointPitch': 'Setpoint pitch',
  'timeline.setpointYaw': 'Setpoint yaw',
  'timeline.gyroRoll': 'Gyro roll',
  'timeline.gyroPitch': 'Gyro pitch',
  'timeline.gyroYaw': 'Gyro yaw',
  'timeline.unitNorm': 'norm',
  'timeline.unitRaw': 'raw',
  'timeline.rawChip': 'raw stick units (unverified scale)',
  'timeline.empty':
    'No log parsed yet. Label the eight maneuvers after the log loads; only confirmed labels feed analysis and tuning.',
  'timeline.chartAria':
    'Downsampled stick, setpoint, and gyro overview with segment overlay; each lane is auto-scaled and labeled with its unit and value range',
  'timeline.caption':
    'Time axis in seconds. Every lane is auto-scaled independently; the label shows the unit and the value range. Solid band = confirmed segment, dashed = heuristic suggestion.',
  'timeline.maneuver': 'Maneuver',
  'timeline.startS': 'Start (s)',
  'timeline.endS': 'End (s)',
  'timeline.addSegment': 'Add confirmed segment',
  'timeline.confirmedTitle': 'Confirmed segments',
  'timeline.confirmedEmpty':
    'No confirmed segments yet. Analysis groups stay disabled until at least one segment is confirmed.',
  'timeline.colKind': 'Kind',
  'timeline.colStart': 'Start (s)',
  'timeline.colEnd': 'End (s)',
  'timeline.colOrigin': 'Origin',
  'timeline.colActions': 'Actions',
  'timeline.kindAria': 'Segment kind',
  'timeline.startAria': 'Segment start (s)',
  'timeline.endAria': 'Segment end (s)',
  'timeline.heuristic': 'heuristic',
  'timeline.manual': 'manual',
  'timeline.delete': 'Delete',
  'timeline.hintsTitle': 'Heuristic suggestions',
  'timeline.hintsEmpty':
    'No unconfirmed suggestions. Suggestions never feed analysis until you accept them.',
  'timeline.accept': 'Accept',
  'timeline.editManual': 'Edit as manual',
  'timeline.reject': 'Reject',

  'dna.notApplicable': 'n/a',
  'dna.cliSourceComment':
    '# Pilot DNA transfer: source {source} deg, target {target} deg',
  'dna.cliBlendComment':
    '# tilt compensation blend {pct}% (review camera geometry)',
  'dna.cliReviewComment': '# Review before pasting. Save `diff all` first.',

  'maneuver.hover': 'Hover',
  'maneuver.slow-throttle-sweeps': 'Slow throttle sweeps',
  'maneuver.snap-rolls': 'Snap rolls',
  'maneuver.snap-flips': 'Snap flips',
  'maneuver.yaw-spins': 'Yaw spins',
  'maneuver.punch-outs': 'Punch-outs',
  'maneuver.split-s': 'Split-S',
  'maneuver.land': 'Land',

  'common.panelLoading': 'Loading panel…',
  'common.panelLoadFailed': 'Could not load this panel. Check your connection or reload the page.',
  'common.reload': 'Reload',

  'profile.5-inch-racing': '5" racing',
  'profile.5-inch-freestyle': '5" freestyle',
  'profile.tinywhoop-1s': '1S TinyWhoop',
  'profile.unknown': 'unknown',

  'fleet.bandFrame': 'Frame / propwash',
  'fleet.bandMotor': 'Motor',

  'conductor.checklistTitle': 'PilotTune test pack - {preset}',
  'conductor.totalLine': 'Total: {total}',
  'conductor.safetyLine': 'Safety: {note}',
  'conductor.afterLandingLine':
    'After landing: load the .bbl and `diff all` into Full Loop.',
  'conductor.soundFallback':
    'Voice is unavailable on this device (no TTS voices). Using beeps only.',

  'capture.errorInvalidJson': 'Capture file is not valid JSON.',
  'capture.webhidUnsupported':
    'WebHID is not available in this browser; use the Gamepad adapter or import a capture JSON.',
  'capture.webhidDenied':
    'WebHID permission was denied; allow the device in the browser and retry.',
  'capture.webhidNoDevice': 'No HID device was selected.',
  'capture.warningUnknown':
    'Unique stick update rate is unknown ({polls} polls); tremor is disabled and CMV is marked degraded.',
  'capture.warningLowRate':
    'Unique stick update rate {rate} Hz is below {low} Hz; tremor is disabled and CMV is marked degraded.',

  'demo.error.backupRejected': 'Demo backup was rejected by the firmware gate.',
  'demo.error.logNotParsed':
    'Demo log did not parse; see the log panel for the diagnostic.',
  'demo.notice.raceLoaded':
    '5-inch race demo loaded: paired backup + binary log, scripted demo labels, worker analysis running.',
  'demo.error.stickNotJson': 'Demo stick capture is not valid JSON.',
  'demo.notice.whoopLoaded':
    'TinyWhoop demo loaded: BF 4.5 backup + 60 Hz stick capture; tremor is disabled and CMV is degraded by design.',

  'health.msg.noTimestampsForValidity':
    'No stream timestamps available to verify signal validity.',
  'health.msg.nonMonotonicTimestamps': 'Stream timestamps are not strictly increasing.',
  'health.msg.parseEvidenceUnavailable':
    'Parse evidence unavailable; frame validity cannot be verified.',
  'health.msg.tooManyMalformed': 'More than 10% of frames are malformed.',
  'health.msg.minorParseIssues': 'Minor parse issues present in the log.',
  'health.msg.timestampsClean':
    'Timestamps are monotonic and no parse issues were recorded.',
  'health.msg.noTimelineForDropouts':
    'No stream timeline available to measure log dropouts.',
  'health.msg.noValidIntervals': 'No valid frame intervals to measure dropouts.',
  'health.msg.gapOver1s': 'A log gap longer than 1.0 s was found.',
  'health.msg.lostTimeOver5': 'Lost-time share exceeds 5%.',
  'health.msg.lostTimeOver05': 'Lost-time share exceeds 0.5%.',
  'health.msg.noDropouts': 'No significant log dropouts detected.',
  'health.msg.noGyroForClipping': 'No GyroStream available to evaluate clipping.',
  'health.msg.gyroScaleUnverified':
    'Gyro full scale is missing or unverified (V-8); clipping cannot be evaluated.',
  'health.msg.noInFlightClippingSamples':
    'No in-flight samples available to evaluate clipping.',
  'health.msg.gyroSaturation':
    'Gyro saturation in more than 0.1% of in-flight samples.',
  'health.msg.gyroSampleAtClip':
    'At least one in-flight gyro sample reached the clipping threshold.',
  'health.msg.noGyroSampleAtClip':
    'No in-flight gyro sample reached the clipping threshold.',
  'health.msg.noMotorStreamSat':
    'No MotorStream available (V-8 motor normalization unverified or absent).',
  'health.msg.noInFlightMotorSamples': 'No in-flight motor samples available.',
  'health.msg.motorSatOver2':
    'Motor outputs at or above 0.98 in more than 2% of in-flight samples.',
  'health.msg.motorSatOver05':
    'Motor outputs at or above 0.98 in more than 0.5% of in-flight samples.',
  'health.msg.motorBelowSat':
    'Motor outputs stay below the saturation threshold in flight.',
  'health.msg.hoverNoMotorStream': 'Hover is labeled but no MotorStream is available.',
  'health.msg.hoverTooShort': 'Confirmed Hover time is below 1.0 s.',
  'health.msg.hoverNoMotorSamples':
    'No motor samples inside the confirmed Hover segments.',
  'health.msg.motorImbalanceFail':
    'Per-motor mean spread in Hover reaches the failure threshold.',
  'health.msg.motorImbalanceCaution':
    'Per-motor mean spread in Hover reaches the caution threshold.',
  'health.msg.motorImbalanceOk': 'Per-motor means in Hover are balanced.',
  'health.msg.noGyroForVibration':
    'No GyroStream available to evaluate vibration.',
  'health.msg.vibrationUnavailable': 'Vibration spectrum unavailable: {reasons}.',
  'health.msg.vibrationRmsFail':
    'Band RMS exceeds 500 deg/s on at least one axis.',
  'health.msg.vibrationRmsCaution':
    'Band RMS exceeds 200 deg/s on at least one axis.',
  'health.msg.vibrationPeak':
    'A narrowband peak with at least 12 dB prominence was found.',
  'health.msg.vibrationOk':
    'Vibration band RMS and peak prominence stay within thresholds.',
  'health.msg.motorPolesMatches': 'motor_poles matches the profile expectation.',
  'health.msg.motorPolesDiffers':
    'motor_poles differs from the profile expectation; review before RPM-filter advice.',
  'health.msg.motorPolesUnknownProfile':
    'Profile unknown; no motor_poles expectation can be compared.',
  'health.msg.motorPolesMissing':
    'motor_poles is missing from the hardware audit.',
  'health.msg.motorPolesMatchesHint': 'motor_poles matches the profile hint',
  'health.msg.motorPolesStatus': 'motor_poles status: {status}',

  'health.threshold.signalValidity':
    'non-monotonic time or >10% malformed frames fails',
  'health.threshold.signalValidityMalformed': '> 10% malformed frames fails',
  'health.threshold.signalValidityIssue': 'any parse issue is a caution',
  'health.threshold.logDropouts':
    'gap > max(100 ms, 10x median interval); >5% lost time or any gap >1.0 s fails',
  'health.threshold.gyroClipping':
    '>= 0.98 x full scale in >0.1% of in-flight samples fails; any sample cautions',
  'health.threshold.motorSaturation':
    '>= 0.98 in >2% of in-flight samples fails; >0.5% cautions',
  'health.threshold.motorImbalance':
    'per-motor mean spread over confirmed Hover (>=1 s total): >=0.15 fails, >=0.08 cautions',
  'health.threshold.vibration':
    '40 Hz-0.45 fs RMS >500 deg/s fails; >200 deg/s or peak prominence >=12 dB cautions',
  'health.threshold.motorPoles':
    'missing = insufficient-data; mismatch vs profile expectation = caution',

  'power.hint.missingSagComp':
    'vbat_sag_compensation is absent from the backup; sag compensation cannot be audited.',
  'power.hint.missingSagCompShort': 'vbat_sag_compensation is absent from the backup.',
  'power.hint.sagWithCompOff':
    'Per-cell sag is {sag} V while vbat_sag_compensation = 0. Compensation is off; the throttle response will droop under load.',
  'power.hint.compActive':
    'vbat_sag_compensation = {value} is active. It boosts throttle under sag; it does not add battery power.',
  'power.hint.tpaDisabled':
    'tpa_rate = 0: TPA is disabled (0 is a valid value, not a missing one).',
  'power.hint.tpaHighRate':
    'tpa_rate = {rate} with tpa_breakpoint = {breakpoint}: attenuation starts early and strong. Check that it does not soften the whole throttle range.',
  'power.hint.tpaIncomplete':
    'tpa_mode / tpa_rate / tpa_breakpoint are incomplete in the backup; TPA cannot be audited.',
  'power.hint.thrustLinearHigh':
    'thrust_linear = {value} is high: low throttle gets a large boost. Verify hover feel before raising it further.',
  'power.note.maxCell': 'Full-charge ceiling for this chemistry.',
  'power.note.warningCell': 'Conservative 1S warning under sag; review before enabling.',
  'power.note.minCell': 'Conservative 1S floor; review before enabling.',
  'power.warn.voltageSag1s':
    '1S voltage sags hard under load: 3.5 V/cell can appear at hover. Treat the warning/min values as starting points.',
  'power.warn.motorPoles':
    'motor_poles must match the motor datasheet; a wrong value breaks RPM-filter math.',

  'migration.error.sameTarget':
    'Source and target firmware are the same; pick a different target.',
  'migration.error.unsupportedPair':
    'Only BF 4.5 <-> 2025.12/2026.12+ migration is supported.',
  'migration.error.noVersionHeader':
    'No `# version` header found. Paste the full `diff all` output so the source firmware can be checked.',
  'migration.error.sourceFamily':
    'Source version {version} is {family}, not the selected {from}. Rules for {from} were not applied.',
  'migration.warn.saveRemoved':
    'The source contained `save`; it was removed. Paste, review, then save yourself.',
  'migration.warn.feedforwardConflict':
    '{section}: feedforward_jitter_factor = {jitter} and feedforward_transition = {transition} are both active. Recommended: set feedforward_transition = 0.',
  'migration.header.upgrade2026':
    'Upgrading to 2026.12 resets settings to defaults. Re-apply this script after the upgrade.',
  'migration.header.pidUnits':
    'The 2026.12 PID tab shows physical units, not raw CLI values. Do not confuse the two ([VERIFY] raw CLI mapping).',
  'migration.header.dMovedForward':
    'D-term values were moved (not just renamed). Review every d_* / d_max_* line.',
  'migration.header.dMovedBack':
    'D-term values were moved back to the 4.5 d_min_* / d_* layout. Review every line.',
  'migration.msg.dynamicDOff':
    'Dynamic D was off; naive swap would zero out active D!',
  'migration.msg.baseFloorToD':
    'Base D (floor) moves to d_*; peak D moves to d_max_*.',
  'migration.msg.dMaxOff':
    'D Max was off; the active D stays in d_* and is not zeroed.',
  'migration.msg.baseFloorToDMin':
    'Base D (floor) moves to d_min_*; D Max moves to d_*.',
  'migration.msg.debugRemoved': 'debug_mode = GYRO_SCALED was removed in 2025.12+.',
  'migration.msg.gyroScaledReplacement':
    'GYRO_SCALED no longer exists. In 2025.12+ MULTI_GYRO_SCALED is the replacement; it is not substituted automatically, so review it manually.',
  'migration.msg.alignmentVerify':
    'Gyro/board alignment and runtime alignment are [VERIFY] across families. Confirm the physical orientation after the upgrade.',
  'migration.msg.renamedFamilies': 'Key renamed between families.',
  'migration.msg.renamedIdle':
    'Renamed. Default 550 (700 on brushed) applies only when the key is absent; the pasted value is kept.',
  'migration.msg.wrongFamilyDPair':
    '{key} belongs to the other firmware family. Check this dump and the D pair manually.',
  'migration.msg.wrongFamilyKey':
    '{key} belongs to the other firmware family. Check whether this dump is mixed-version.',
  'migration.msg.unexpectedDKey': 'Unexpected D key for this firmware family; not migrated.',
  'migration.msg.incompleteDPair':
    'Only one key of the D pair is in the diff. The other may equal its default and be omitted. Run `dump all` or check the D pair by hand.',
  'migration.msg.incompleteDPairReview':
    'Incomplete D pair; run `dump all` or verify both D values manually.',
  'migration.msg.invalidDPair':
    'The D pair is not a finite non-negative number. Nothing was migrated.',
  'migration.msg.nonNumericD': 'Non-numeric or negative D value; not migrated.',
  'migration.msg.unexpectedKey': 'Unexpected key for this firmware family; not renamed.',
  'migration.msg.defaultSmooth45ToModern':
    'Default changed from 25 (4.5) to 65 (2025.12+).',
  'migration.msg.defaultAveraging45ToModern':
    'Default changed from OFF (4.5) to 2_POINT (2025.12+).',
  'migration.msg.defaultSmoothModernTo45':
    'Default changed from 65 (2025.12+) to 25 (4.5).',
  'migration.msg.defaultAveragingModernTo45':
    'Default changed from 2_POINT (2025.12+) to OFF (4.5).',
  'migration.msg.carriedFrom45Smooth': 'Carried from 4.5. Default is now 65, not 25.',
  'migration.msg.carriedFrom45Averaging':
    'Carried from 4.5. Default is now 2_POINT, not OFF.',
  'migration.msg.carriedTo45Smooth': 'Carried to 4.5. Default is now 25, not 65.',
  'migration.msg.carriedTo45Averaging':
    'Carried to 4.5. Default is now OFF, not 2_POINT.',
  'migration.allProfiles': 'all profiles',
} as const;

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;
