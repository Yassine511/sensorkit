/**
 * SYNTHETIC test signals for the pre/post-filter plots.
 *
 * None of these are datasheet data or recordings. The UI must label them
 * "synthetic" (docs/DESIGN.md §6). Every generator is deterministic for a
 * given seed so plots and tests are reproducible.
 */

import { butterworth } from './filters/analog';
import { discretize, filterSignal } from './filters/discrete';

/** mulberry32 PRNG → uniform [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal via Box–Muller. */
export function gaussian(rand: () => number): () => number {
  return () => {
    let u = 0;
    while (u === 0) u = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
}

export const timeAxis = (fs: number, duration: number) =>
  Float64Array.from({ length: Math.round(fs * duration) }, (_, i) => i / fs);

/**
 * Illustrative ECG: each beat is a sum of Gaussian bumps (P, Q, R, S, T),
 * in the spirit of McSharry et al., IEEE TBME 50(3), 2003. Amplitudes in mV.
 * Morphology is illustrative only, not clinical.
 */
export function syntheticEcg(fs: number, duration: number, heartRateBpm = 72): Float64Array {
  const rr = 60 / heartRateBpm;
  const waves = [
    { t: -0.2, a: 0.15, w: 0.025 }, // P
    { t: -0.03, a: -0.15, w: 0.01 }, // Q
    { t: 0, a: 1.0, w: 0.012 }, // R
    { t: 0.03, a: -0.25, w: 0.01 }, // S
    { t: 0.3, a: 0.3, w: 0.05 }, // T
  ];
  const t = timeAxis(fs, duration);
  const y = new Float64Array(t.length);
  for (let beat = rr / 2; beat < duration + rr; beat += rr) {
    for (const wv of waves) {
      const c = beat + wv.t;
      const i0 = Math.max(0, Math.floor((c - 5 * wv.w) * fs));
      const i1 = Math.min(t.length - 1, Math.ceil((c + 5 * wv.w) * fs));
      for (let i = i0; i <= i1; i++) y[i] += wv.a * Math.exp(-((t[i] - c) ** 2) / (2 * wv.w * wv.w));
    }
  }
  return y;
}

/** Power-line interference at the user's mains frequency (50 or 60 Hz) plus odd harmonics. */
export function mainsHum(fs: number, duration: number, mainsHz: 50 | 60, amplitude: number, harmonics = [1, 0.3, 0.1]): Float64Array {
  const t = timeAxis(fs, duration);
  return t.map((ti) =>
    harmonics.reduce((acc, h, k) => acc + amplitude * h * Math.sin(2 * Math.PI * mainsHz * (2 * k + 1) * ti), 0),
  );
}

/** Respiration-like baseline wander. */
export function baselineWander(fs: number, duration: number, amplitude: number, freqs = [0.15, 0.3]): Float64Array {
  const t = timeAxis(fs, duration);
  return t.map((ti) => freqs.reduce((acc, f, k) => acc + (amplitude / (k + 1)) * Math.sin(2 * Math.PI * f * ti + k), 0));
}

export function whiteNoise(fs: number, duration: number, sigma: number, seed = 1): Float64Array {
  const g = gaussian(rng(seed));
  return Float64Array.from({ length: Math.round(fs * duration) }, () => sigma * g());
}

/**
 * Illustrative surface-EMG: Gaussian noise band-limited to [fLo, fHi] (2nd-order
 * Butterworth HP + LP) and amplitude-modulated by contraction bursts.
 */
export function syntheticEmg(fs: number, duration: number, opts: { amplitude: number; fLo?: number; fHi?: number; bursts?: [number, number][]; seed?: number }): Float64Array {
  const n = whiteNoise(fs, duration, 1, opts.seed ?? 7);
  const shaped = filterSignal(
    n,
    discretize([...butterworth('highpass', 2, opts.fLo ?? 20), ...butterworth('lowpass', 2, opts.fHi ?? 450)], fs),
  );
  let rms = 0;
  for (const v of shaped) rms += v * v;
  rms = Math.sqrt(rms / shaped.length) || 1;
  const bursts = opts.bursts ?? [[0.5, 1.5], [2.5, 3.2]];
  const t = timeAxis(fs, duration);
  return shaped.map((v, i) => {
    const on = bursts.some(([a, b]) => t[i] >= a && t[i] <= b);
    return on ? (opts.amplitude * v) / rms : (0.05 * opts.amplitude * v) / rms;
  });
}

export const add = (...xs: Float64Array[]): Float64Array => {
  const n = Math.min(...xs.map((x) => x.length));
  const out = new Float64Array(n);
  for (const x of xs) for (let i = 0; i < n; i++) out[i] += x[i];
  return out;
};

export interface Scenario {
  fs: number;
  clean: Float64Array;
  noisy: Float64Array;
  components: { name: string; data: Float64Array }[];
  synthetic: true;
  description: string;
}

/** ECG front-end scenario: clean ECG + wander + mains + broadband noise. */
export function ecgScenario(p: { fs?: number; duration?: number; mainsHz: 50 | 60; seed?: number }): Scenario {
  const fs = p.fs ?? 2000;
  const d = p.duration ?? 4;
  const clean = syntheticEcg(fs, d);
  const wander = baselineWander(fs, d, 0.4);
  const hum = mainsHum(fs, d, p.mainsHz, 0.2);
  const noise = whiteNoise(fs, d, 0.05, p.seed ?? 3);
  return {
    fs,
    clean,
    noisy: add(clean, wander, hum, noise),
    components: [
      { name: 'Baseline wander', data: wander },
      { name: `${p.mainsHz} Hz mains`, data: hum },
      { name: 'Broadband noise', data: noise },
    ],
    synthetic: true,
    description: 'Synthetic ECG (Gaussian-bump model) with respiration wander, mains interference and white noise.',
  };
}
