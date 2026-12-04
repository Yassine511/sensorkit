/**
 * Resistive sensors (thermistors, FSRs, LDRs...) read through a divider.
 *
 *   Vs ──R_sensor──┬── Vout        Vout = Vs · R_f / (R_f + R_s)
 *                  R_f                  (output rises as R_s falls)
 *                  ⏚
 *
 * Choosing R_f (docs/DESIGN.md §4.2): over a sensor range [R_min, R_max]
 * the swing is
 *   ΔV(R_f) = Vs [ R_f/(R_f+R_min) − R_f/(R_f+R_max) ]
 * dΔV/dR_f = Vs [ R_min/(R_f+R_min)² − R_max/(R_f+R_max)² ] = 0
 *   ⇒ R_min (R_f+R_max)² = R_max (R_f+R_min)²
 *   ⇒ √R_min (R_f+R_max) = √R_max (R_f+R_min)
 *   ⇒ R_f = √(R_min · R_max)            (geometric mean)
 */

import { nearest, SeriesName } from './eseries';

export function dividerOut(vs: number, rSensor: number, rFixed: number, sensorOnTop = true): number {
  return sensorOnTop ? (vs * rFixed) / (rFixed + rSensor) : (vs * rSensor) / (rFixed + rSensor);
}

export function optimalFixedResistor(rMin: number, rMax: number, series: SeriesName = 'E24') {
  const ideal = Math.sqrt(rMin * rMax);
  const chosen = nearest(ideal, series);
  const swing = (r: number) => r / (r + rMin) - r / (r + rMax);
  return {
    ideal,
    chosen,
    /** Swing as a fraction of Vs. */
    swingIdeal: swing(ideal),
    swingChosen: swing(chosen),
  };
}

/** B-parameter model: R(T) = R25 · exp(B (1/T − 1/T25)), T in kelvin. */
export function ntcResistanceBeta(tC: number, r25: number, beta: number): number {
  const T = tC + 273.15;
  return r25 * Math.exp(beta * (1 / T - 1 / 298.15));
}

export function ntcTemperatureBeta(r: number, r25: number, beta: number): number {
  return 1 / (1 / 298.15 + Math.log(r / r25) / beta) - 273.15;
}

/**
 * Extended Steinhart–Hart form used by Vishay (NTCLE100E3 datasheet, doc 29049, p. 4):
 *   1/T = A1 + B1 ln(R/Rref) + C1 ln²(R/Rref) + D1 ln³(R/Rref)
 */
export function ntcTemperatureSH(
  r: number,
  rRef: number,
  c: { A1: number; B1: number; C1: number; D1: number },
): number {
  const x = Math.log(r / rRef);
  return 1 / (c.A1 + c.B1 * x + c.C1 * x * x + c.D1 * x * x * x) - 273.15;
}

/**
 * Self-heating of a thermistor in a divider.
 *   I = Vs / (R_f + R_ntc),   P = I² R_ntc,   ΔT = P / δ
 * δ = dissipation factor (W/K) from the datasheet. P is maximal when R_f = R_ntc,
 * giving P_max = Vs² / (4 R_ntc).
 */
export function selfHeating(vs: number, rNtc: number, rFixed: number, dissipationFactor: number) {
  const i = vs / (rFixed + rNtc);
  const p = i * i * rNtc;
  return { current: i, power: p, deltaT: p / dissipationFactor };
}

/**
 * Temperature sensitivity of the divider output (V/K) for a B-model NTC with
 * the NTC on top:  dV/dT = Vs · R_f · R_ntc · B / ((R_f + R_ntc)² T²)
 * (derivative of Vs·R_f/(R_f+R) with dR/dT = −B R / T²).
 */
export function ntcDividerSensitivity(tC: number, vs: number, rFixed: number, r25: number, beta: number) {
  const T = tC + 273.15;
  const r = ntcResistanceBeta(tC, r25, beta);
  return (vs * rFixed * r * beta) / ((rFixed + r) ** 2 * T * T);
}
