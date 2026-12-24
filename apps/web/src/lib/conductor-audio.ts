/**
 * PR-18: thin browser audio and Wake Lock layer for the Field Conductor.
 *
 * Everything is feature-detected and the browser pieces are injectable, so the
 * fallbacks are testable in Node. Beeps-only uses Web Audio oscillators and is
 * fully offline: it works even when no TTS voice is installed.
 */
import type { ConductorCue } from './conductor';
import type { Locale } from './i18n';

export type SoundMode = 'voice-beeps' | 'beeps' | 'silent';
export type EffectiveSoundMode = 'voice-beeps' | 'beeps' | 'silent';

export interface OscillatorLike {
  type: string;
  frequency: { setValueAtTime(value: number, time: number): void };
  connect(destination: unknown): void;
  start(time: number): void;
  stop(time: number): void;
}

export interface GainLike {
  gain: {
    setValueAtTime(value: number, time: number): void;
    exponentialRampToValueAtTime(value: number, time: number): void;
  };
  connect(destination: unknown): void;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: unknown;
  resume(): Promise<void>;
  close(): Promise<void>;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
}

export interface SpeechUtteranceLike {
  text: string;
  lang?: string;
  rate?: number;
  volume?: number;
}

export interface SpeechSynthesisLike {
  speak(utterance: SpeechUtteranceLike): void;
  cancel(): void;
  getVoices(): readonly unknown[];
}

export interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
}

export interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

export interface ToneSpec {
  readonly atMs: number;
  readonly durationMs: number;
  readonly freqHz: number;
}

export type CueSound = 'step_start' | 'countdown_tick' | 'finished' | 'stopped';

/** Distinct, short patterns: no long tones during a flight. */
export const CUE_TONES: Readonly<Record<CueSound, readonly ToneSpec[]>> = {
  step_start: [
    { atMs: 0, durationMs: 120, freqHz: 660 },
    { atMs: 140, durationMs: 140, freqHz: 880 },
  ],
  countdown_tick: [{ atMs: 0, durationMs: 60, freqHz: 740 }],
  finished: [
    { atMs: 0, durationMs: 420, freqHz: 523.25 },
    { atMs: 0, durationMs: 420, freqHz: 659.25 },
    { atMs: 0, durationMs: 420, freqHz: 783.99 },
  ],
  stopped: [
    { atMs: 0, durationMs: 120, freqHz: 220 },
    { atMs: 180, durationMs: 140, freqHz: 180 },
  ],
};

export interface ConductorSoundOptions {
  mode?: SoundMode;
  volume?: number;
  audioContext?: AudioContextLike | null;
  speech?: SpeechSynthesisLike | null;
  wakeLock?: WakeLockLike | null;
  contextFactory?: () => AudioContextLike | null;
  speechFactory?: () => SpeechSynthesisLike | null;
  wakeLockFactory?: () => WakeLockLike | null;
  utteranceFactory?: (text: string, lang?: string) => SpeechUtteranceLike | null;
  locale?: Locale;
}

export function defaultAudioContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null;
  const holder = window as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = holder.AudioContext ?? holder.webkitAudioContext;
  if (Ctor === undefined) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export function defaultSpeechSynthesis(): SpeechSynthesisLike | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const synth = window.speechSynthesis;
  return {
    speak: (utterance) => {
      if (typeof SpeechSynthesisUtterance === 'undefined') return;
      const real = new SpeechSynthesisUtterance(utterance.text);
      real.lang = utterance.lang ?? 'en-US';
      real.rate = utterance.rate ?? 1;
      real.volume = utterance.volume ?? 1;
      synth.speak(real);
    },
    cancel: () => synth.cancel(),
    getVoices: () => synth.getVoices(),
  };
}

export function defaultWakeLock(): WakeLockLike | null {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return null;
  return navigator.wakeLock as unknown as WakeLockLike;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export class ConductorSound {
  private modeValue: SoundMode;
  private volumeValue: number;
  private readonly contextFactory: () => AudioContextLike | null;
  private readonly speechFactory: () => SpeechSynthesisLike | null;
  private readonly wakeLockFactory: () => WakeLockLike | null;
  private readonly utteranceFactory: (text: string, lang?: string) => SpeechUtteranceLike | null;
  private context: AudioContextLike | null;
  private speech: SpeechSynthesisLike | null;
  private wakeLock: WakeLockLike | null;
  private wakeSentinel: WakeLockSentinelLike | null = null;
  private localeValue: Locale;

  constructor(options: ConductorSoundOptions = {}) {
    this.modeValue = options.mode ?? 'voice-beeps';
    this.volumeValue = clamp01(options.volume ?? 0.6);
    this.localeValue = options.locale ?? 'en';
    this.context = options.audioContext ?? null;
    this.speech = options.speech ?? null;
    this.wakeLock = options.wakeLock ?? null;
    this.contextFactory = options.contextFactory ?? defaultAudioContext;
    this.speechFactory = options.speechFactory ?? defaultSpeechSynthesis;
    this.wakeLockFactory = options.wakeLockFactory ?? defaultWakeLock;
    this.utteranceFactory =
      options.utteranceFactory ??
      ((text, lang) => ({
        text,
        lang: lang ?? (this.localeValue === 'ru' ? 'ru-RU' : 'en-US'),
        rate: 1,
        volume: this.volumeValue,
      }));
  }

  get locale(): Locale {
    return this.localeValue;
  }

  setLocale(locale: Locale): void {
    this.localeValue = locale;
  }

  get mode(): SoundMode {
    return this.modeValue;
  }

  get volume(): number {
    return this.volumeValue;
  }

  get effectiveMode(): EffectiveSoundMode {
    if (this.modeValue === 'silent') return 'silent';
    if (this.modeValue === 'voice-beeps' && this.voiceAvailable()) return 'voice-beeps';
    return 'beeps';
  }

  /** Shown in the UI when Voice + Beeps silently degrades to beeps. */
  get fallbackNotice(): string | null {
    if (this.modeValue !== 'voice-beeps') return null;
    if (this.voiceAvailable()) return null;
    return 'Voice is unavailable on this device (no TTS voices). Using beeps only.';
  }

  get wakeLockHeld(): boolean {
    return this.wakeSentinel !== null;
  }

  get wakeLockSupported(): boolean {
    return this.wakeLock !== null || this.wakeLockFactory() !== null;
  }

  setMode(mode: SoundMode): void {
    this.modeValue = mode;
  }

  setVolume(volume: number): void {
    this.volumeValue = clamp01(volume);
  }

  /** Must be called from a user gesture so the audio context can resume. */
  async enable(): Promise<void> {
    const context = this.ensureContext();
    if (context === null) return;
    try {
      if (context.state === 'suspended') await context.resume();
    } catch {
      // Autoplay policy or missing audio device: stay silent, never throw.
    }
  }

  playCue(cue: ConductorCue): void {
    if (this.modeValue === 'silent') return;
    const voice = this.effectiveMode === 'voice-beeps';
    switch (cue.type) {
      case 'step_start':
        this.playTones('step_start');
        if (voice && cue.stepLabel !== null) {
          this.cancelSpeech();
          this.speak(`${cue.stepLabel}.`);
        }
        break;
      case 'countdown_tick':
        this.playTones('countdown_tick');
        break;
      case 'finished':
        this.playTones('finished');
        if (voice) {
          this.cancelSpeech();
          this.speak(
            this.localeValue === 'ru'
              ? 'Тест-пак завершён. Снимите с охраны и сохраните лог.'
              : 'Test pack complete. Disarm and save your log.',
          );
        }
        break;
      case 'stopped':
        this.playTones('stopped');
        this.cancelSpeech();
        if (voice) {
          this.speak(this.localeValue === 'ru' ? 'Остановлено.' : 'Stopped.');
        }
        break;
    }
  }

  speak(text: string): void {
    if (this.effectiveMode !== 'voice-beeps') return;
    const synth = this.ensureSpeech();
    if (synth === null) return;
    const utterance = this.utteranceFactory(
      text,
      this.localeValue === 'ru' ? 'ru-RU' : 'en-US',
    );
    if (utterance === null) return;
    try {
      synth.speak(utterance);
    } catch {
      // A speech failure must never break the conductor.
    }
  }

  cancelSpeech(): void {
    const synth = this.ensureSpeech();
    if (synth === null) return;
    try {
      synth.cancel();
    } catch {
      // Ignore: some engines throw when the queue is already empty.
    }
  }

  async requestWakeLock(): Promise<boolean> {
    if (this.wakeSentinel !== null) return true;
    const api = this.wakeLock ?? this.wakeLockFactory();
    if (api === null) return false;
    this.wakeLock = api;
    try {
      const sentinel = await api.request('screen');
      this.wakeSentinel = sentinel;
      return true;
    } catch {
      this.wakeSentinel = null;
      return false;
    }
  }

  async releaseWakeLock(): Promise<void> {
    const sentinel = this.wakeSentinel;
    this.wakeSentinel = null;
    if (sentinel === null) return;
    try {
      await sentinel.release();
    } catch {
      // Already released by the browser, for example on tab hide.
    }
  }

  async dispose(): Promise<void> {
    this.cancelSpeech();
    await this.releaseWakeLock();
    const context = this.context;
    this.context = null;
    if (context === null) return;
    try {
      await context.close();
    } catch {
      // Ignore: a closed context is fine.
    }
  }

  private voiceAvailable(): boolean {
    const synth = this.ensureSpeech();
    if (synth === null) return false;
    try {
      return synth.getVoices().length > 0;
    } catch {
      return false;
    }
  }

  private ensureContext(): AudioContextLike | null {
    if (this.context === null) this.context = this.contextFactory();
    return this.context;
  }

  private ensureSpeech(): SpeechSynthesisLike | null {
    if (this.speech === null) this.speech = this.speechFactory();
    return this.speech;
  }

  private playTones(kind: CueSound): void {
    if (this.volumeValue <= 0) return;
    const context = this.ensureContext();
    if (context === null) return;
    const start = context.currentTime + 0.01;
    for (const tone of CUE_TONES[kind]) {
      try {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const at = start + tone.atMs / 1000;
        const end = at + tone.durationMs / 1000;
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(tone.freqHz, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, this.volumeValue * 0.25), at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(at);
        oscillator.stop(end + 0.02);
      } catch {
        // Oscillator creation can fail on a closed context: skip this tone.
      }
    }
  }
}
