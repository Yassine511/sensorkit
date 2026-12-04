/**
 * IEC 60063 preferred-number series (E6, E12, E24, E96).
 *
 * The engine always proposes buyable parts: every computed R or C is snapped
 * to one of these series and the *actual* resulting quantity (fc, ratio, ...)
 * is reported next to the ideal one.
 */

export const E6 = [1.0, 1.5, 2.2, 3.3, 4.7, 6.8] as const;

export const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2] as const;

export const E24 = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6,
  6.2, 6.8, 7.5, 8.2, 9.1,
] as const;

export const E96 = [
  1.0, 1.02, 1.05, 1.07, 1.1, 1.13, 1.15, 1.18, 1.21, 1.24, 1.27, 1.3, 1.33, 1.37, 1.4, 1.43, 1.47,
  1.5, 1.54, 1.58, 1.62, 1.65, 1.69, 1.74, 1.78, 1.82, 1.87, 1.91, 1.96, 2.0, 2.05, 2.1, 2.15, 2.21,
  2.26, 2.32, 2.37, 2.43, 2.49, 2.55, 2.61, 2.67, 2.74, 2.8, 2.87, 2.94, 3.01, 3.09, 3.16, 3.24,
  3.32, 3.4, 3.48, 3.57, 3.65, 3.74, 3.83, 3.92, 4.02, 4.12, 4.22, 4.32, 4.42, 4.53, 4.64, 4.75,
  4.87, 4.99, 5.11, 5.23, 5.36, 5.49, 5.62, 5.76, 5.9, 6.04, 6.19, 6.34, 6.49, 6.65, 6.81, 6.98,
  7.15, 7.32, 7.5, 7.68, 7.87, 8.06, 8.25, 8.45, 8.66, 8.87, 9.09, 9.31, 9.53, 9.76,
] as const;

export type SeriesName = 'E6' | 'E12' | 'E24' | 'E96';

export const SERIES: Record<SeriesName, readonly number[]> = { E6, E12, E24, E96 };

/** Round to 3 significant digits to kill floating-point fuzz (e.g. 4.7e3 -> 4700). */
function clean(x: number): number {
  return Number(x.toPrecision(3));
}

/** All series values between lo and hi (inclusive), ascending. */
export function seriesValues(series: SeriesName, lo: number, hi: number): number[] {
  const out: number[] = [];
  const base = SERIES[series];
  const dLo = Math.floor(Math.log10(lo)) - 1;
  const dHi = Math.ceil(Math.log10(hi)) + 1;
  for (let d = dLo; d <= dHi; d++) {
    for (const m of base) {
      const v = clean(m * 10 ** d);
      if (v >= lo * (1 - 1e-12) && v <= hi * (1 + 1e-12)) out.push(v);
    }
  }
  return out;
}

/**
 * Nearest preferred value in log distance (relative error), which is the
 * metric the series were designed around (constant ratio between steps).
 */
export function nearest(value: number, series: SeriesName = 'E24'): number {
  if (!(value > 0) || !Number.isFinite(value)) throw new RangeError(`value must be > 0, got ${value}`);
  const d = Math.floor(Math.log10(value));
  let best = NaN;
  let bestErr = Infinity;
  for (const dd of [d - 1, d, d + 1]) {
    for (const m of SERIES[series]) {
      const v = clean(m * 10 ** dd);
      const err = Math.abs(Math.log(v / value));
      if (err < bestErr) {
        bestErr = err;
        best = v;
      }
    }
  }
  return best;
}

/** Engineering-notation formatter: 4700 -> "4.7 k", 1e-7 -> "100 n". */
export function formatEng(x: number, unit = '', digits = 3): string {
  if (x === 0) return `0 ${unit}`.trim();
  const prefixes: [number, string][] = [
    [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'],
  ];
  const ax = Math.abs(x);
  for (const [scale, p] of prefixes) {
    if (ax >= scale * 0.9995) return `${Number((x / scale).toPrecision(digits))} ${p}${unit}`.trim();
  }
  return `${Number((x / 1e-12).toPrecision(digits))} p${unit}`.trim();
}
