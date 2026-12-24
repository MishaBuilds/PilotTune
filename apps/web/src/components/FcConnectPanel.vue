<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  FcClient,
  FcClientError,
  isWebSerialSupported,
  requestWebSerialTransport,
  type FcMetadata,
  type NavigatorWithSerial,
} from '@pilottune/fc-client';
import { cliBlockText, rollbackBlockText } from '../lib/cli-text';
import { setCommandsFromCliBlock, planBackupMatches } from '../lib/fc-cli';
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

const activePlan = computed(() => store.activePlan);
const planWritable = computed(
  () => activePlan.value !== null && activePlan.value.writeRecommendationsAllowed,
);
const backupMatchesPlan = computed(() =>
  planBackupMatches(activePlan.value, backupSha.value),
);
const backupMismatch = computed(
  () =>
    backupSha.value !== null &&
    store.plan !== null &&
    store.plan.backupSha256 !== backupSha.value,
);
const canApply = computed(
  () =>
    connection.value === 'open' &&
    planWritable.value &&
    backupConfirmed.value &&
    backupMatchesPlan.value &&
    !busy.value,
);
const canRollback = computed(
  () =>
    connection.value === 'open' &&
    planWritable.value &&
    backupMatchesPlan.value &&
    !busy.value &&
    (lastApplyOk.value || backupConfirmed.value),
);

function resetWriteConfirmation(): void {
  backupConfirmed.value = false;
  lastApplyOk.value = false;
}

// Any new backup or rebuilt plan invalidates earlier write confirmations.
watch(() => store.backup, resetWriteConfirmation);
watch(() => store.plan, resetWriteConfirmation);

function describeError(error: unknown): string {
  if (error instanceof FcClientError) return `${error.code}: ${error.message}`;
  return String(error);
}

function handleClientError(error: unknown): string {
  if (error instanceof FcClientError && error.code === 'DISCONNECTED') {
    const current = client;
    client = null;
    if (current !== null) void current.close().catch(() => undefined);
    connection.value = 'closed';
    metadata.value = null;
    backupSha.value = null;
    resetWriteConfirmation();
  }
  return describeError(error);
}

function closeClientOnUnmount(): void {
  const current = client;
  client = null;
  if (current !== null) void current.close().catch(() => undefined);
}

onBeforeUnmount(closeClientOnUnmount);

const { t } = useI18n();

function connectionLabel(value: 'closed' | 'connecting' | 'open'): string {
  if (value === 'open') return t('fc.connectionOpen');
  if (value === 'connecting') return t('fc.connectionConnecting');
  return t('fc.connectionClosed');
}

async function connect(): Promise<void> {
  if (!supported || busy.value) return;
  busy.value = true;
  errorText.value = null;
  message.value = null;
  connection.value = 'connecting';
  let next: FcClient | null = null;
  try {
    if (navigatorLike === undefined) return;
    const transport = await requestWebSerialTransport(navigatorLike);
    next = new FcClient({ transport });
    await next.open();
    client = next;
    resetWriteConfirmation();
    metadata.value = await next.readMetadata();
    resetWriteConfirmation();
    next = null;
    connection.value = 'open';
    message.value = t('fc.msgConnected');
  } catch (error) {
    if (next !== null) void next.close().catch(() => undefined);
    if (client === next) client = null;
    connection.value = 'closed';
    metadata.value = null;
    backupSha.value = null;
    resetWriteConfirmation();
    errorText.value = describeError(error);
  } finally {
    busy.value = false;
  }
}

async function disconnect(): Promise<void> {
  busy.value = true;
  try {
    const current = client;
    client = null;
    await current?.close();
  } catch (error) {
    errorText.value = describeError(error);
  } finally {
    client = null;
    connection.value = 'closed';
    metadata.value = null;
    backupSha.value = null;
    resetWriteConfirmation();
    busy.value = false;
  }
}

async function readBackup(): Promise<void> {
  if (client === null || busy.value) return;
  busy.value = true;
  errorText.value = null;
  message.value = null;
  try {
    resetWriteConfirmation();
    const backup = await client.readDiffAll();
    await store.loadBackupText(backup.text);
    backupSha.value = backup.sha256;
    resetWriteConfirmation();
    message.value = t('fc.msgBackupCaptured', { chars: backup.text.length });
  } catch (error) {
    errorText.value = handleClientError(error);
  } finally {
    busy.value = false;
  }
}

async function applyBlock(kind: 'plan' | 'rollback'): Promise<void> {
  const plan = activePlan.value;
  if (client === null || plan === null || !backupMatchesPlan.value) return;
  if (kind === 'plan' ? !canApply.value : !canRollback.value) return;
  const block = kind === 'rollback' ? rollbackBlockText(plan) : cliBlockText(plan);
  const commands = setCommandsFromCliBlock(block);
  if (commands.length === 0) return;
  const label = kind === 'rollback' ? t('fc.kindRollback') : t('fc.kindPlan');
  if (
    !window.confirm(
      t('fc.confirmSend', { count: commands.length, kind: label }),
    )
  ) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  message.value = null;
  try {
    // Bind the client check to the plan's evidence hash, never to itself.
    const result = await client.applyCommands(commands, {
      backupConfirmed: true,
      backupSha256: plan.backupSha256,
    });
    lastApplyOk.value = result.ok;
    if (result.ok) {
      message.value = t('fc.msgSent', { count: commands.length });
    } else {
      errorText.value = t('fc.msgStopped', {
        index: (result.failedIndex ?? 0) + 1,
        command: result.failedCommand ?? '',
      });
    }
  } catch (error) {
    lastApplyOk.value = false;
    errorText.value = handleClientError(error);
  } finally {
    busy.value = false;
  }
}

async function save(): Promise<void> {
  if (client === null || !lastApplyOk.value || busy.value) return;
  if (!window.confirm(t('fc.confirmSave'))) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  message.value = null;
  try {
    const result = await client.saveConfig({ confirm: true });
    message.value = result.rebooted
      ? t('fc.msgSavedRebooted')
      : t('fc.msgSavedAnswered');
    lastApplyOk.value = false;
  } catch (error) {
    errorText.value = handleClientError(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="panel" aria-labelledby="fc-title">
    <div class="panel-head">
      <h2 id="fc-title">{{ t('panel.fcConnect') }}</h2>
      <span class="chip chip-caution">{{ t('fc.chip') }}</span>
    </div>

    <div class="panel-body">
      <p class="empty">
        {{ t('fc.lede') }}
      </p>

      <p v-if="!supported" class="alert alert-caution" role="status">
        {{ t('fc.unsupported') }}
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
            {{ t('fc.connect') }}
          </button>
          <button
            v-else
            type="button"
            class="btn btn-quiet"
            :disabled="busy"
            @click="disconnect"
          >
            {{ t('fc.disconnect') }}
          </button>
          <span class="chip" :class="connection === 'open' ? 'chip-ok' : 'chip-caution'">
            {{ connectionLabel(connection) }}
          </span>
        </div>

        <dl v-if="metadata !== null" class="kv">
          <div>
            <dt>{{ t('fc.firmware') }}</dt>
            <dd><code>{{ metadata.version ?? t('fc.unknown') }}</code></dd>
          </div>
          <div>
            <dt>{{ t('fc.variant') }}</dt>
            <dd><code>{{ metadata.variant ?? t('fc.unknown') }}</code></dd>
          </div>
          <div>
            <dt>{{ t('fc.mspApi') }}</dt>
            <dd>
              <code>{{ metadata.apiVersion ?? t('fc.unknown') }}</code>
              {{ t('fc.protocol', { version: metadata.protocolVersion ?? t('fc.unknown') }) }}
            </dd>
          </div>
        </dl>

        <div v-if="connection === 'open'" class="row">
          <button type="button" class="btn" :disabled="busy" @click="readBackup">
            {{ t('fc.readBackup') }}
          </button>
        </div>

        <details v-if="backupSha !== null" class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <p>
              {{ t('fc.sessionBackupSha') }} <code class="sha">{{ backupSha }}</code>
            </p>
          </div>
        </details>

        <p v-if="backupMismatch" class="alert alert-error" role="alert">
          {{ t('fc.msgBackupMismatch') }}
        </p>

        <label v-if="backupSha !== null" class="check-row">
          <input v-model="backupConfirmed" type="checkbox" />
          <span>{{ t('fc.confirmBackup') }}</span>
        </label>

        <template v-if="planWritable">
          <div class="row">
            <button
              type="button"
              class="btn"
              :disabled="!canApply"
              @click="applyBlock('plan')"
            >
              {{ t('fc.applyPlan') }}
            </button>
            <button
              type="button"
              class="btn btn-quiet"
              :disabled="!canRollback"
              @click="applyBlock('rollback')"
            >
              {{ t('fc.rollback') }}
            </button>
            <button type="button" class="btn" :disabled="!lastApplyOk || busy" @click="save">
              {{ t('fc.saveToFc') }}
            </button>
          </div>
          <p class="empty">
            {{ t('fc.writeBlockedNote') }}
          </p>
        </template>
        <p v-else class="empty">
          {{ t('fc.planNeeded') }}
        </p>
      </template>

      <p v-if="message !== null" class="alert alert-caution" role="status">{{ message }}</p>
      <p v-if="errorText !== null" class="alert alert-error" role="alert">{{ errorText }}</p>
    </div>
  </section>
</template>
