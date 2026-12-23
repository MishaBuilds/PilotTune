<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  FcClient,
  FcClientError,
  isWebSerialSupported,
  requestWebSerialTransport,
  type FcMetadata,
  type NavigatorWithSerial,
} from '@pilottune/fc-client';
import { cliBlockText, rollbackBlockText } from '../lib/cli-text';
import { setCommandsFromCliBlock } from '../lib/fc-cli';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();

// WebSerial is not in lib.dom yet; the client only needs this structural shape.
const navigatorLike = (
  typeof navigator === 'undefined' ? undefined : navigator
) as unknown as NavigatorWithSerial | undefined;
const supported = isWebSerialSupported(navigatorLike);
const connection = ref<'closed' | 'connecting' | 'open'>('closed');
const busy = ref(false);
const metadata = ref<FcMetadata | null>(null);
const backupSha = ref<string | null>(null);
const backupConfirmed = ref(false);
const lastApplyOk = ref(false);
const message = ref<string | null>(null);
const errorText = ref<string | null>(null);

let client: FcClient | null = null;

const planWritable = computed(
  () => store.plan !== null && store.plan.writeRecommendationsAllowed,
);
const canApply = computed(
  () =>
    connection.value === 'open' &&
    planWritable.value &&
    backupConfirmed.value &&
    backupSha.value !== null &&
    !busy.value,
);

function describeError(error: unknown): string {
  if (error instanceof FcClientError) return `${error.code}: ${error.message}`;
  return String(error);
}

const { t } = useI18n();

async function connect(): Promise<void> {
  if (!supported || busy.value) return;
  busy.value = true;
  errorText.value = null;
  message.value = null;
  connection.value = 'connecting';
  try {
    if (navigatorLike === undefined) return;
    const transport = await requestWebSerialTransport(navigatorLike);
    const next = new FcClient({ transport });
    await next.open();
    client = next;
    metadata.value = await next.readMetadata();
    connection.value = 'open';
    message.value = 'Connected. Read diff all before any write.';
  } catch (error) {
    connection.value = 'closed';
    errorText.value = describeError(error);
  } finally {
    busy.value = false;
  }
}

async function disconnect(): Promise<void> {
  busy.value = true;
  try {
    await client?.close();
  } catch (error) {
    errorText.value = describeError(error);
  } finally {
    client = null;
    connection.value = 'closed';
    metadata.value = null;
    backupSha.value = null;
    backupConfirmed.value = false;
    lastApplyOk.value = false;
    busy.value = false;
  }
}

async function readBackup(): Promise<void> {
  if (client === null || busy.value) return;
  busy.value = true;
  errorText.value = null;
  message.value = null;
  try {
    const backup = await client.readDiffAll();
    await store.loadBackupText(backup.text);
    backupSha.value = backup.sha256;
    backupConfirmed.value = false;
    lastApplyOk.value = false;
    message.value = `diff all captured (${backup.text.length} chars). Save it and confirm before writing.`;
  } catch (error) {
    errorText.value = describeError(error);
  } finally {
    busy.value = false;
  }
}

async function applyBlock(kind: 'plan' | 'rollback'): Promise<void> {
  if (client === null || store.plan === null || !canApply.value) return;
  const block = kind === 'rollback' ? rollbackBlockText(store.plan) : cliBlockText(store.plan);
  const commands = setCommandsFromCliBlock(block);
  if (commands.length === 0) return;
  const label = kind === 'rollback' ? 'rollback' : 'plan';
  if (
    !window.confirm(
      `Send ${commands.length} ${label} CLI command(s) to the FC? This changes settings but does NOT save them. Save is a separate step.`,
    )
  ) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  message.value = null;
  try {
    const result = await client.applyCommands(commands, {
      backupConfirmed: true,
      ...(backupSha.value !== null ? { backupSha256: backupSha.value } : {}),
    });
    lastApplyOk.value = result.ok;
    if (result.ok) {
      message.value = `${commands.length} command(s) sent. Nothing is saved yet. Test, then save explicitly or roll back.`;
    } else {
      errorText.value = `Stopped at command ${(result.failedIndex ?? 0) + 1}: ${result.failedCommand ?? ''}. Batch failed; save is blocked.`;
    }
  } catch (error) {
    lastApplyOk.value = false;
    errorText.value = describeError(error);
  } finally {
    busy.value = false;
  }
}

async function save(): Promise<void> {
  if (client === null || !lastApplyOk.value || busy.value) return;
  if (
    !window.confirm(
      'Save the applied CLI settings and reboot the FC? Only do this after the full batch succeeded. If save times out, do not retry blindly.',
    )
  ) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  message.value = null;
  try {
    const result = await client.saveConfig({ confirm: true });
    message.value = result.rebooted
      ? 'save sent; the FC rebooted and the port closed.'
      : 'save sent; the FC answered.';
    lastApplyOk.value = false;
  } catch (error) {
    errorText.value = describeError(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="panel" aria-labelledby="fc-title">
    <div class="panel-head">
      <h2 id="fc-title">{{ t('panel.fcConnect') }}</h2>
      <span class="chip chip-caution">experimental / untested on real FC</span>
    </div>

    <div class="panel-body">
      <p class="empty">
        Optional shortcut. The default path stays manual: load a `.txt` backup and paste the CLI
        block into Betaflight yourself. Everything here is mock-tested only; no physical FC
        validation yet.
      </p>

      <p v-if="!supported" class="alert alert-caution" role="status">
        WebSerial is unsupported in this browser. The manual backup and clipboard path still
        works.
      </p>

      <template v-else>
        <div class="row">
          <button
            v-if="connection === 'closed'"
            type="button"
            class="btn"
            :disabled="busy"
            @click="connect"
          >
            Connect FC
          </button>
          <button
            v-else
            type="button"
            class="btn btn-quiet"
            :disabled="busy"
            @click="disconnect"
          >
            Disconnect
          </button>
          <span class="chip" :class="connection === 'open' ? 'chip-ok' : 'chip-caution'">
            {{ connection }}
          </span>
        </div>

        <dl v-if="metadata !== null" class="kv">
          <div>
            <dt>Firmware</dt>
            <dd><code>{{ metadata.version ?? 'unknown' }}</code></dd>
          </div>
          <div>
            <dt>Variant</dt>
            <dd><code>{{ metadata.variant ?? 'unknown' }}</code></dd>
          </div>
          <div>
            <dt>MSP API</dt>
            <dd>
              <code>{{ metadata.apiVersion ?? 'unknown' }}</code>
              (protocol {{ metadata.protocolVersion ?? 'unknown' }})
            </dd>
          </div>
        </dl>

        <div v-if="connection === 'open'" class="row">
          <button type="button" class="btn" :disabled="busy" @click="readBackup">
            Read diff all backup
          </button>
        </div>

        <details v-if="backupSha !== null" class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <p>
              Session backup SHA-256: <code class="sha">{{ backupSha }}</code>
            </p>
          </div>
        </details>

        <label v-if="backupSha !== null" class="check-row">
          <input v-model="backupConfirmed" type="checkbox" />
          <span>I saved this backup and confirm it came from this connection.</span>
        </label>

        <template v-if="planWritable">
          <div class="row">
            <button
              type="button"
              class="btn"
              :disabled="!canApply"
              @click="applyBlock('plan')"
            >
              Apply plan CLI (no save)
            </button>
            <button
              type="button"
              class="btn btn-quiet"
              :disabled="!canApply"
              @click="applyBlock('rollback')"
            >
              Rollback (no save)
            </button>
            <button type="button" class="btn" :disabled="!lastApplyOk || busy" @click="save">
              Save to FC (explicit)
            </button>
          </div>
          <p class="empty">
            Writes are blocked until a same-session backup is read and confirmed. `save` is a
            separate explicit step and is never retried automatically.
          </p>
        </template>
        <p v-else class="empty">
          Build an allowed change plan first; the apply buttons stay disabled until then.
        </p>
      </template>

      <p v-if="message !== null" class="alert alert-caution" role="status">{{ message }}</p>
      <p v-if="errorText !== null" class="alert alert-error" role="alert">{{ errorText }}</p>
    </div>
  </section>
</template>
