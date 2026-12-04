/**
 * Analog scaling / level shifting: map a sensor range [a, b] onto an ADC
 * window [c, d] with an affine transfer  Vout = G·Vin + V_off.
 *
 *   G     = (d − c) / (b − a)
 *   V_off = c − G·a
 *
 * Topology selection (docs/DESIGN.md §4.3):
 *   • G ≤ 1, V_off ≈ 0          → plain divider (divider.ts)
 *   • G ≤ 1, V_off > 0          → 3-resistor network to a reference (passive)
 *   • G > 1, V_off ≤ 0          → non-inverting op-amp, R_g returned to V_r
 *   • otherwise                 → needs a split supply or an inverting stage
 */

import { nearest, SeriesName } from './eseries';

export interface AffineMap {
  gain: number;
  offset: number;
}

export function affineMap(inMin: number, inMax: number, outMin: number, outMax: number): AffineMap {
  const gain = (outMax - outMin) / (inMax - inMin);
  return { gain, offset: outMin - gain * inMin };
}

export type ScalingTopology =
  | { kind: 'none'; note: string }
  | { kind: 'divider'; gain: number }
  | {
      kind: 'three-resistor';
      /** Vin → node */ ra: number;
      /** Vref → node */ rb: number;
      /** node → GND (Infinity = omit) */ rc: number;
      vRef: number;
      actual: AffineMap;
    }
  | {
      kind: 'opamp-noninverting-offset';
      rf: number;
      rg: number;
      /** Voltage R_g returns to. */
      vR: number;
      actual: AffineMap;
    }
  | { kind: 'unsupported'; reason: string };

/**
 * Passive 3-resistor network. With conductances g_a, g_b, g_c:
 *   Vout = (g_a Vin + g_b Vref) / (g_a + g_b + g_c)
 *   ⇒ G = g_a/Σg ,  V_off = Vref g_b/Σg
 * Feasible iff g_c ≥ 0  ⇔  G + V_off/Vref ≤ 1.
 * Output impedance = 1/Σg  (keep it below the ADC's source-impedance limit).
 */
export function threeResistorNetwork(map: AffineMap, vRef: number, ra: number, series: SeriesName = 'E96') {
  const gsum = 1 / ra / map.gain;
  const gb = (map.offset / vRef) * gsum;
  const gc = gsum - 1 / ra - gb;
  if (gc < -1e-15) return null;
  const rb = gb > 0 ? nearest(1 / gb, series) : Infinity;
  const rc = gc > 1e-15 ? nearest(1 / gc, series) : Infinity;
  const raS = nearest(ra, series);
  const g = 1 / raS + (Number.isFinite(rb) ? 1 / rb : 0) + (Number.isFinite(rc) ? 1 / rc : 0);
  return {
    ra: raS,
    rb,
    rc,
    actual: { gain: 1 / raS / g, offset: (Number.isFinite(rb) ? vRef / rb : 0) / g },
    outputImpedance: 1 / g,
  };
}

/**
 * Non-inverting amplifier whose R_g returns to V_r instead of ground:
 *   Vout = (1 + R_f/R_g)·Vin − (R_f/R_g)·V_r
 *   ⇒ G = 1 + R_f/R_g ,   V_off = −(G − 1)·V_r   ⇒  V_r = −V_off/(G − 1)
 * V_r must be a low-impedance source (buffered divider or reference).
 */
export function opampOffsetStage(map: AffineMap, rg: number, series: SeriesName = 'E96') {
  if (map.gain <= 1) return null;
  const vR = -map.offset / (map.gain - 1);
  const rgS = nearest(rg, series);
  const rf = nearest((map.gain - 1) * rgS, series);
  const G = 1 + rf / rgS;
  return { rf, rg: rgS, vR, actual: { gain: G, offset: -(G - 1) * vR } };
}

export function chooseScaling(
  map: AffineMap,
  opts: { vRef: number; vSupplyMin?: number; vSupplyMax: number; rBase?: number },
): ScalingTopology {
  const { gain, offset } = map;
  const tiny = 1e-3;
  const rBase = opts.rBase ?? 10e3;
  if (Math.abs(gain - 1) < 1e-3 && Math.abs(offset) < tiny) return { kind: 'none', note: 'Direct connection' };
  if (gain > 0 && gain <= 1 && Math.abs(offset) < tiny) return { kind: 'divider', gain };
  if (gain > 0 && gain <= 1 && offset > 0) {
    const n = threeResistorNetwork(map, opts.vRef, rBase);
    if (n) return { kind: 'three-resistor', ra: n.ra, rb: n.rb, rc: n.rc, vRef: opts.vRef, actual: n.actual };
  }
  if (gain > 1) {
    const s = opampOffsetStage(map, rBase);
    if (s && s.vR >= (opts.vSupplyMin ?? 0) && s.vR <= opts.vSupplyMax)
      return { kind: 'opamp-noninverting-offset', ...s };
    return { kind: 'unsupported', reason: `Required reference ${s?.vR.toFixed(3)} V lies outside the supply rails` };
  }
  return { kind: 'unsupported', reason: 'Negative gain needs an inverting stage' };
}

/**
 * AC coupling + mid-supply bias for bipolar signals (e.g. biopotentials):
 * C in series, two equal resistors R_b from the node to V+ and GND.
 * Thévenin bias resistance = R_b/2, so the coupling high-pass is
 *   fc = 1 / (2π C R_b/2) = 1 / (π C R_b)
 */
export function acCouplingBias(fcHz: number, rBias: number, series: SeriesName = 'E12') {
  const cIdeal = 1 / (Math.PI * fcHz * rBias);
  const c = nearest(cIdeal, series);
  return { rBias, c, fcActual: 1 / (Math.PI * c * rBias), vBias: 'Vsupply/2' as const };
}

/**
 * I²C (open-drain) level compatibility. Because SDA/SCL are only ever pulled
 * low by drivers, the bus high level is set by the pull-up rail. Pulling up to
 * the lower rail works when the higher-voltage side still reads that level as
 * HIGH (V_low ≥ V_IH of the other side) and no pin's absolute maximum is
 * exceeded. Otherwise use a bidirectional MOSFET shifter (NXP AN10441 topology).
 */
export function i2cLevelAdvice(p: {
  mcuVdd: number;
  mcuVihFraction: number;
  sensorVlogic: number;
  sensorVihFraction: number;
  sensorPinAbsMax: number;
}) {
  const low = Math.min(p.mcuVdd, p.sensorVlogic);
  const mcuVih = p.mcuVihFraction * p.mcuVdd;
  const sensorVih = p.sensorVihFraction * p.sensorVlogic;
  if (Math.abs(p.mcuVdd - p.sensorVlogic) < 0.05)
    return { action: 'direct' as const, pullUpRail: low, note: 'Same logic rail; standard pull-ups.' };
  if (low >= mcuVih && low >= sensorVih && low <= p.sensorPinAbsMax)
    return {
      action: 'pullup-to-low-rail' as const,
      pullUpRail: low,
      note: `Pull SDA/SCL up to ${low} V; both sides read it as HIGH (MCU V_IH = ${mcuVih.toFixed(2)} V).`,
    };
  return {
    action: 'bidirectional-shifter' as const,
    pullUpRail: null,
    note: `Pulling up to ${low} V is below the MCU's V_IH (${mcuVih.toFixed(2)} V): use a MOSFET bidirectional shifter.`,
  };
}
