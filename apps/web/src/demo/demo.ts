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
 * Scripted demo labels for the 2.4 s race log: an opening hover, a punch-out,
 * and a settling hover long enough for the mechanical health check. They are
 * confirmed demo data, never heuristic suggestions.
 */
export const DEMO_RACE_SEGMENTS: readonly FlightSegment[] = [
  {
    id: 'demo-hover',
    kind: 'hover',
    startS: 0.1,
    endS: 0.65,
    suggestedByHeuristic: false,
    confirmedByPilot: true,
    heuristicConfidence: null,
  },
  {
    id: 'demo-punch-out',
    kind: 'punch-outs',
    startS: 0.7,
    endS: 1.3,
    suggestedByHeuristic: false,
    confirmedByPilot: true,
    heuristicConfidence: null,
  },
  {
    id: 'demo-hover-settle',
    kind: 'hover',
    startS: 1.35,
    endS: 2.35,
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
