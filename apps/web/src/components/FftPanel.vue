<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AxisSpectrum, DspReport } from '@pilottune/dsp-engine';
import { statusChipClass, qualityText } from '../lib/format';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();

type GroupId = 'all' | 'hover' | 'punch-outs' | 'split-s';
const GROUPS: readonly GroupId[] = ['all', 'hover', 'punch-outs', 'split-s'];
const group = ref<GroupId>('all');

const report = computed<DspReport | null>(() => {
  const found = store.dspReports.find((candidate) => candidate.group === group.value);
  return found ?? null;
});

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
  for (let i = 0; i < n; i++) {
    const x = 20 + (940 * (f[i] ?? 0)) / Math.max(1e-9, fMax);
    const y = 120 - (100 * (db[i]! - dbMin)) / dbSpan;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

const axisOrder = ['roll', 'pitch', 'yaw'] as const;
</script>

<template>
  <section class="panel" aria-labelledby="fft-title">
    <div class="panel-head">
      <h2 id="fft-title">FFT (filtered gyro)</h2>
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
            viewBox="0 0 960 140"
            class="fft-svg"
            role="img"
            :aria-label="`PSD ${axis} axis, log scale`"
          >
            <text x="8" y="16" class="lane-label">{{ axis }}</text>
            <polyline
              v-if="report.fftFiltered.axes[axis] !== null"
              :points="psdPath(report.fftFiltered.axes[axis]!)"
              class="fft-line"
            />
          </svg>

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
