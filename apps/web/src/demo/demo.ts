/**
 * One-click demo plans. The payloads are synthetic and live in
 * `demo-assets.ts` (generated); this module only decodes them and describes
 * the scripted labels/questionnaire. Nothing here is a heuristic: the demo
 * labels are explicit demo data, shown as such in the UI.
 */
import type { FlightSegment, FlightSymptomQuestionnaire } from '@pilottune/tuner-rules';
import { DEMO_RACE_LOG_BASE64 } from './demo-assets.js';

/** Decode the embedded base64 binary log into bytes (browser and Node 22). */
export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function demoRaceLogBytes(): Uint8Array {
  return decodeBase64(DEMO_RACE_LOG_BASE64);
}

/**
 * Scripted demo labels for the 2.3 s race log at 2 kHz: a hover and a
 * punch-out. Each covers at least two 1024-sample FFT windows, so the Welch
 * PSD and the step response build from real data. They are confirmed demo
 * data, never heuristic suggestions.
 */
export const DEMO_RACE_SEGMENTS: readonly FlightSegment[] = [
  {
    id: 'demo-hover',
    kind: 'hover',
    startS: 0.05,
    endS: 1.1,
    suggestedByHeuristic: false,
    confirmedByPilot: true,
    heuristicConfidence: null,
  },
  {
    id: 'demo-punch-out',
    kind: 'punch-outs',
    startS: 1.15,
    endS: 2.2,
    suggestedByHeuristic: false,
    confirmedByPilot: true,
    heuristicConfidence: null,
  },
];

/** Scripted questionnaire for the Stick-First demo (throttle nonlinearity). */
export const DEMO_WHOOP_QUESTIONNAIRE: FlightSymptomQuestionnaire = {
  schemaVersion: 1,
  answers: [{ id: 'throttle-nonlinearity', severity: 'moderate', notes: null }],
  goals: ['indoor-control'],
  otherNotes: null,
};
