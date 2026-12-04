/**
 * Simulating analog hardware on a phone: bilinear transform with prewarping.
 *
 *   s = K (1 − z⁻¹)/(1 + z⁻¹),   K = ω_p / tan(ω_p T / 2)
 *
 * Prewarping at each section's own natural frequency ω_p makes the digital
 * response match the analog one exactly at ω_p. Away from ω_p the frequency
 * axis is compressed (ω_d = (2/T)·atan(ω_a T/2)), so the simulation runs at
 * an oversampled rate (default ≥ 20× the highest corner) to keep the warping
 * negligible over the band shown in the plots.
 *
 * Second order, b(s) = b0 + b1 s + b2 s²  ⇒  multiplying through by (1+z⁻¹)²:
 *   β0 = b0 + b1K + b2K²,  β1 = 2b0 − 2b2K²,  β2 = b0 − b1K + b2K²
 * First order, b(s) = b0 + b1 s  ⇒  multiplying by (1+z⁻¹):
 *   β0 = b0 + b1K,  β1 = b0 − b1K
 */

import { Complex, SSection } from './analog';

export interface ZSection {
  /** numerator β0..β2 (normalised so α0 = 1) */
  b: [number, number, number];
  /** denominator 1, α1, α2 */
  a: [number, number, number];
}

function naturalFrequency(s: SSection): number {
  const [a0, a1, a2] = s.a;
  if (a2 !== 0) return Math.sqrt(a0 / a2);
  if (a1 !== 0) return a0 / a1;
  return 0;
}

export function bilinear(sec: SSection, fs: number, prewarpRad?: number): ZSection {
  const T = 1 / fs;
  const wp = prewarpRad ?? naturalFrequency(sec);
  const K = wp > 0 && wp * T < Math.PI ? wp / Math.tan((wp * T) / 2) : 2 * fs;
  const [b0, b1, b2] = sec.b;
  const [a0, a1, a2] = sec.a;
  let num: [number, number, number];
  let den: [number, number, number];
  if (a2 === 0 && b2 === 0) {
    num = [b0 + b1 * K, b0 - b1 * K, 0];
    den = [a0 + a1 * K, a0 - a1 * K, 0];
  } else {
    const K2 = K * K;
    num = [b0 + b1 * K + b2 * K2, 2 * b0 - 2 * b2 * K2, b0 - b1 * K + b2 * K2];
    den = [a0 + a1 * K + a2 * K2, 2 * a0 - 2 * a2 * K2, a0 - a1 * K + a2 * K2];
  }
  const n = den[0];
  return { b: [num[0] / n, num[1] / n, num[2] / n], a: [1, den[1] / n, den[2] / n] };
}

export const discretize = (sections: SSection[], fs: number): ZSection[] => sections.map((s) => bilinear(s, fs));

/** Transposed direct-form II, cascaded. Returns a new array. */
export function filterSignal(x: ArrayLike<number>, sections: ZSection[], initialToFirstSample = false): Float64Array {
  let y = Float64Array.from(x);
  for (const { b, a } of sections) {
    const out = new Float64Array(y.length);
    let s1 = 0;
    let s2 = 0;
    if (initialToFirstSample && y.length) {
      // Start in steady state for a constant input equal to y[0] (avoids a start-up step).
      const dcGain = (b[0] + b[1] + b[2]) / (1 + a[1] + a[2]);
      const u = y[0];
      const yy = dcGain * u;
      s2 = b[2] * u - a[2] * yy;
      s1 = b[1] * u - a[1] * yy + s2;
    }
    for (let n = 0; n < y.length; n++) {
      const xn = y[n];
      const yn = b[0] * xn + s1;
      s1 = b[1] * xn - a[1] * yn + s2;
      s2 = b[2] * xn - a[2] * yn;
      out[n] = yn;
    }
    y = out;
  }
  return y;
}

/** H(e^{jωT}) of a digital cascade. */
export function digitalResponseAt(sections: ZSection[], f: number, fs: number): Complex {
  const w = (2 * Math.PI * f) / fs;
  let re = 1;
  let im = 0;
  for (const { b, a } of sections) {
    const nr = b[0] + b[1] * Math.cos(w) + b[2] * Math.cos(2 * w);
    const ni = -(b[1] * Math.sin(w) + b[2] * Math.sin(2 * w));
    const dr = a[0] + a[1] * Math.cos(w) + a[2] * Math.cos(2 * w);
    const di = -(a[1] * Math.sin(w) + a[2] * Math.sin(2 * w));
    const d = dr * dr + di * di;
    const hr = (nr * dr + ni * di) / d;
    const hi = (ni * dr - nr * di) / d;
    const r2 = re * hr - im * hi;
    im = re * hi + im * hr;
    re = r2;
  }
  return { re, im };
}

/** Simulation rate rule: max(minRate, factor × highest critical frequency). */
export function simulationRate(sections: SSection[], signalMaxHz: number, factor = 20, minRate = 1000): number {
  const wMax = Math.max(0, ...sections.map(naturalFrequency));
  return Math.max(minRate, factor * Math.max(signalMaxHz, wMax / (2 * Math.PI)));
}
