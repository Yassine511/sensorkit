/**
 * "Optimal" filtering, defined precisely (docs/DESIGN.md §6.2):
 *
 *   Given a synthetic scenario with known clean signal s[n] and noisy input
 *   x[n] = s[n] + v[n], the optimal hardware filter from a family F (e.g.
 *   Butterworth band-pass of order (m, n) with corners (f_hp, f_lp)) is
 *
 *     h* = argmin_{h ∈ F}  min_{0 ≤ ℓ ≤ L}  (1/M) Σ_n ( y_h[n + ℓ] − s[n] )²
 *
 *   i.e. lowest mean-squared error after the best pure delay ℓ (a causal
 *   analog filter always delays; we do not penalise pure latency), measured
 *   after the start-up transient is discarded.
 *
 *   As a reference we also compute a non-causal Wiener filter
 *     H_W(f) = S_ss(f) / (S_ss(f) + S_vv(f))
 *   with smoothed periodogram PSD estimates. It is NOT realisable with RC
 *   hardware; it shows how much room is left for any linear filter.
 */

import { SSection } from './filters/analog';
import { discretize, filterSignal } from './filters/discrete';
import { fft, nextPow2 } from './fft';
import { Scenario } from './signals';

export interface Evaluation {
  output: Float64Array;
  mse: number;
  snrDb: number;
  lagSamples: number;
}

export function alignedMse(ref: Float64Array, est: Float64Array, maxLag: number, skip: number) {
  let best = { mse: Infinity, lag: 0 };
  for (let lag = 0; lag <= maxLag; lag++) {
    let acc = 0;
    let m = 0;
    for (let n = skip; n + lag < est.length && n < ref.length; n++) {
      const e = est[n + lag] - ref[n];
      acc += e * e;
      m++;
    }
    const mse = acc / Math.max(1, m);
    if (mse < best.mse) best = { mse, lag };
  }
  return best;
}

function power(x: Float64Array, skip: number): number {
  let p = 0;
  for (let i = skip; i < x.length; i++) p += x[i] * x[i];
  return p / Math.max(1, x.length - skip);
}

export function evaluate(sections: SSection[], sc: Scenario, opts: { maxLagSec?: number; skipSec?: number } = {}): Evaluation {
  const z = discretize(sections, sc.fs);
  const output = filterSignal(sc.noisy, z, true);
  const maxLag = Math.round((opts.maxLagSec ?? 0.1) * sc.fs);
  const skip = Math.round((opts.skipSec ?? 1) * sc.fs);
  const { mse, lag } = alignedMse(sc.clean, output, maxLag, skip);
  return { output, mse, snrDb: 10 * Math.log10(power(sc.clean, skip) / mse), lagSamples: lag };
}

export function inputSnrDb(sc: Scenario, skipSec = 1): number {
  const skip = Math.round(skipSec * sc.fs);
  const noise = sc.noisy.map((v, i) => v - sc.clean[i]);
  return 10 * Math.log10(power(sc.clean, skip) / power(noise, skip));
}

export interface SweepCandidate<P> {
  params: P;
  sections: SSection[];
}

export function sweep<P>(candidates: SweepCandidate<P>[], sc: Scenario, opts?: { maxLagSec?: number; skipSec?: number }) {
  const results = candidates.map((c) => ({ params: c.params, ...evaluate(c.sections, sc, opts) }));
  results.sort((a, b) => a.mse - b.mse);
  return { best: results[0], ranked: results.map(({ output: _o, ...r }) => r) };
}

/** Non-causal Wiener reference with PSDs smoothed over ±`smoothBins` bins. */
export function wienerReference(sc: Scenario, smoothBins = 4, skipSec = 1): Evaluation {
  const n = nextPow2(sc.noisy.length);
  const sRe = new Float64Array(n);
  const sIm = new Float64Array(n);
  const vRe = new Float64Array(n);
  const vIm = new Float64Array(n);
  const xRe = new Float64Array(n);
  const xIm = new Float64Array(n);
  for (let i = 0; i < sc.noisy.length; i++) {
    sRe[i] = sc.clean[i];
    vRe[i] = sc.noisy[i] - sc.clean[i];
    xRe[i] = sc.noisy[i];
  }
  fft(sRe, sIm);
  fft(vRe, vIm);
  fft(xRe, xIm);
  const ps = Float64Array.from({ length: n }, (_, k) => sRe[k] ** 2 + sIm[k] ** 2);
  const pv = Float64Array.from({ length: n }, (_, k) => vRe[k] ** 2 + vIm[k] ** 2);
  const smooth = (p: Float64Array) =>
    Float64Array.from({ length: n }, (_, k) => {
      let a = 0;
      for (let j = -smoothBins; j <= smoothBins; j++) a += p[(k + j + n) % n];
      return a / (2 * smoothBins + 1);
    });
  const Ss = smooth(ps);
  const Sv = smooth(pv);
  for (let k = 0; k < n; k++) {
    const h = Ss[k] / (Ss[k] + Sv[k] || 1);
    xRe[k] *= h;
    xIm[k] *= h;
  }
  fft(xRe, xIm, true);
  const output = xRe.slice(0, sc.noisy.length);
  const skip = Math.round(skipSec * sc.fs);
  const { mse } = alignedMse(sc.clean, output, 0, skip);
  return { output, mse, snrDb: 10 * Math.log10(power(sc.clean, skip) / mse), lagSamples: 0 };
}
