/**
 * Shared building blocks for the design flow: rail choice, ADC range choice,
 * divider sizing and the capacitor at the ADC pin.
 *
 * Rule: every number a part gets is either read from the database (and carries
 * a SourceLink) or computed by a formula shown to the user. Anything else is a
 * design choice and must be pushed to `assumptions`.
 */
import { designDivider, formatEng, magDb, nearest, type DividerDesign, type SSection } from '@sensorkit/engine';
import type { Mcu, Sensor, Spec } from '@sensorkit/sensor-db';
import type { Check, SourceLink } from './types';

export const TWO_PI = 2 * Math.PI;

export const link = (ref: { doc: string; page: number; where: string }, of: 'sensor' | 'mcu'): SourceLink => ({
  doc: ref.doc,
  page: ref.page,
  where: ref.where,
  of,
});

export function spec(obj: { specs: Record<string, Spec> }, key: string): Spec {
  const s = obj.specs[key];
  if (!s) throw new Error(`Spec "${key}" is not in the database`);
  return s;
}

export function num(s: Spec, k: 'min' | 'typ' | 'max'): number {
  const v = s[k];
  if (v === undefined) throw new Error(`Spec has no ${k} value (${s.ref.where})`);
  return v;
}

export const fmtV = (v: number) => formatEng(v, 'V');
export const fmtR = (v: number) => formatEng(v, 'Ω');
export const fmtC = (v: number) => formatEng(v, 'F');
export const fmtHz = (v: number) => formatEng(v, 'Hz');

/** Lowest available rail inside the sensor's supply range. Passive sensors use the MCU's own rail. */
export function pickRail(sensor: Sensor, mcu: Mcu, rails: number[], checks: Check[]): number | null {
  const sup = sensor.specs.supplyVoltage;
  if (!sup) {
    const r = num(spec(mcu, 'supplyVoltage'), 'typ');
    checks.push({
      level: 'info',
      text: `Passive sensor: biased from the MCU's ${r} V rail so the reading follows the same supply.`,
      ref: link(spec(mcu, 'supplyVoltage').ref, 'mcu'),
    });
    return r;
  }
  const lo = sup.min ?? -Infinity;
  const hi = sup.max ?? Infinity;
  const ok = rails.filter((r) => r >= lo && r <= hi).sort((a, b) => a - b);
  if (!ok.length) {
    checks.push({
      level: 'error',
      text: `None of the board rails (${rails.join(', ')} V) is inside the sensor's ${lo}–${hi} V supply range.`,
      ref: link(sup.ref, 'sensor'),
    });
    return null;
  }
  checks.push({
    level: 'ok',
    text: `Power the sensor from ${ok[0]} V: inside its ${lo}–${hi} V supply range.`,
    ref: link(sup.ref, 'sensor'),
  });
  return ok[0];
}

export interface AdcOption {
  setting: string;
  vMax: number;
  totalError: number;
  ref: SourceLink;
  ok: boolean;
  reason?: string;
  ratio: number;
  divider: DividerDesign | null;
  /** totalError referred back to the sensor output: totalError / ratio (V). */
  inputReferredError: number;
}

export interface AdcChoiceInput {
  mcu: Mcu;
  /** Highest voltage the sensor produces in normal use. */
  vMax: number;
  /** Highest voltage the sensor output can reach under a fault (normally its supply rail). */
  vFault?: number;
  protect: boolean;
  minTotalResistance?: number;
  /** Source-impedance limits tried in order; the first that admits a divider is used for each range. */
  maxSourceImpedance: number[];
  headroom?: number;
}

/**
 * Try every attenuation setting of the MCU's ADC. For each one, size the divider
 * (if any) and refer the ADC's datasheet total error back to the sensor pin.
 * Choose the setting with the smallest input-referred error.
 */
export function chooseAdcRange(p: AdcChoiceInput): { best: AdcOption | null; options: AdcOption[] } {
  const headroom = p.headroom ?? 0.02;
  const absMax = num(spec(p.mcu, 'pinVoltageAbsMax'), 'max');
  const options: AdcOption[] = p.mcu.adcRanges.map((r) => {
    const base = { setting: r.setting, vMax: r.vMax, totalError: r.totalError, ref: link(r.ref, 'mcu') };
    // A ratiometric range is the supply itself: a sensor on that rail cannot exceed it, so no headroom is needed.
    const usable = r.ratiometric && p.vMax <= r.vMax ? r.vMax : r.vMax * (1 - headroom);
    const faultLimit = p.protect && p.vFault !== undefined ? absMax / p.vFault : 1;
    const target = Math.min(usable / p.vMax, faultLimit);
    if (target >= 1) return { ...base, ok: true, ratio: 1, divider: null, inputReferredError: r.totalError };
    let res: ReturnType<typeof designDivider> | null = null;
    for (const z of p.maxSourceImpedance) {
      res = designDivider({
        vInMax: p.vMax,
        vAdcFullScale: r.vMax,
        headroom,
        maxSourceImpedance: z,
        minTotalResistance: p.minTotalResistance,
        ...(p.protect && p.vFault !== undefined ? { vFault: p.vFault, vPinAbsMax: absMax } : {}),
      });
      if (res.best) break;
    }
    if (!res?.best)
      return { ...base, ok: false, reason: 'no E24 divider meets the limits', ratio: NaN, divider: null, inputReferredError: Infinity };
    return { ...base, ok: true, ratio: res.best.ratio, divider: res.best, inputReferredError: r.totalError / res.best.ratio };
  });
  const ok = options.filter((o) => o.ok).sort((a, b) => a.inputReferredError - b.inputReferredError || (a.divider ? 1 : 0) - (b.divider ? 1 : 0));
  return { best: ok[0] ?? null, options };
}

/** Capacitor at the ADC pin for a target corner with the given source resistance (snapped to E6). */
export const C_MAX = 10e-6;

/** Capacitor at the ADC pin for a target corner with the given source resistance (E6, at most 10 µF). */
export function nodeCapacitor(rSource: number, fcTarget: number) {
  const ideal = 1 / (TWO_PI * rSource * fcTarget);
  const c = Math.min(nearest(ideal, 'E6'), C_MAX);
  return { ideal, c, clamped: c < ideal * 0.75, fc: 1 / (TWO_PI * rSource * c) };
}

/** First ADC pin without a restriction (on the ESP32-S3, ADC2 is blocked while Wi-Fi runs). */
export function pickAdcPin(mcu: Mcu) {
  const pin = mcu.adcPins.find((p) => !p.restriction) ?? mcu.adcPins[0];
  return { label: `${pin.pin} (${pin.channel})`, ref: link(pin.ref, 'mcu'), pin };
}

/** How firmware selects this ADC range, in the MCU family's own words. */
export function adcRangePhrase(mcu: Mcu, r: { setting: string; vMax: number; ratiometric?: boolean }) {
  return r.ratiometric ? `the 0–${r.setting} range (${r.vMax} V)` : `${mcu.family.adcSettingName} ${r.setting} (0–${r.vMax} V)`;
}

/** Optional MCU spec: undefined when the datasheet gives no figure. */
export const optSpec = (obj: { specs: Record<string, Spec> }, key: string): Spec | undefined => obj.specs[key];
export const anyVal = (s: Spec) => s.typ ?? s.max ?? s.min!;

/** Standard checks for any analog node feeding the ADC. */
export function adcNodeChecks(p: {
  mcu: Mcu;
  rSource: number;
  c: number;
  /** User hardware at the pin (for the band check). */
  sections: SSection[];
  /** Everything before the ADC, including on-board filters (for the mains check). */
  allSections?: SSection[];
  mainsHz: number;
  bandHz: number;
}): Check[] {
  const checks: Check[] = [];
  const leak = spec(p.mcu, 'inputLeakage');
  const iLeak = leak.max ?? leak.typ!;
  const vErr = iLeak * p.rSource;
  checks.push({
    level: vErr > 1e-3 ? 'warn' : 'ok',
    text: `Pin leakage × source resistance = ${formatEng(iLeak, 'A')} × ${fmtR(p.rSource)} = ${fmtV(vErr)} worst-case offset.`,
    ref: link(leak.ref, 'mcu'),
  });
  const test = optSpec(p.mcu, 'adcTestCapacitor');
  if (test) {
    const cTest = anyVal(test);
    checks.push({
      level: 'info',
      text:
        p.c >= cTest
          ? `${fmtC(p.c)} at the pin is at least the ${fmtC(cTest)} the datasheet used when it measured the ADC error table.`
          : `${fmtC(p.c)} at the pin is smaller than the ${fmtC(cTest)} the datasheet used when it measured the ADC error table, so the real error may be larger than listed. A bigger C would cut into the signal band.`,
      ref: link(test.ref, 'mcu'),
    });
  }
  const rain = optSpec(p.mcu, 'adcSourceImpedanceMax');
  const cadc = optSpec(p.mcu, 'adcSampleCapacitor');
  if (rain) {
    const lim = anyVal(rain);
    const ratio = cadc ? p.c / anyVal(cadc) : Infinity;
    checks.push({
      level: p.rSource <= lim || ratio >= 1000 ? 'ok' : 'warn',
      text:
        p.rSource <= lim
          ? `Source resistance ${fmtR(p.rSource)} ≤ R_AIN max ${fmtR(lim)}: the ADC's sample capacitor charges fully in the sampling time.`
          : `Source resistance ${fmtR(p.rSource)} is above R_AIN max ${fmtR(lim)}, but the ${fmtC(p.c)} pin capacitor is ${cadc ? `${Math.round(ratio)} × the ${fmtC(anyVal(cadc))} sample capacitor` : 'large'}, so it supplies the sample charge with a tiny droop. Keep the sample rate low.`,
      ref: link(rain.ref, 'mcu'),
    });
  }
  const atBand = magDb(p.sections, p.bandHz);
  checks.push({
    level: atBand < -1 ? 'warn' : 'ok',
    text: `The pin RC loses ${(-atBand).toFixed(2)} dB at the top of the signal band (${fmtHz(p.bandHz)}).`,
  });
  const atMains = magDb(p.allSections ?? p.sections, p.mainsHz);
  checks.push({
    level: 'info',
    text: `Analog chain attenuates ${p.mainsHz} Hz mains pickup by ${(-atMains).toFixed(1)} dB before the ADC.`,
  });
  return checks;
}

/** Where mains interference lands after sampling at fs (aliasing). */
export function mainsAliasCheck(fs: number, mainsHz: number): Check {
  const k = Math.round(mainsHz / fs);
  const alias = Math.abs(mainsHz - k * fs);
  return {
    level: alias < 1 ? 'warn' : 'info',
    text:
      alias < 1
        ? `Sampling at ${fmtHz(fs)} folds ${mainsHz} Hz mains down to ${alias.toFixed(2)} Hz (looks like DC). Filter before sampling or average over whole mains cycles.`
        : `At ${fmtHz(fs)}, ${mainsHz} Hz mains ${mainsHz < fs / 2 ? 'stays at' : 'aliases to'} ${fmtHz(alias)} in the samples.`,
  };
}
