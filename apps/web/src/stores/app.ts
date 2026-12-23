import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import type { SharedConfigV1 } from '../lib/config-card';

export const useAppStore = defineStore('app', () => {
  const name = ref('PilotTune');
  const release = ref('v0.2.0-alpha');

  /** A decoded #share= config shown in the share card preview (never the session). */
  const shareConfig = shallowRef<SharedConfigV1 | null>(null);
  /** A decoded #share= config handed to the DNA Transfer panel by the user. */
  const pendingDnaConfig = shallowRef<SharedConfigV1 | null>(null);

  function setShareConfig(config: SharedConfigV1 | null): void {
    shareConfig.value = config;
  }

  function sendToDna(config: SharedConfigV1): void {
    pendingDnaConfig.value = config;
  }

  function consumeDnaConfig(): SharedConfigV1 | null {
    const config = pendingDnaConfig.value;
    pendingDnaConfig.value = null;
    return config;
  }

  return {
    name,
    release,
    shareConfig,
    pendingDnaConfig,
    setShareConfig,
    sendToDna,
    consumeDnaConfig,
  };
});
