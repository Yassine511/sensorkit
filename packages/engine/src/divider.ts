/**
 * Resistive voltage dividers that bring a sensor output into an ADC range.
 *
 * Model (see docs/DESIGN.md §4.1):
 *
 *   Vin ──R1──┬── Vout ──► ADC (input resistance R_in, sample cap C_sh)
 *             R2
 *             ⏚
 *
 *   ideal ratio      k  = R2 / (R1 + R2)
 *   loaded ratio     k' = R2' / (R1 + R2'),   R2' = R2 ‖ R_in
 *   Thévenin source  R_th = R1 ‖ R2'          (what the ADC "sees")
 *   bias current     I  = Vin / (R1 + R2')
 *
 * Worst case with resistor tolerance t (R1 low, R2 high):
 *   k_max = R2(1+t) / (R2(1+t) + R1(1−t))
 */

import { SeriesName, seriesValues } from './eseries';

export const parallel = (a: number, b: number): number =>
  !Number.isFinite(a) ? b : !Number.isFinite(b) ? a : (a * b) / (a + b);

export interface DividerSpec {
  /** Largest voltage the sensor can present (V). */
  vInMax: number;
  /** ADC full-scale / reference voltage (V). */
  vAdcFullScale: number;
  /** Fraction of full scale kept free as margin, default 2 %. */
  headroom?: number;
  /** Max Thévenin resistance the ADC tolerates (Ω). Check your MCU datasheet. Default 10 kΩ. */
  maxSourceImpedance?: number;
  /** Max divider current at vInMax (A). Default 1 mA. */
  maxCurrent?: number;
  /** ADC input resistance (Ω). Default ∞. */
  adcInputResistance?: number;
  /** Resistor tolerance as a fraction, default 0.01 (1 %). */
  tolerance?: number;
  series?: SeriesName;
  /**
   * Worst-case voltage the source can present under a fault (e.g. the sensor's own
   * supply rail). If given, the divided fault voltage must stay ≤ vPinAbsMax.
   */
  vFault?: number;
  vPinAbsMax?: number;
  /** Minimum R1 + R2 (Ω), e.g. the load a sensor's output is specified into. */
  minTotalResistance?: number;
}

export interface DividerDesign {
  r1: number;
  r2: number;
  /** Ratio including ADC loading. */
  ratio: number;
  /** Worst-case ratio with tolerance (upper bound). */
  ratioMax: number;
  vOutMax: number;
  vOutMaxWorstCase: number;
  rThevenin: number;
  current: number;
  /** Fraction of the usable ADC range that is used, 0..1. */
  rangeUse: number;
}

export interface DividerResult {
  needed: boolean;
  target: number;
  best: DividerDesign | null;
  candidates: DividerDesign[];
}

export function evaluateDivider(
  r1: number,
  r2: number,
  vIn: number,
  opts: { adcInputResistance?: number; tolerance?: number } = {},
): Omit<DividerDesign, 'rangeUse'> {
  const rin = opts.adcInputResistance ?? Infinity;
  const t = opts.tolerance ?? 0.01;
  const r2eff = parallel(r2, rin);
  const ratio = r2eff / (r1 + r2eff);
  const r2hi = parallel(r2 * (1 + t), rin);
  const ratioMax = r2hi / (r2hi + r1 * (1 - t));
  return {
    r1,
    r2,
    ratio,
    ratioMax,
    vOutMax: vIn * ratio,
    vOutMaxWorstCase: vIn * ratioMax,
    rThevenin: parallel(r1, r2eff),
    current: vIn / (r1 + r2eff),
  };
}

export function designDivider(spec: DividerSpec): DividerResult {
  const headroom = spec.headroom ?? 0.02;
  const usable = spec.vAdcFullScale * (1 - headroom);
  let target = usable / spec.vInMax;
  const protect = spec.vFault !== undefined && spec.vPinAbsMax !== undefined;
  if (protect) target = Math.min(target, spec.vPinAbsMax! / spec.vFault!);
  if (target >= 1) return { needed: false, target, best: null, candidates: [] };

  const maxZ = spec.maxSourceImpedance ?? 10e3;
  const maxI = spec.maxCurrent ?? 1e-3;
  const values = seriesValues(spec.series ?? 'E24', 100, 1e6);
  const candidates: DividerDesign[] = [];

  for (const r1 of values) {
    for (const r2 of values) {
      const d = evaluateDivider(r1, r2, spec.vInMax, spec);
      // Hard constraints: never exceed full scale, even at worst-case tolerance.
      if (d.vOutMaxWorstCase > spec.vAdcFullScale) continue;
      if (d.ratio > target) continue;
      if (d.rThevenin > maxZ) continue;
      if (d.current > maxI) continue;
      if (spec.minTotalResistance && r1 + r2 < spec.minTotalResistance) continue;
      if (protect && spec.vFault! * d.ratioMax > spec.vPinAbsMax!) continue;
      candidates.push({ ...d, rangeUse: d.ratio / target });
    }
  }
  // Best = uses the most of the range; tie-break on lower current, then lower R_th.
  candidates.sort(
    (a, b) => b.rangeUse - a.rangeUse || a.current - b.current || a.rThevenin - b.rThevenin,
  );
  return { needed: true, target, best: candidates[0] ?? null, candidates: candidates.slice(0, 10) };
}

/**
 * Time for a SAR ADC sample capacitor to settle to within ½ LSB through a
 * source resistance:  V(t) = V(1 − e^{−t/τ}),  error < V/2^{N+1}
 *   ⇒ t ≥ τ · ln(2^{N+1}),  τ = (R_source + R_switch) · C_sh
 */
export function settlingTime(p: {
  rSource: number;
  rSwitch?: number;
  cSample: number;
  bits: number;
}): number {
  const tau = (p.rSource + (p.rSwitch ?? 0)) * p.cSample;
  return tau * (p.bits + 1) * Math.LN2;
}

/**
 * Minimum reservoir capacitor across R2 so charge sharing with the ADC's
 * sample cap moves the node by less than ½ LSB:
 *   ΔV/V = C_sh / (C_ext + C_sh) ≤ 2^{−(N+1)}  ⇒  C_ext ≥ C_sh (2^{N+1} − 1)
 * Note: C_ext also forms a low-pass with R_th: fc = 1 / (2π R_th C_ext).
 */
export function chargeReservoirCap(cSample: number, bits: number): number {
  return cSample * (2 ** (bits + 1) - 1);
}
