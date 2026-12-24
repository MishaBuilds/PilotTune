import { describe, expect, it } from 'vitest';
import type { ConductorCue } from './conductor';
import {
  ConductorSound,
  type AudioContextLike,
  type SpeechSynthesisLike,
  type WakeLockSentinelLike,
} from './conductor-audio';

interface Tone {
  freq: number;
  start: number;
  stop: number;
  type: string;
}

function makeAudio(): { context: AudioContextLike; tones: Tone[] } {
  const tones: Tone[] = [];
  const context: AudioContextLike = {
    currentTime: 0,
    state: 'running',
    destination: {},
    resume: async () => {},
    close: async () => {},
    createOscillator: () => {
      const tone: Tone = { freq: 0, start: 0, stop: 0, type: '' };
      tones.push(tone);
      return {
        get type() {
          return tone.type;
        },
        set type(value: string) {
          tone.type = value;
        },
        frequency: {
          setValueAtTime: (value: number) => {
            tone.freq = value;
          },
        },
        connect: () => {},
        start: (time: number) => {
          tone.start = time;
        },
        stop: (time: number) => {
          tone.stop = time;
        },
      };
    },
    createGain: () => ({
      gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => {},
    }),
  };
  return { context, tones };
}

function makeSpeech(voiceCount: number): {
  speech: SpeechSynthesisLike;
  spoken: string[];
  utterances: { text: string; lang?: string }[];
  cancelCalls: { count: number };
} {
  const spoken: string[] = [];
  const utterances: { text: string; lang?: string }[] = [];
  const cancelCalls = { count: 0 };
  const speech: SpeechSynthesisLike = {
    speak: (utterance) => {
      spoken.push(utterance.text);
      utterances.push({ text: utterance.text, ...(utterance.lang === undefined ? {} : { lang: utterance.lang }) });
    },
    cancel: () => {
      cancelCalls.count += 1;
    },
    getVoices: () => Array.from({ length: voiceCount }, () => ({})),
  };
  return { speech, spoken, utterances, cancelCalls };
}

function cue(
  type: ConductorCue['type'],
  countdownSec: number | null = null,
  stepLabel: string | null = 'Hover',
): ConductorCue {
  return { type, stepIndex: 1, stepId: 'hover', stepLabel, countdownSec, atSec: 0 };
}

describe('ConductorSound', () => {
  it('plays the step-start tone pattern without any TTS', () => {
    const { context, tones } = makeAudio();
    const sound = new ConductorSound({ mode: 'beeps', audioContext: context });
    sound.playCue(cue('step_start'));
    expect(tones.map((tone) => tone.freq)).toEqual([660, 880]);
    expect(tones.every((tone) => tone.type === 'sine')).toBe(true);
  });

  it('plays a short tick, a three-note finish chord, and a double low stop beep', () => {
    const { context, tones } = makeAudio();
    const sound = new ConductorSound({ mode: 'beeps', audioContext: context });
    sound.playCue(cue('countdown_tick', 1));
    expect(tones.map((tone) => tone.freq)).toEqual([740]);

    tones.length = 0;
    sound.playCue(cue('finished'));
    expect(tones).toHaveLength(3);
    expect(new Set(tones.map((tone) => tone.start)).size).toBe(1);

    tones.length = 0;
    sound.playCue(cue('stopped'));
    expect(tones.map((tone) => tone.freq)).toEqual([220, 180]);
  });

  it('stays silent in silent mode', () => {
    const { context, tones } = makeAudio();
    const { speech, spoken } = makeSpeech(2);
    const sound = new ConductorSound({ mode: 'silent', audioContext: context, speech });
    sound.playCue(cue('step_start'));
    sound.playCue(cue('finished'));
    expect(tones).toEqual([]);
    expect(spoken).toEqual([]);
  });

  it('speaks step and finish text in Voice + Beeps mode when voices exist', () => {
    const { context, tones } = makeAudio();
    const { speech, spoken } = makeSpeech(2);
    const sound = new ConductorSound({
      mode: 'voice-beeps',
      audioContext: context,
      speech,
      utteranceFactory: (text) => ({ text }),
    });
    expect(sound.effectiveMode).toBe('voice-beeps');
    expect(sound.fallbackNotice).toBeNull();

    sound.playCue(cue('step_start'));
    sound.playCue(cue('finished'));
    expect(spoken[0]).toBe('Hover.');
    expect(spoken[1]).toContain('Test pack complete');
    expect(tones).toHaveLength(5);
  });

  it('speaks Russian phrases with ru-RU lang in RU mode', () => {
    const { context } = makeAudio();
    const { speech, spoken, utterances } = makeSpeech(2);
    const sound = new ConductorSound({
      mode: 'voice-beeps',
      locale: 'ru',
      audioContext: context,
      speech,
    });
    sound.playCue(cue('step_start', null, 'Ховер'));
    sound.playCue(cue('finished'));
    sound.playCue(cue('stopped'));
    expect(spoken[0]).toBe('Ховер.');
    expect(spoken[1]).toContain('Тест-пак завершён');
    expect(spoken[2]).toBe('Остановлено.');
    expect(utterances.every((utterance) => utterance.lang === 'ru-RU')).toBe(true);

    sound.setLocale('en');
    sound.playCue(cue('stopped'));
    expect(spoken.at(-1)).toBe('Stopped.');
    expect(utterances.at(-1)?.lang).toBe('en-US');
  });

  it('falls back to beeps with a notice when no TTS voices exist', () => {
    const { context, tones } = makeAudio();
    const { speech, spoken } = makeSpeech(0);
    const sound = new ConductorSound({ mode: 'voice-beeps', audioContext: context, speech });
    expect(sound.effectiveMode).toBe('beeps');
    expect(sound.fallbackNotice).toContain('beeps only');

    sound.playCue(cue('step_start'));
    expect(spoken).toEqual([]);
    expect(tones).toHaveLength(2);
  });

  it('falls back to beeps when speechSynthesis is missing', () => {
    const { context, tones } = makeAudio();
    const sound = new ConductorSound({
      mode: 'voice-beeps',
      audioContext: context,
      speechFactory: () => null,
    });
    expect(sound.effectiveMode).toBe('beeps');
    expect(sound.fallbackNotice).not.toBeNull();
    sound.playCue(cue('step_start'));
    expect(tones).toHaveLength(2);
  });

  it('cancels queued phrases on request and on stop', () => {
    const { context } = makeAudio();
    const { speech, cancelCalls } = makeSpeech(1);
    const sound = new ConductorSound({ mode: 'voice-beeps', audioContext: context, speech });
    sound.cancelSpeech();
    expect(cancelCalls.count).toBe(1);
    sound.playCue(cue('stopped'));
    expect(cancelCalls.count).toBe(2);
  });

  it('does not throw when audio is unavailable', () => {
    const sound = new ConductorSound({ mode: 'beeps', contextFactory: () => null });
    expect(() => sound.playCue(cue('step_start'))).not.toThrow();
  });

  it('requests and releases the screen wake lock exactly once', async () => {
    let releaseCalls = 0;
    const sentinel: WakeLockSentinelLike = {
      released: false,
      release: async () => {
        releaseCalls += 1;
      },
    };
    const wakeLock = { request: async () => sentinel };
    const sound = new ConductorSound({ mode: 'silent', wakeLock });
    expect(sound.wakeLockSupported).toBe(true);
    expect(await sound.requestWakeLock()).toBe(true);
    expect(sound.wakeLockHeld).toBe(true);
    expect(await sound.requestWakeLock()).toBe(true);

    await sound.releaseWakeLock();
    await sound.releaseWakeLock();
    expect(releaseCalls).toBe(1);
    expect(sound.wakeLockHeld).toBe(false);
  });

  it('degrades quietly when the wake lock is refused or absent', async () => {
    const refused = new ConductorSound({
      mode: 'silent',
      wakeLock: { request: async () => Promise.reject(new Error('denied')) },
    });
    await expect(refused.requestWakeLock()).resolves.toBe(false);
    expect(refused.wakeLockHeld).toBe(false);

    const absent = new ConductorSound({ mode: 'silent', wakeLockFactory: () => null });
    expect(absent.wakeLockSupported).toBe(false);
    await expect(absent.requestWakeLock()).resolves.toBe(false);
    await expect(absent.releaseWakeLock()).resolves.toBeUndefined();
  });

  it('dispose closes the audio context and releases the wake lock', async () => {
    const { context } = makeAudio();
    let closed = false;
    const tracked: AudioContextLike = { ...context, close: async () => { closed = true; } };
    const sound = new ConductorSound({
      mode: 'beeps',
      audioContext: tracked,
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) },
    });
    await sound.requestWakeLock();
    await sound.dispose();
    expect(closed).toBe(true);
    expect(sound.wakeLockHeld).toBe(false);
  });
});
