import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from './app';

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('app store', () => {
  it('starts with the product identity and pre-release label', () => {
    const store = useAppStore();

    expect(store.name).toBe('PilotTune');
    expect(store.release).toBe('v0.1 in development');
  });
});
