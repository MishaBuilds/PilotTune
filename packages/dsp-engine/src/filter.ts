/**
 * Deterministic Butterworth low-pass design and zero-phase (forward-backward)
 * filtering. Designed from first principles; no coefficients copied from any
 * source.
 *
 * Design: an n-th order Butterworth has analog poles on the unit circle at
 * angles theta_m = pi * (n + 1 + 2m) / (2n), m = 0..n/2-1, each conjugate pair
 * summing to 2*cos(theta_m). With the prewarped normalized cutoff
 * K = tan(pi * cutoffHz / sampleRateHz) and the bilinear substitute
 * s' = (1 - z^-1) / (1 + z^-1), each pair becomes the biquad
 *
 *   H(z) = K^2 (1 + z^-1)^2 /
 *          ( (1 - K*poleSum + K^2) + (-2 + 2K^2) z^-1 + (1 + K*poleSum + K^2) z^-2 )
 *
 * with DC gain exactly 1 and a zero at Nyquist. Zero-phase filtering applies
 * every section forward, then the same cascade backward over the whole run
 * (filtfilt-style, no edge padding). The forward/backward start-up transients
 * land in the first/last analysis window; they are mean-removed with the
 * window and average out over the required minimum of 4 windows.
 */

export interface BiquadSection {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/** Design an even-order Butterworth low-pass (order must be 2 or 4 here). */
export function designButterworthLowpass(
  cutoffHz: number,
  sampleRateHz: number,
  order: 2 | 4 = 4,
): BiquadSection[] {
  if (!(cutoffHz > 0) || !(sampleRateHz > 0) || cutoffHz >= sampleRateHz / 2) {
    throw new Error('cutoff must be in (0, sampleRate/2)');
  }
  const k = Math.tan((Math.PI * cutoffHz) / sampleRateHz);
  const sections: BiquadSection[] = [];
  for (let m = 0; m < order / 2; m++) {
    const theta = (Math.PI * (order + 1 + 2 * m)) / (2 * order);
    const poleSum = 2 * Math.cos(theta); // q + q* for this conjugate pair
    const a0 = 1 - k * poleSum + k * k;
    sections.push({
      b0: (k * k) / a0,
      b1: (2 * k * k) / a0,
      b2: (k * k) / a0,
      a1: (2 * k * k - 2) / a0,
      a2: (1 + k * poleSum + k * k) / a0,
    });
  }
  return sections;
}

/** Apply one biquad section in place (direct form II transposed). */
export function applyBiquad(values: Float64Array, s: BiquadSection): void {
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < values.length; i++) {
    const x = values[i]!;
    const y = s.b0 * x + z1;
    z1 = s.b1 * x - s.a1 * y + z2;
    z2 = s.b2 * x - s.a2 * y;
    values[i] = y;
  }
}

/** Zero-phase low-pass in place: forward cascade, then backward cascade. */
export function zeroPhaseLowpass(
  values: Float64Array,
  cutoffHz: number,
  sampleRateHz: number,
  order: 2 | 4 = 4,
): void {
  const sections = designButterworthLowpass(cutoffHz, sampleRateHz, order);
  for (const s of sections) applyBiquad(values, s);
  values.reverse();
  for (const s of sections) applyBiquad(values, s);
  values.reverse();
}
