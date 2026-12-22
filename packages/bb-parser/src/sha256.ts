/**
 * SHA-256 helper over the Web Crypto API (`crypto.subtle.digest`).
 * Browser-only rule for runtime code: no Node-only crypto API here.
 * Node >= 22 and all browsers expose `globalThis.crypto.subtle`.
 */
import type { Sha256Hex } from './types.js';

const HEX = '0123456789abcdef';

export async function digestSha256Hex(text: string): Promise<Sha256Hex> {
  const subtle = globalThis.crypto.subtle;
  if (subtle === undefined) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment');
  }
  const bytes = new TextEncoder().encode(text);
  const digest = await subtle.digest('SHA-256', bytes);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    const byte = view[i] ?? 0;
    hex += HEX[(byte >> 4) & 0xf] ?? '';
    hex += HEX[byte & 0xf] ?? '';
  }
  return hex;
}
