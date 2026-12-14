/**
 * Sample-domain processing steps that are not analog filters, so they cannot be
 * written as bilinear-transformed s-domain sections:
 *
 * - `hold`: a sensor that only updates at its own output data rate (ODR); the
 *   host sees each reading held until the next one (zero-order hold).
 * - `bosch-iir`: the first-order IIR inside Bosch sensors (BME280 datasheet §3.4.4):
 *     y[k] = ( y[k−1]·(c − 1) + x[k] ) / c, run once per sensor sample.
 * - `median`: running median over the last N host samples (a firmware filter).
 * - `trimmed-mean`: sort the last N samples, drop `drop` at each end, average the rest.
 * - `quantize`: rounding to a fixed step (an ADC or a digital sensor's LSB).
 *
 * A pipeline mixes these with analog sections; `evaluateSteps` scores it the
 * same way `evaluate` scores pure analog chains.
 */
import { SSection, responseAt } from './filters/analog';
import { discretize, filterSignal } from './filters/discrete';
import { alignedMse, type Evaluation } from './optimize';
import type { Scenario } from './signals';

export type Processor =
  | { kind: 'hold'; rateHz: number }
  | { kind: 'bosch-iir'; coefficient: number; rateHz: number }
  | { kind: 'median'; window: number }
  | { kind: 'trimmed-mean'; window: number; drop: number }
  | { kind: 'quantize'; step: number };

/** One step of a signal chain: an analog filter (one or more sections) or a sample-domain processor. */
export type Step = { kind: 'analog'; sections: SSection[] } | Processor;

export const analog = (sections: SSection[]): Step => ({ kind: 'analog', sections });

/** Indices at which a sensor running at `rateHz` produces a new sample, for a host sampling at `fs`. */
function updateMask(n: number, fs: number, rateHz: number): Uint8Array {
  const m = new Uint8Array(n);
  const period = fs / rateHz;
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (i >= next) {
      m[i] = 1;
      next += period;
    }
  }
  return m;
}

export function applyProcessor(p: Processor, x: Float64Array, fs: number): Float64Array {
  const n = x.length;
  const y = new Float64Array(n);
  switch (p.kind) {
    case 'hold': {
      const m = updateMask(n, fs, p.rateHz);
      let v = x[0] ?? 0;
      for (let i = 0; i < n; i++) {
        if (m[i]) v = x[i];
        y[i] = v;
      }
      return y;
    }
    case 'bosch-iir': {
      const c = Math.max(1, p.coefficient);
      const m = updateMask(n, fs, p.rateHz);
      // The datasheet: the first value after a reset passes unchanged and initialises the memory.
      let v = x[0] ?? 0;
      for (let i = 0; i < n; i++) {
        if (m[i]) v = (v * (c - 1) + x[i]) / c;
        y[i] = v;
      }
      return y;
    }
    case 'median': {
      const w = Math.max(1, Math.round(p.window));
      const buf: number[] = [];
      for (let i = 0; i < n; i++) {
        buf.push(x[i]);
        if (buf.length > w) buf.shift();
        const s = [...buf].sort((a, b) => a - b);
        const k = s.length;
        y[i] = k % 2 ? s[(k - 1) >> 1] : (s[k / 2] + s[k / 2 - 1]) / 2;
      }
      return y;
    }
    case 'trimmed-mean': {
      const w = Math.max(1, Math.round(p.window));
      const buf: number[] = [];
      for (let i = 0; i < n; i++) {
        buf.push(x[i]);
        if (buf.length > w) buf.shift();
        const s = [...buf].sort((a, b) => a - b);
        const d = Math.min(p.drop, Math.floor((s.length - 1) / 2));
        let acc = 0;
        for (let j = d; j < s.length - d; j++) acc += s[j];
        y[i] = acc / (s.length - 2 * d);
      }
      return y;
    }
    case 'quantize': {
      const q = p.step;
      for (let i = 0; i < n; i++) y[i] = q > 0 ? Math.round(x[i] / q) * q : x[i];
      return y;
    }
  }
}

export function runSteps(steps: Step[], x: Float64Array, fs: number): Float64Array {
  let y = x;
  for (const s of steps) {
    if (s.kind === 'analog') {
      if (s.sections.length) y = filterSignal(y, discretize(s.sections, fs), true);
    } else y = applyProcessor(s, y, fs);
  }
  return y === x ? Float64Array.from(x) : y;
}

function power(x: Float64Array, skip: number): number {
  let p = 0;
  for (let i = skip; i < x.length; i++) p += x[i] * x[i];
  return p / Math.max(1, x.length - skip);
}

/** Scores a mixed pipeline exactly like `evaluate` scores analog sections (best pure delay, start-up skipped). */
export function evaluateSteps(steps: Step[], sc: Scenario, opts: { maxLagSec?: number; skipSec?: number } = {}): Evaluation {
  const output = runSteps(steps, sc.noisy, sc.fs);
  const maxLag = Math.round((opts.maxLagSec ?? 0.1) * sc.fs);
  const skip = Math.round((opts.skipSec ?? 1) * sc.fs);
  const { mse, lag } = alignedMse(sc.clean, output, maxLag, skip);
  return { output, mse, snrDb: 10 * Math.log10(power(sc.clean, skip) / mse), lagSamples: lag };
}

/**
 * Magnitude in dB of a linear pipeline at f, or null if a step is nonlinear
 * (median, trimmed mean, quantiser) and so has no frequency response.
 * The Bosch IIR is H(z) = (1/c) / (1 − ((c−1)/c)·z⁻¹) at its own rate.
 */
export function stepsMagDb(steps: Step[], f: number): number | null {
  let db = 0;
  for (const s of steps) {
    if (s.kind === 'analog') {
      const r = responseAt(s.sections, f);
      db += 20 * Math.log10(Math.hypot(r.re, r.im) || 1e-12);
    } else if (s.kind === 'bosch-iir') {
      const c = Math.max(1, s.coefficient);
      const a = (c - 1) / c;
      const w = (2 * Math.PI * f) / s.rateHz;
      const den = Math.hypot(1 - a * Math.cos(w), a * Math.sin(w));
      db += 20 * Math.log10(1 / c / den);
    } else if (s.kind === 'hold') {
      continue;
    } else return null;
  }
  return db;
}

/** True when every step has a frequency response (no median, trimmed mean or quantiser). */
export const isLinear = (steps: Step[]) => steps.every((s) => s.kind === 'analog' || s.kind === 'bosch-iir' || s.kind === 'hold');

/**
 * Samples a Bosch IIR needs to reach a fraction of a step, from the recursion itself:
 * after k samples the output is 1 − ((c−1)/c)^k. The BME280 Table 6 lists 75 %.
 */
export function boschSamplesTo(fraction: number, c: number): number {
  if (c <= 1) return 1;
  return Math.ceil(Math.log(1 - fraction) / Math.log((c - 1) / c));
}
