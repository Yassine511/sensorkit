/**
 * Turn ideal filter specs into real, buyable components (docs/DESIGN.md §5.2)
 * and report the response of the *snapped* parts, not the ideal one.
 *
 * Passive RC (1st order):           fc = 1 / (2π R C)
 *
 * Unity-gain Sallen–Key low-pass (R1, R2 in series path; C1 feedback to output, C2 to ground):
 *   H(s) = 1 / (s² R1R2C1C2 + s C2(R1+R2) + 1)
 *   ω0 = 1/√(R1R2C1C2),   Q = √(R1R2C1C2) / (C2 (R1+R2))
 *   with R1 = R2 = R:      Q = ½ √(C1/C2)  ⇒  C1/C2 = 4Q²
 *
 * Unity-gain Sallen–Key high-pass (C1, C2 in series path; R1 feedback to output, R2 to ground):
 *   H(s) = s² / (s² + s (C1+C2)/(C1C2R2) + 1/(R1R2C1C2))
 *   with C1 = C2 = C:      Q = ½ √(R2/R1)   ⇒  R2/R1 = 4Q²
 *
 * Passive twin-T notch (R, R, R/2 ; C, C, 2C):  f0 = 1/(2πRC),  Q = 1/4.
 */

import { nearest, seriesValues, SeriesName } from '../eseries';
import { highpass1, highpass2, lowpass1, lowpass2, notch2, butterworthQs, SSection } from './analog';

const TWO_PI = 2 * Math.PI;

export interface Component {
  ref: string;
  value: number;
  unit: 'Ω' | 'F';
}

export type Topology = 'rc-lowpass' | 'rc-highpass' | 'sk-lowpass' | 'sk-highpass' | 'twin-t-notch';

export interface Stage {
  id: string;
  label: string;
  topology: Topology;
  ideal: { f0: number; q?: number };
  actual: { f0: number; q?: number };
  components: Component[];
  /** s-domain model of the snapped components. */
  sections: SSection[];
  /** Needs an op-amp (active) or is passive. Passive stages need a buffer before the next stage. */
  active: boolean;
}

export interface RealizeOptions {
  rSeries?: SeriesName;
  cSeries?: SeriesName;
  /** Preferred resistor window (Ω). Default 1 kΩ … 1 MΩ, centred on ~33 kΩ. */
  rMin?: number;
  rMax?: number;
}

const defaults = (o: RealizeOptions = {}) => ({
  rSeries: o.rSeries ?? 'E96',
  cSeries: o.cSeries ?? 'E6',
  rMin: o.rMin ?? 1e3,
  rMax: o.rMax ?? 1e6,
});

/** Candidate capacitors: 100 pF … 10 µF (practical film/C0G/X7R range). */
const caps = (s: SeriesName) => seriesValues(s, 100e-12, 10e-6);

/** Score: stay near the geometric centre of the resistor window. */
const rScore = (r: number, lo: number, hi: number) => Math.abs(Math.log(r / Math.sqrt(lo * hi)));

export function rcStage(kind: 'lowpass' | 'highpass', fc: number, opts?: RealizeOptions, id: string = kind): Stage {
  const o = defaults(opts);
  let best: { r: number; c: number; err: number; score: number } | null = null;
  for (const c of caps(o.cSeries)) {
    const r = nearest(1 / (TWO_PI * fc * c), o.rSeries);
    if (r < o.rMin || r > o.rMax) continue;
    const f = 1 / (TWO_PI * r * c);
    const err = Math.abs(Math.log(f / fc));
    const score = err * 10 + rScore(r, o.rMin, o.rMax) * 0.01;
    if (!best || score < best.score) best = { r, c, err, score };
  }
  if (!best) throw new RangeError(`No RC realisation for fc = ${fc} Hz in the resistor window`);
  const f0 = 1 / (TWO_PI * best.r * best.c);
  return {
    id,
    label: `RC ${kind === 'lowpass' ? 'low' : 'high'}-pass, ${f0.toPrecision(3)} Hz`,
    topology: kind === 'lowpass' ? 'rc-lowpass' : 'rc-highpass',
    ideal: { f0: fc },
    actual: { f0 },
    components: [
      { ref: 'R', value: best.r, unit: 'Ω' },
      { ref: 'C', value: best.c, unit: 'F' },
    ],
    sections: [kind === 'lowpass' ? lowpass1(f0) : highpass1(f0)],
    active: false,
  };
}

export function sallenKeyLowpass(f0: number, q: number, opts?: RealizeOptions, id = 'sk-lp'): Stage {
  const o = defaults(opts);
  const cs = caps('E12');
  let best: { r: number; c1: number; c2: number; score: number } | null = null;
  for (const c2 of cs) {
    for (const c1 of cs) {
      if (c1 < c2) continue;
      const qa = 0.5 * Math.sqrt(c1 / c2);
      const r = nearest(1 / (TWO_PI * f0 * Math.sqrt(c1 * c2)), o.rSeries);
      if (r < o.rMin || r > o.rMax) continue;
      const fa = 1 / (TWO_PI * r * Math.sqrt(c1 * c2));
      const score = Math.abs(Math.log(qa / q)) * 5 + Math.abs(Math.log(fa / f0)) * 10 + rScore(r, o.rMin, o.rMax) * 0.01;
      if (!best || score < best.score) best = { r, c1, c2, score };
    }
  }
  if (!best) throw new RangeError(`No Sallen-Key LP realisation for f0 = ${f0} Hz`);
  const fa = 1 / (TWO_PI * best.r * Math.sqrt(best.c1 * best.c2));
  const qa = 0.5 * Math.sqrt(best.c1 / best.c2);
  return {
    id,
    label: `Sallen-Key low-pass, f0 ${fa.toPrecision(3)} Hz, Q ${qa.toFixed(3)}`,
    topology: 'sk-lowpass',
    ideal: { f0, q },
    actual: { f0: fa, q: qa },
    components: [
      { ref: 'R1', value: best.r, unit: 'Ω' },
      { ref: 'R2', value: best.r, unit: 'Ω' },
      { ref: 'C1 (feedback)', value: best.c1, unit: 'F' },
      { ref: 'C2 (to GND)', value: best.c2, unit: 'F' },
    ],
    sections: [lowpass2(fa, qa)],
    active: true,
  };
}

export function sallenKeyHighpass(f0: number, q: number, opts?: RealizeOptions, id = 'sk-hp'): Stage {
  const o = defaults(opts);
  let best: { c: number; r1: number; r2: number; score: number } | null = null;
  for (const c of caps(o.cSeries)) {
    // ω0 = 1/(C√(R1R2)), R2 = 4Q²R1  ⇒  R1 = 1/(2Q ω0 C)
    const r1 = nearest(1 / (2 * q * TWO_PI * f0 * c), o.rSeries);
    const r2 = nearest(4 * q * q * r1, o.rSeries);
    if (r1 < o.rMin || r2 > o.rMax * 4) continue;
    const fa = 1 / (TWO_PI * c * Math.sqrt(r1 * r2));
    const qa = 0.5 * Math.sqrt(r2 / r1);
    const score = Math.abs(Math.log(qa / q)) * 5 + Math.abs(Math.log(fa / f0)) * 10 + rScore(Math.sqrt(r1 * r2), o.rMin, o.rMax) * 0.01;
    if (!best || score < best.score) best = { c, r1, r2, score };
  }
  if (!best) throw new RangeError(`No Sallen-Key HP realisation for f0 = ${f0} Hz`);
  const fa = 1 / (TWO_PI * best.c * Math.sqrt(best.r1 * best.r2));
  const qa = 0.5 * Math.sqrt(best.r2 / best.r1);
  return {
    id,
    label: `Sallen-Key high-pass, f0 ${fa.toPrecision(3)} Hz, Q ${qa.toFixed(3)}`,
    topology: 'sk-highpass',
    ideal: { f0, q },
    actual: { f0: fa, q: qa },
    components: [
      { ref: 'C1', value: best.c, unit: 'F' },
      { ref: 'C2', value: best.c, unit: 'F' },
      { ref: 'R1 (feedback)', value: best.r1, unit: 'Ω' },
      { ref: 'R2 (to GND)', value: best.r2, unit: 'Ω' },
    ],
    sections: [highpass2(fa, qa)],
    active: true,
  };
}

export function twinTNotch(f0: number, opts?: RealizeOptions, id = 'notch'): Stage {
  const rc = rcStage('lowpass', f0, opts);
  const r = rc.components[0].value;
  const c = rc.components[1].value;
  const fa = 1 / (TWO_PI * r * c);
  return {
    id,
    label: `Passive twin-T notch, ${fa.toPrecision(3)} Hz (Q = 0.25)`,
    topology: 'twin-t-notch',
    ideal: { f0, q: 0.25 },
    actual: { f0: fa, q: 0.25 },
    components: [
      { ref: 'R (×2)', value: r, unit: 'Ω' },
      { ref: 'R/2', value: r / 2, unit: 'Ω' },
      { ref: 'C (×2)', value: c, unit: 'F' },
      { ref: '2C', value: 2 * c, unit: 'F' },
    ],
    sections: [notch2(fa, 0.25)],
    active: false,
  };
}

/**
 * Hardware realisation of an Nth-order Butterworth: one RC stage for the real
 * pole (odd N) followed by unity-gain Sallen–Key biquads, one per conjugate pair.
 */
export function butterworthChain(kind: 'lowpass' | 'highpass', order: number, fc: number, opts?: RealizeOptions): Stage[] {
  const { qs, hasRealPole } = butterworthQs(order);
  const stages: Stage[] = [];
  if (hasRealPole) stages.push(rcStage(kind, fc, opts, `${kind}-real-pole`));
  qs.forEach((q, i) =>
    stages.push(
      kind === 'lowpass' ? sallenKeyLowpass(fc, q, opts, `sk-lp-${i + 1}`) : sallenKeyHighpass(fc, q, opts, `sk-hp-${i + 1}`),
    ),
  );
  return stages;
}

export const sectionsOf = (stages: Stage[]): SSection[] => stages.flatMap((s) => s.sections);
