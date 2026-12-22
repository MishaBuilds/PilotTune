import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useAppStore = defineStore('app', () => {
  const name = ref('PilotTune');
  const release = ref('v0.1 in development');

  return { name, release };
});
