<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { useAppStore } from './stores/app';

const { name, release } = storeToRefs(useAppStore());

const modes = [
  {
    index: '01',
    title: 'Full Loop',
    summary:
      'For 5-inch builds and TinyWhoops with Blackbox. Manual maneuver labels, FFT and step response, then a version-gated CLI plan.',
    requirements: ['diff all backup', '.bbl / .bfl log'],
  },
  {
    index: '02',
    title: 'Stick-First',
    summary:
      'For 1S TinyWhoops without dataflash. Audit the backup, capture stick inputs, add a symptom check, and get only safe deltas.',
    requirements: ['diff all backup', 'Gamepad / WebHID sticks'],
  },
];
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <a class="wordmark" href="#top" aria-label="PilotTune home">{{ name }}</a>
      <span class="release">{{ release }}</span>
    </header>

    <main id="top">
      <section class="hero" aria-labelledby="hero-title">
        <p class="eyebrow">Local-first FPV tuning workbench</p>
        <h1 id="hero-title">Tune what you actually fly.</h1>
        <p class="lede">
          PilotTune turns Betaflight backups and Blackbox logs into explainable tuning steps.
          Files stay on this device. No account, no upload, no server.
        </p>
        <ul class="facts" aria-label="Product facts">
          <li>Zero mandatory backend</li>
          <li>Zero mandatory LLM</li>
          <li>Works offline</li>
        </ul>
      </section>

      <section class="modes" aria-labelledby="modes-title">
        <div class="section-head">
          <h2 id="modes-title">Two flight paths</h2>
          <p>Scope of v0.1</p>
        </div>

        <div class="mode-grid">
          <article v-for="mode in modes" :key="mode.index" class="mode-card">
            <div class="mode-head">
              <span class="mode-index">{{ mode.index }}</span>
              <h3>{{ mode.title }}</h3>
            </div>
            <p class="mode-summary">{{ mode.summary }}</p>
            <ul class="requirements" :aria-label="`${mode.title} inputs`">
              <li v-for="item in mode.requirements" :key="item">{{ item }}</li>
            </ul>
          </article>
        </div>
      </section>

      <section class="status-panel" aria-labelledby="status-title">
        <div>
          <p class="eyebrow">Current state</p>
          <h2 id="status-title">PR-0 scaffold is in place.</h2>
          <p>
            Workspace packages, contracts, test harness, and CI are ready. Log import and tuning
            arrive in PR-1 through PR-5.
          </p>
        </div>
        <span class="status-dot" aria-hidden="true"></span>
      </section>
    </main>

    <footer class="footer">
      <span>Apache-2.0</span>
      <span>Runs in your browser</span>
      <span>Clean-room implementation</span>
    </footer>
  </div>
</template>
