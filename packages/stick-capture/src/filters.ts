/**
 * Zero-phase Butterworth filtering for tremor analysis (docs/04 §4.5).
 *
 * Design is derived from first principles; no coefficient tables are copied
 * from any source:
 *
 * 1. Analog Butterworth prototype poles lie on the unit circle at angles
 *    pi*(2k+n-1)/(2n), k = 1..n (left half-plane, negative real part).
 * 2. Frequencies are pre-warped for the bilinear transform:
 *    Omega = 2*fs*tan(pi*f/fs), so digital edges land exactly at f.
 * 3. The bilinear substitute s = 2*fs*(z-1)/(z+1) maps each conjugate pole
 *    pair to one stable biquad section (direct form I coefficients).
 * 4. The 4th-order band-pass at [fLow, fHi] is the 2nd-order low-pass
 *    prototype under the analog low-pass-to-band-pass transformation
 *    p = (s^2 + w0^2) / (s * BW), w0 = sqrt(wLow*wHi), BW = wHi - wLow
 *    (geometric-mean center), giving 4 poles total.
 * 5. Zero phase is achieved by forward-backward (filtfilt-style) filtering;
 *    tremor analysis trims 0.5 s from each filtered edge to remove the
 *    transients this boundary treatment introduces.
 */

export interface Biquad {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/**
 * 4th-order (default) Butterworth low-pass at `fc` Hz for sample rate `fs`.
 * DC gain is exactly 1.
 */
export function designButterworthLowpass(fs: number, fc: number, order = 4): Biquad[] {
  if (!(fs > 0) || !(fc > 0) || fc >= fs / 2) {
    throw new Error(`invalid low-pass design: fs=${fs}, fc=${fc}`);
  }
  if (order % 2 !== 0 || order < 2) {
    throw new Error(`low-pass order must be even and >= 2, got ${order}`);
  }
  const g = 2 * fs; // bilinear constant 2/T
  const wc = g * Math.tan((Math.PI * fc) / fs); // pre-warped analog cutoff
  const sos: Biquad[] = [];
  for (let k = 1; k <= order / 2; k++) {
    const angle = (Math.PI * (2 * k + order - 1)) / (2 * order);
    const c = Math.cos(angle); // real part of the prototype pole (negative)
    // Analog section: wc^2 / (s^2 - 2*c*wc*s + wc^2), bilinear s = g*(z-1)/(z+1).
    const a0 = g * g - 2 * c * wc * g + wc * wc;
    sos.push({
      b0: (wc * wc) / a0,
      b1: (2 * wc * wc) / a0,
      b2: (wc * wc) / a0,
      a1: (-2 * g * g + 2 * wc * wc) / a0,
      a2: (g * g + 2 * c * wc * g + wc * wc) / a0,
    });
  }
  return sos;
}

interface Complex {
  readonly re: number;
  readonly im: number;
}

function complexSqrt(value: Complex): Complex {
  const r = Math.hypot(value.re, value.im);
  const re = Math.sqrt(Math.max(0, (r + value.re) / 2));
  const im =
    value.im >= 0 ? Math.sqrt(Math.max(0, (r - value.re) / 2)) : -Math.sqrt(Math.max(0, (r - value.re) / 2));
  return { re, im };
}

/**
 * Band-pass Butterworth of total order 4 (default) over [fLow, fHi] Hz for
 * sample rate `fs`: the 2nd-order prototype under the p = (s^2 + w0^2)/(s*BW)
 * transformation. Center-frequency gain is 1 (geometric-mean center w0).
 */
export function designButterworthBandpass(fs: number, fLow: number, fHigh: number, totalOrder = 4): Biquad[] {
  if (!(fs > 0) || !(fLow > 0) || !(fHigh > fLow) || fHigh >= fs / 2) {
    throw new Error(`invalid band-pass design: fs=${fs}, fLow=${fLow}, fHigh=${fHigh}`);
  }
  if (totalOrder % 2 !== 0 || totalOrder < 2) {
    throw new Error(`band-pass total order must be even and >= 2, got ${totalOrder}`);
  }
  const protoOrder = totalOrder / 2;
  if (protoOrder % 2 !== 0) {
    // An odd prototype has a real pole; not needed for tremor (total order 4).
    throw new Error(`band-pass prototype order must be even, got ${protoOrder}`);
  }
  const g = 2 * fs;
  const wl = g * Math.tan((Math.PI * fLow) / fs);
  const wh = g * Math.tan((Math.PI * fHigh) / fs);
  const w0 = Math.sqrt(wl * wh);
  const bw = wh - wl;
  const sos: Biquad[] = [];
  let first = true;
  // Only prototype poles with positive imaginary part: each conjugate pair of
  // band-pass roots becomes one real biquad, giving totalOrder poles overall.
  for (let k = 1; k <= protoOrder / 2; k++) {
    const angle = (Math.PI * (2 * k + protoOrder - 1)) / (2 * protoOrder);
    const pc = Math.cos(angle);
    const ps = Math.sin(angle);    // Prototype pole p = pc + i*ps; band-pass poles solve
    // s^2 - p*bw*s + w0^2 = 0 (two roots per prototype pole).
    const pbRe = pc * bw;
    const pbIm = ps * bw;
    // (p*bw)^2
    const pb2Re = pbRe * pbRe - pbIm * pbIm;
    const pb2Im = 2 * pbRe * pbIm;
    const radicand = { re: pb2Re - 4 * w0 * w0, im: pb2Im };
    const root = complexSqrt(radicand);
    for (const sign of [1, -1]) {
      const re = (pbRe + sign * root.re) / 2;
      const im = (pbIm + sign * root.im) / 2;
      const mag2 = re * re + im * im;
      // Analog section: (gain)*s / (s^2 - 2*re*s + mag2). The overall numerator
      // (s*bw)^2 folds bw^2 into the first section; the rest carry gain 1.
      const gain = first ? bw * bw : 1;
      first = false;
      const a0 = g * g - 2 * re * g + mag2;
      sos.push({
        b0: (g * gain) / a0,
        b1: 0,
        b2: (-g * gain) / a0,
        a1: (-2 * g * g + 2 * mag2) / a0,
        a2: (g * g + 2 * re * g + mag2) / a0,
      });
    }
  }
  return sos;
}

function applyCascade(x: ArrayLike<number>, sos: readonly Biquad[]): Float64Array {
  let current = Float64Array.from(x as ArrayLike<number>);
  for (const f of sos) {
    const out = new Float64Array(current.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < current.length; i++) {
      const xi = current[i] ?? Number.NaN;
      const yi = f.b0 * xi + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
      out[i] = yi;
      x2 = x1;
      x1 = xi;
      y2 = y1;
      y1 = yi;
    }
    current = out;
  }
  return current;
}

/**
 * Zero-phase filtering: apply the cascade forward, reverse, apply again,
 * reverse. Doubles the effective magnitude-response order; edge transients
 * are the caller's problem (tremor trims 0.5 s from each edge).
 */
export function filtfilt(x: ArrayLike<number>, sos: readonly Biquad[]): Float64Array {
  const forward = applyCascade(x, sos);
  const reversed = forward.slice().reverse();
  const twice = applyCascade(reversed, sos);
  return twice.reverse();
}
