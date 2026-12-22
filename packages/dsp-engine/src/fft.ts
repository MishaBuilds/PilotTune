/**
 * Radix-2 iterative Cooley-Tukey complex FFT and inverse FFT.
 * Written from the standard public-domain mathematical description of the
 * algorithm (bit-reversal permutation followed by butterfly merges). All sizes
 * are powers of two.
 */

export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && (n & (n - 1)) === 0;
}

/** Smallest power of two >= n (n >= 1). */
export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place forward FFT. re/im must have equal power-of-two length. */
export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n < 2 || !isPowerOfTwo(n) || im.length !== n) {
    throw new Error('FFT size must be a power of two >= 2');
  }
  // Bit-reversal permutation.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
  // Butterfly merges, doubling sub-transform length each stage.
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = (-2 * Math.PI) / len;
    for (let base = 0; base < n; base += len) {
      for (let k = 0; k < half; k++) {
        const angle = step * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const i0 = base + k;
        const i1 = base + k + half;
        const xr = re[i1]!;
        const xi = im[i1]!;
        const tr = wr * xr - wi * xi;
        const ti = wr * xi + wi * xr;
        re[i1] = re[i0]! - tr;
        im[i1] = im[i0]! - ti;
        re[i0] = re[i0]! + tr;
        im[i0] = im[i0]! + ti;
      }
    }
  }
}

/** In-place inverse FFT (conjugate trick); normalizes by 1/N. */
export function ifftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 0; i < n; i++) im[i] = -im[i]!;
  fftInPlace(re, im);
  const inv = 1 / n;
  for (let i = 0; i < n; i++) {
    re[i] = re[i]! * inv;
    im[i] = -im[i]! * inv;
  }
}
