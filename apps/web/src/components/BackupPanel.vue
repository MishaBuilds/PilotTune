<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();
const pasteText = ref('');

async function onPaste(): Promise<void> {
  if (pasteText.value.trim() === '') return;
  await store.loadBackupText(pasteText.value);
}

async function onFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file !== undefined) await store.loadBackupText(await file.text());
  input.value = '';
}
</script>

<template>
  <section class="panel" aria-labelledby="backup-title">
    <div class="panel-head">
      <h2 id="backup-title">{{ t('panel.backup') }}</h2>
      <span v-if="store.backupBusy" class="ui-badge warn">hashing…</span>
    </div>

    <div class="panel-body">
      <label class="field">
        <span>Paste `diff all` output</span>
        <textarea
          v-model="pasteText"
          rows="6"
          placeholder="# diff all …"
          spellcheck="false"
        ></textarea>
      </label>
      <div class="row">
        <button type="button" class="btn" :disabled="store.backupBusy" @click="onPaste">
          Parse pasted backup
        </button>
        <label class="btn btn-quiet">
          Load .txt file
          <input type="file" accept=".txt,.log,text/plain" hidden @change="onFile" />
        </label>
      </div>

      <p v-if="store.backup === null && store.backupRejection === null" class="empty">
        No backup loaded. Parsing runs the firmware version gate before anything else.
      </p>

      <div v-if="store.backupRejection !== null" class="alert alert-error" role="alert">
        <strong>Unsupported firmware version.</strong>
        <span>
          Raw version:
          <code>{{ store.backupRejection.gate.ok === false ? (store.backupRejection.gate.rawVersion ?? 'missing') : '' }}</code>
          — gate code
          <code>{{ store.backupRejection.gate.ok === false ? store.backupRejection.gate.code : '' }}</code>.
          No further processing happens for this backup.
        </span>
      </div>

      <dl v-if="store.backup !== null" class="kv">
        <div>
          <dt>Firmware</dt>
          <dd><code>{{ store.backup.version.raw }}</code> (family {{ store.backup.version.family }})</dd>
        </div>
        <div>
          <dt>Craft name</dt>
          <dd>{{ store.backup.identity.craftName ?? '—' }}</dd>
        </div>
        <div>
          <dt>Build date</dt>
          <dd>{{ store.backup.identity.buildDate ?? '—' }}</dd>
        </div>
        <div>
          <dt>Git hash</dt>
          <dd>{{ store.backup.identity.gitHash ?? '—' }}</dd>
        </div>
      </dl>
      <details v-if="store.backup !== null" class="ui-disclosure">
        <summary>{{ t('common.technicalDetails') }}</summary>
        <div class="ui-disclosure-body">
          <dl class="kv">
            <div>
              <dt>Backup SHA-256</dt>
              <dd><code class="sha">{{ store.backup.sha256 }}</code></dd>
            </div>
          </dl>
        </div>
      </details>
    </div>
  </section>
</template>
