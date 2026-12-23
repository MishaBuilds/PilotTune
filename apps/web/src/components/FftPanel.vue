<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AxisSpectrum, DspReport } from '@pilottune/dsp-engine';
import { parseCliSettings } from '@pilottune/tuner-rules';
import { statusChipClass, qualityText } from '../lib/format';
import { buildFftMarkers, type FftMarker } from '../lib/fft-markers';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

type GroupId = 'all' | 'hover' | 'punch-outs' | 'split-s';
const GROUPS: readonly GroupId[] = ['all', 'hover', 'punch-outs', 'split-s'];
const group = ref<GroupId>('all');

const report = computed<DspReport | null>(() => {
  const found = store.dspReports.find((candidate) => candidate.group === group.value);
  return found ?? null;
});

const PLOT = { left: 56, right: 920, top: 28, bottom: 136 } as const;
const GRID_STEPS = [0, 0.25, 0.5, 0.75, 1] as const;

function psdPath(spectrum: AxisSpectrum): string {
  const f = spectrum.frequenciesHz;
  const p = spectrum.psd;
  const n = f.length;
  if (n === 0) return '';
  const fMax = f[n - 1] ?? 1;
  let dbMin = Number.POSITIVE_INFINITY;
  let dbMax = Number.NEGATIVE_INFINITY;
  const db: number[] = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const value = 10 * Math.log10((p[i] ?? 0) + 1e-12);
    db[i] = value;
    if (value < dbMin) dbMin = value;
    if (value > dbMax) dbMax = value;
  }
  const dbSpan = Math.max(1e-6, dbMax - dbMin);
  const points: string[] = [];
  const plotW = PLOT.right - PLOT.left;
  const plotH = PLOT.bottom - PLOT.top;
  for (let i = 0; i < n; i++) {
    const x = PLOT.left + (plotW * (f[i] ?? 0)) / Math.max(1e-9, fMax);
    const y = PLOT.bottom - (plotH * (db[i]! - dbMin)) / dbSpan;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

const axisOrder = ['roll', 'pitch', 'yaw'] as const;

function fMax(spectrum: AxisSpectrum | null): number {
  if (spectrum === null) return 0;
  const f = spectrum.frequenciesHz;
  return f.length === 0 ? 0 : (f[f.length - 1] ?? 0);
}

/** Filter values actually present in the log headers or the loaded diff all. */
const overlayValues = computed<Record<string, string>>(() => {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(store.logHeader?.rawHeaders ?? {})) {
    out[key] = value;
  }
  if (store.backup !== null) {
    for (const setting of parseCliSettings(store.backup)) {
      out[setting.key] = setting.rawValue;
    }
  }
  return out;
});

const markers = computed<readonly FftMarker[]>(() => buildFftMarkers(overlayValues.value));

/** Markers that intersect the drawn band; a note has no geometry. */
function visibleMarkers(spectrum: AxisSpectrum | null): readonly FftMarker[] {
  const max = fMax(spectrum);
  if (!(max > 0)) return [];
  return markers.value.filter((marker) => marker.kind !== 'note' && marker.minHz < max);
}

function hzToX(hz: number, spectrum: AxisSpectrum | null): number {
  const max = Math.max(1e-9, fMax(spectrum));
  return PLOT.left + ((PLOT.right - PLOT.left) * Math.min(Math.max(0, hz), max)) / max;
}

function markerWidth(marker: FftMarker, spectrum: AxisSpectrum | null): number {
  return Math.max(1, hzToX(marker.maxHz, spectrum) - hzToX(marker.minHz, spectrum));
}
</script>

<template>
  <section class="panel" aria-labelledby="fft-title">
    <div class="panel-head">
      <h2 id="fft-title">{{ t('panel.fft') }}</h2>
      <label class="field field-narrow">
        <span>Group</span>
        <select v-model="group">
          <option v-for="id in GROUPS" :key="id" :value="id">{{ id }}</option>
        </select>
      </label>
    </div>

    <div class="panel-body">
      <p v-if="!store.analysisDone" class="empty">
        No analysis yet. Run the analysis after the log parses; group reports need confirmed
        segments for that maneuver.
      </p>

      <template v-else-if="report !== null">
        <p>
          Quality: <span :class="statusChipClass(report.quality.status)">{{ qualityText(report.quality) }}</span>
        </p>

        <div v-if="report.fftFiltered === null" class="alert alert-caution" role="status">
          FFT unavailable for this group (no confirmed segments or no gyro stream).
        </div>

        <template v-else>
          <svg
            v-for="axis in axisOrder"
            :key="axis"
            viewBox="0 0 960 176"
            class="fft-svg"
            role="img"
            :aria-label="`PSD ${axis} axis in dB over frequency in Hz, 0 to ${fMax(report.fftFiltered.axes[axis]!).toFixed(0)} Hz`"
          >
            <text x="16" y="18" class="lane-label">{{ axis }} · PSD (dB)</text>
            <text x="920" y="18" text-anchor="end" class="axis-label">Hz →</text>
            <g aria-hidden="true">
              <line
                v-for="step in GRID_STEPS"
                :key="`h-${step}`"
                :x1="PLOT.left"
                :y1="PLOT.top + (PLOT.bottom - PLOT.top) * step"
                :x2="PLOT.right"
                :y2="PLOT.top + (PLOT.bottom - PLOT.top) * step"
                class="curve-grid"
              />
              <line
                v-for="step in GRID_STEPS"
                :key="`v-${step}`"
                :x1="PLOT.left + (PLOT.right - PLOT.left) * step"
                :y1="PLOT.top"
                :x2="PLOT.left + (PLOT.right - PLOT.left) * step"
                :y2="PLOT.bottom"
                class="curve-grid"
              />
              <line :x1="PLOT.left" :y1="PLOT.bottom" :x2="PLOT.right" :y2="PLOT.bottom" class="axis-line" />
              <line :x1="PLOT.left" :y1="PLOT.top" :x2="PLOT.left" :y2="PLOT.bottom" class="axis-line" />
            </g>
            <g
              v-for="marker in visibleMarkers(report.fftFiltered.axes[axis]!)"
              :key="marker.id"
              role="img"
              :aria-label="marker.label"
            >
              <title>{{ marker.label }}</title>
              <rect
                v-if="marker.kind === 'zone'"
                :x="hzToX(marker.minHz, report.fftFiltered.axes[axis]!)"
                :y="PLOT.top"
                :width="markerWidth(marker, report.fftFiltered.axes[axis]!)"
                :height="PLOT.bottom - PLOT.top"
                class="fft-zone"
              />
              <line
                v-else
                :x1="hzToX(marker.minHz, report.fftFiltered.axes[axis]!)"
                :y1="PLOT.top"
                :x2="hzToX(marker.minHz, report.fftFiltered.axes[axis]!)"
                :y2="PLOT.bottom"
                class="fft-marker-line"
              />
            </g>
            <polyline
              v-if="report.fftFiltered.axes[axis] !== null"
              :points="psdPath(report.fftFiltered.axes[axis]!)"
              class="fft-line"
            />
            <text :x="PLOT.left" y="158" class="axis-label">0</text>
            <text :x="(PLOT.left + PLOT.right) / 2" y="158" text-anchor="middle" class="axis-label">
              {{ (fMax(report.fftFiltered.axes[axis]!) / 2).toFixed(0) }}
            </text>
            <text :x="PLOT.right" y="158" text-anchor="end" class="axis-label">
              {{ fMax(report.fftFiltered.axes[axis]!).toFixed(0) }} Hz
            </text>
          </svg>
          <p class="chart-caption">
            PSD per axis: frequency in Hz on the horizontal axis, magnitude in dB (log-scaled
            frequency). Peak chips below list Hz and prominence in dB.
          </p>

          <ul v-if="markers.length > 0" class="fft-legend" aria-label="Filter and RPM overlays">
            <li v-for="marker in markers" :key="marker.id">
              <span class="fft-legend-swatch" :class="marker.kind" aria-hidden="true"></span>
              {{ marker.label }}
            </li>
          </ul>

          <table class="table">
            <thead>
              <tr>
                <th scope="col">Axis</th>
                <th scope="col">Band RMS (deg/s)</th>
                <th scope="col">Peaks (Hz, prominence dB)</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="axis in axisOrder" :key="axis">
                <th scope="row">{{ axis }}</th>
                <td>
                  {{
                    report.fftFiltered.axes[axis] !== null
                      ? (report.fftFiltered.axes[axis]!.bandRmsDps ?? '—')
                      : '—'
                  }}
                </td>
                <td>
                  <span
                    v-for="(peak, index) in report.fftFiltered.axes[axis]?.peaks ?? []"
                    :key="index"
                    class="chip"
                  >
                    {{ peak.frequencyHz.toFixed(1) }} Hz / {{ peak.prominenceDb.toFixed(1) }} dB
                  </span>
                  <span v-if="(report.fftFiltered.axes[axis]?.peaks ?? []).length === 0">—</span>
                </td>
              </tr>
            </tbody>
          </table>
          <p class="empty">
            Sample rate {{ report.fftFiltered.sampleRateHz.toFixed(0) }} Hz ·
            {{ report.fftFiltered.segmentSamples }} samples per segment · resample
            {{ report.fftFiltered.resample.method }} @ {{ report.fftFiltered.resample.targetRateHz.toFixed(0) }} Hz.
            Unfiltered gyro FFT: {{ report.fftUnfiltered !== null ? 'available' : 'absent in this log' }}.
          </p>
        </template>
      </template>
    </div>
  </section>
</template>
