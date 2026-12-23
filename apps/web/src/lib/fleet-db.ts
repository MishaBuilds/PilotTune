/**
 * Local Fleet History: a thin IndexedDB repository (schema v1) plus compact
 * FFT snapshots for wear/noise tracking.
 *
 * No library: one promise wrapper around IDBRequest and transaction
 * completion. When IndexedDB is missing or blocked (private window, denied
 * storage), `openFleetRepository` resolves to null and the UI degrades to the
 * existing JSON export/import path instead of failing.
 *
 * Stored sessions keep the same `SessionRecordV1` shape as project JSON, so
 * garage data exports and imports through the current JSON path.
 */
import type { SessionRecordV1 } from '@pilottune/tuner-rules';
import type { DspReport } from '@pilottune/dsp-engine';

export const FLEET_DB_NAME = 'pilottune-fleet';
export const FLEET_DB_VERSION = 1;
export const QUADS_STORE = 'quads';
export const SESSIONS_STORE = 'sessions';
export const SESSIONS_BY_QUAD_INDEX = 'by-quad';

/** Named threshold: a band must grow by this many dB to warn. */
export const NOISE_GROWTH_WARN_DB = 6;

/** Named motor/frame bands for wear comparison. */
export const NOISE_BANDS = [
  { id: 'frame', label: 'Frame / propwash', minHz: 40, maxHz: 120 },
  { id: 'motor', label: 'Motor', minHz: 120, maxHz: 600 },
] as const;

export type NoiseBandId = (typeof NOISE_BANDS)[number]['id'];

export const QUAD_CLASSES = ['5-inch-racing', '5-inch-freestyle', 'tinywhoop-1s'] as const;
export type QuadClass = (typeof QUAD_CLASSES)[number];

export interface QuadRecord {
  readonly id: string;
  readonly name: string;
  readonly craftClass: QuadClass;
  readonly notes: string;
  readonly createdAt: string;
}

export interface FftAxisSnapshot {
  readonly frequenciesHz: readonly number[];
  readonly psd: readonly number[];
}

export interface FftSnapshot {
  readonly group: string;
  readonly sampleRateHz: number;
  readonly axes: {
    readonly roll: FftAxisSnapshot | null;
    readonly pitch: FftAxisSnapshot | null;
    readonly yaw: FftAxisSnapshot | null;
  };
}

export interface StoredSession {
  readonly id: string;
  readonly quadId: string;
  readonly savedAt: string;
  readonly record: SessionRecordV1;
  readonly fft: FftSnapshot | null;
}

export interface FleetRepository {
  listQuads(): Promise<QuadRecord[]>;
  putQuad(quad: QuadRecord): Promise<void>;
  deleteQuad(quadId: string): Promise<void>;
  listSessions(quadId?: string): Promise<StoredSession[]>;
  putSession(session: StoredSession): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  clearAll(): Promise<void>;
}

const SNAPSHOT_BINS = 128;

export function newId(prefix: string): string {
  const random =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

/** Keep only a bounded, JSON-safe FFT slice for long-term wear tracking. */
export function compactFftSnapshot(reports: readonly DspReport[]): FftSnapshot | null {
  const report =
    reports.find((candidate) => candidate.group === 'all' && candidate.fftFiltered !== null) ??
    reports.find((candidate) => candidate.fftFiltered !== null);
  const fft = report?.fftFiltered ?? null;
  if (report === undefined || fft === null) return null;
  const compactAxis = (axis: FftAxisSnapshotInput | null): FftAxisSnapshot | null => {
    if (axis === null || axis.frequenciesHz.length === 0) return null;
    const stride = Math.max(1, Math.ceil(axis.frequenciesHz.length / SNAPSHOT_BINS));
    const frequenciesHz: number[] = [];
    const psd: number[] = [];
    for (let i = 0; i < axis.frequenciesHz.length; i += stride) {
      frequenciesHz.push(axis.frequenciesHz[i]!);
      psd.push(axis.psd[i]!);
    }
    const last = axis.frequenciesHz.length - 1;
    if (frequenciesHz[frequenciesHz.length - 1] !== axis.frequenciesHz[last]) {
      frequenciesHz.push(axis.frequenciesHz[last]!);
      psd.push(axis.psd[last]!);
    }
    return { frequenciesHz, psd };
  };
  return {
    group: report.group,
    sampleRateHz: fft.sampleRateHz,
    axes: {
      roll: compactAxis(fft.axes.roll),
      pitch: compactAxis(fft.axes.pitch),
      yaw: compactAxis(fft.axes.yaw),
    },
  };
}

interface FftAxisSnapshotInput {
  readonly frequenciesHz: ArrayLike<number>;
  readonly psd: ArrayLike<number>;
}

function meanBandDb(axis: FftAxisSnapshot | null, band: (typeof NOISE_BANDS)[number]): number | null {
  if (axis === null) return null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < axis.frequenciesHz.length; i++) {
    const hz = axis.frequenciesHz[i]!;
    if (hz < band.minHz || hz > band.maxHz) continue;
    const psd = axis.psd[i]!;
    sum += 10 * Math.log10(psd + 1e-12);
    count++;
  }
  return count === 0 ? null : sum / count;
}

export interface NoiseBandDelta {
  readonly bandId: NoiseBandId;
  readonly label: string;
  readonly axis: 'roll' | 'pitch' | 'yaw';
  readonly previousDb: number | null;
  readonly currentDb: number | null;
  readonly deltaDb: number | null;
  readonly status: 'ok' | 'warn' | 'insufficient';
}

export interface NoiseComparison {
  readonly status: 'ok' | 'warn' | 'insufficient';
  readonly thresholdDb: number;
  readonly deltas: readonly NoiseBandDelta[];
}

const AXES = ['roll', 'pitch', 'yaw'] as const;

/** Compare two saved FFT snapshots; a positive delta means more noise now. */
export function compareFftSnapshots(
  previous: FftSnapshot | null,
  current: FftSnapshot | null,
): NoiseComparison {
  if (previous === null || current === null) {
    return { status: 'insufficient', thresholdDb: NOISE_GROWTH_WARN_DB, deltas: [] };
  }
  const deltas: NoiseBandDelta[] = [];
  for (const axis of AXES) {
    for (const band of NOISE_BANDS) {
      const previousDb = meanBandDb(previous.axes[axis], band);
      const currentDb = meanBandDb(current.axes[axis], band);
      const deltaDb = previousDb !== null && currentDb !== null ? currentDb - previousDb : null;
      deltas.push({
        bandId: band.id,
        label: band.label,
        axis,
        previousDb,
        currentDb,
        deltaDb,
        status:
          deltaDb === null ? 'insufficient' : deltaDb >= NOISE_GROWTH_WARN_DB ? 'warn' : 'ok',
      });
    }
  }
  const status = deltas.some((delta) => delta.status === 'warn')
    ? 'warn'
    : deltas.every((delta) => delta.status === 'insufficient')
      ? 'insufficient'
      : 'ok';
  return { status, thresholdDb: NOISE_GROWTH_WARN_DB, deltas };
}

// ---------- thin IndexedDB wrapper ----------

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction failed'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(FLEET_DB_NAME, FLEET_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(QUADS_STORE)) {
        db.createObjectStore(QUADS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        const sessions = db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
        sessions.createIndex(SESSIONS_BY_QUAD_INDEX, 'quadId', { unique: false });
      }
    };
    request.onblocked = () => reject(new Error('IndexedDB upgrade is blocked by another tab'));
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
    request.onsuccess = () => resolve(request.result);
  });
}

class IdbFleetRepository implements FleetRepository {
  private readonly db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.db = db;
  }

  private async getAll<T>(storeName: string, indexName?: string, key?: IDBValidKey): Promise<T[]> {
    const transaction = this.db.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const source = indexName === undefined ? store : store.index(indexName);
    const request = (key === undefined ? source.getAll() : source.getAll(key)) as IDBRequest<T[]>;
    const result = await requestToPromise(request);
    await transactionDone(transaction);
    return result;
  }

  private async put(storeName: string, value: unknown): Promise<void> {
    const transaction = this.db.transaction(storeName, 'readwrite');
    transaction.objectStore(storeName).put(value);
    await transactionDone(transaction);
  }

  private async deleteOne(storeName: string, key: IDBValidKey): Promise<void> {
    const transaction = this.db.transaction(storeName, 'readwrite');
    transaction.objectStore(storeName).delete(key);
    await transactionDone(transaction);
  }

  listQuads(): Promise<QuadRecord[]> {
    return this.getAll<QuadRecord>(QUADS_STORE);
  }

  putQuad(quad: QuadRecord): Promise<void> {
    return this.put(QUADS_STORE, quad);
  }

  async deleteQuad(quadId: string): Promise<void> {
    const transaction = this.db.transaction([QUADS_STORE, SESSIONS_STORE], 'readwrite');
    transaction.objectStore(QUADS_STORE).delete(quadId);
    const sessions = transaction.objectStore(SESSIONS_STORE);
    const cursor = sessions.index(SESSIONS_BY_QUAD_INDEX).openKeyCursor(IDBKeyRange.only(quadId));
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (entry === null) return;
      sessions.delete(entry.primaryKey);
      entry.continue();
    };
    await transactionDone(transaction);
  }

  listSessions(quadId?: string): Promise<StoredSession[]> {
    return quadId === undefined
      ? this.getAll<StoredSession>(SESSIONS_STORE)
      : this.getAll<StoredSession>(SESSIONS_STORE, SESSIONS_BY_QUAD_INDEX, quadId);
  }

  putSession(session: StoredSession): Promise<void> {
    return this.put(SESSIONS_STORE, session);
  }

  deleteSession(sessionId: string): Promise<void> {
    return this.deleteOne(SESSIONS_STORE, sessionId);
  }

  async clearAll(): Promise<void> {
    const transaction = this.db.transaction([QUADS_STORE, SESSIONS_STORE], 'readwrite');
    transaction.objectStore(QUADS_STORE).clear();
    transaction.objectStore(SESSIONS_STORE).clear();
    await transactionDone(transaction);
  }
}

/**
 * Open the garage. Returns null when IndexedDB is unavailable, blocked, or
 * denied so callers can fall back to the JSON path.
 */
export async function openFleetRepository(factory?: IDBFactory): Promise<FleetRepository | null> {
  const resolved =
    factory ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB);
  if (resolved === undefined) return null;
  try {
    return new IdbFleetRepository(await openDatabase(resolved));
  } catch {
    return null;
  }
}
