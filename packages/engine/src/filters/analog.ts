/**
 * Continuous-time (s-domain) filter models built as cascades of first- and
 * second-order sections:
 *
 *   H(s) = Π_k  (b0 + b1 s + b2 s²) / (a0 + a1 s + a2 s²)
 *
 * Coefficients are stored in *ascending* powers of s. A cascade is exactly
 * what an op-amp/RC hardware chain implements (buffered stages multiply), so
 * "each filter individually" and "combined" are both just section lists.
 */

export interface SSection {
  b: [number, number, number];
  a: [number, number, number];
}

export interface Complex {
  re: number;
  im: number;
}

const cmul = (x: Complex, y: Complex): Complex => ({ re: x.re * y.re - x.im * y.im, im: x.re * y.im + x.im * y.re });
const cdiv = (x: Complex, y: Complex): Complex => {
  const d = y.re * y.re + y.im * y.im;
  return { re: (x.re * y.re + x.im * y.im) / d, im: (x.im * y.re - x.re * y.im) / d };
};

const TWO_PI = 2 * Math.PI;

export const lowpass1 = (fc: number): SSection => {
  const w = TWO_PI * fc;
  return { b: [w, 0, 0], a: [w, 1, 0] };
};

export const highpass1 = (fc: number): SSection => {
  const w = TWO_PI * fc;
  return { b: [0, 1, 0], a: [w, 1, 0] };
};

/** H = w0² / (s² + (w0/Q) s + w0²) */
export const lowpass2 = (f0: number, q: number): SSection => {
  const w = TWO_PI * f0;
  return { b: [w * w, 0, 0], a: [w * w, w / q, 1] };
};

/** H = s² / (s² + (w0/Q) s + w0²) */
export const highpass2 = (f0: number, q: number): SSection => {
  const w = TWO_PI * f0;
  return { b: [0, 0, 1], a: [w * w, w / q, 1] };
};

/** H = (s² + w0²) / (s² + (w0/Q) s + w0²). Passive twin-T has Q = 1/4. */
export const notch2 = (f0: number, q: number): SSection => {
  const w = TWO_PI * f0;
  return { b: [w * w, 0, 1], a: [w * w, w / q, 1] };
};

/**
 * Butterworth poles lie on a circle of radius ωc at angles
 *   θ_k = π/2 + (2k − 1)π/(2N),  k = 1..N   (left half-plane)
 * A conjugate pair at angle φ from the negative real axis is a biquad with
 *   Q = 1 / (2 cos φ).
 * Returns the Q of each biquad (and whether a real first-order pole remains).
 */
export function butterworthQs(order: number): { qs: number[]; hasRealPole: boolean } {
  if (!Number.isInteger(order) || order < 1) throw new RangeError('order must be a positive integer');
  const qs: number[] = [];
  for (let k = 1; k <= Math.floor(order / 2); k++) {
    const phi = ((2 * k - 1) * Math.PI) / (2 * order);
    // φ measured from the jω axis → angle from the negative real axis is π/2 − φ
    qs.push(1 / (2 * Math.cos(Math.PI / 2 - phi)));
  }
  return { qs, hasRealPole: order % 2 === 1 };
}

export function butterworth(kind: 'lowpass' | 'highpass', order: number, fc: number): SSection[] {
  const { qs, hasRealPole } = butterworthQs(order);
  const out: SSection[] = [];
  if (hasRealPole) out.push(kind === 'lowpass' ? lowpass1(fc) : highpass1(fc));
  for (const q of qs) out.push(kind === 'lowpass' ? lowpass2(fc, q) : highpass2(fc, q));
  return out;
}

/** Complex response H(j2πf) of a cascade. */
export function responseAt(sections: SSection[], f: number): Complex {
  const s: Complex = { re: 0, im: TWO_PI * f };
  const s2 = cmul(s, s);
  let h: Complex = { re: 1, im: 0 };
  for (const { b, a } of sections) {
    const num: Complex = { re: b[0] + b[1] * s.re + b[2] * s2.re, im: b[1] * s.im + b[2] * s2.im };
    const den: Complex = { re: a[0] + a[1] * s.re + a[2] * s2.re, im: a[1] * s.im + a[2] * s2.im };
    h = cmul(h, cdiv(num, den));
  }
  return h;
}

export interface BodePoint {
  f: number;
  magDb: number;
  phaseDeg: number;
}

export function logspace(fMin: number, fMax: number, n: number): number[] {
  const l0 = Math.log10(fMin);
  const l1 = Math.log10(fMax);
  return Array.from({ length: n }, (_, i) => 10 ** (l0 + ((l1 - l0) * i) / (n - 1)));
}

export function bode(sections: SSection[], freqs: number[]): BodePoint[] {
  let prev = 0;
  let unwrap = 0;
  return freqs.map((f, i) => {
    const h = responseAt(sections, f);
    const ph = Math.atan2(h.im, h.re);
    if (i > 0) {
      const d = ph - prev;
      if (d > Math.PI) unwrap -= TWO_PI;
      else if (d < -Math.PI) unwrap += TWO_PI;
    }
    prev = ph;
    return { f, magDb: 20 * Math.log10(Math.hypot(h.re, h.im)), phaseDeg: ((ph + unwrap) * 180) / Math.PI };
  });
}

/** Frequency where |H| first drops through `levelDb` relative to `refF` (bisection on a log grid). */
export function magDb(sections: SSection[], f: number): number {
  const h = responseAt(sections, f);
  return 20 * Math.log10(Math.hypot(h.re, h.im));
}

export function findCrossing(sections: SSection[], levelDb: number, fLo: number, fHi: number, refF?: number): number | null {
  const ref = refF !== undefined ? magDb(sections, refF) : 0;
  const g = (f: number) => magDb(sections, f) - ref - levelDb;
  let lo = fLo;
  let hi = fHi;
  if (Math.sign(g(lo)) === Math.sign(g(hi))) return null;
  for (let i = 0; i < 100; i++) {
    const mid = Math.sqrt(lo * hi);
    if (Math.sign(g(mid)) === Math.sign(g(lo))) lo = mid;
    else hi = mid;
  }
  return Math.sqrt(lo * hi);
}
