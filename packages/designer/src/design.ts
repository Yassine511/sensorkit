/**
 * design(): sensor + MCU + board rails → parts, wiring chain, checks and a
 * simulation of the filtering. Four flows cover the four output kinds:
 * analog voltage, resistive, biopotential (an analog voltage with on-board
 * filters) and I²C.
 */
import {
  butterworth,
  highpass2,
  lowpass2,
  dividerOut,
  formatEng,
  highpass1,
  i2cLevelAdvice,
  logspace,
  lowpass1,
  notch2,
  selfHeating,
  seriesValues,
  type SSection,
} from '@sensorkit/engine';
import type { Mcu, Sensor } from '@sensorkit/sensor-db';
import {
  adcNodeChecks,
  chooseAdcRange,
  fmtC,
  fmtHz,
  fmtR,
  fmtV,
  link,
  mainsAliasCheck,
  nodeCapacitor,
  num,
  pickAdcPin,
  pickRail,
  spec,
  TWO_PI,
  type AdcOption,
} from './common';
import { ecgBuild, emgBuild, firmwareLowpassSweep, imuBuild, SLOW_NOISE, slowScenario } from './sim';
import type { ChainElement, Check, Design, DesignOptions, Part, Simulation, SourceLink } from './types';

/** Divider Thévenin resistance limits, tried in order (design choice; the ESP32-S3 datasheet gives no figure). */
export const SOURCE_IMPEDANCE_STEPS = [10e3, 20e3, 50e3];
/** Largest current through a resistive-sensor divider (design choice). */
export const MAX_DIVIDER_CURRENT = 1e-3;

export const DEFAULT_OPTIONS: DesignOptions = {
  mainsHz: 50,
  rails: [3.3, 5],
  sampleRateHz: 1000,
  protectAgainstSupplyFault: true,
  ntcRangeC: [0, 100],
  fsrRangeOhm: [1e3, 100e3],
  myowareOutput: 'RAW',
  imuBandHz: 20,
};

interface Ctx {
  sensor: Sensor;
  mcu: Mcu;
  o: Required<DesignOptions>;
  checks: Check[];
  parts: Part[];
  chain: ChainElement[];
  assumptions: string[];
  firmware: string[];
}

const sLink = (r: { doc: string; page: number; where: string }) => link(r, 'sensor');

function finish(ctx: Ctx, extra: Partial<Design> & { summary: string }): Design {
  const status = ctx.checks.some((c) => c.level === 'error')
    ? 'blocked'
    : ctx.checks.some((c) => c.level === 'warn')
      ? 'warnings'
      : 'ok';
  return {
    sensorId: ctx.sensor.id,
    mcuId: ctx.mcu.id,
    status,
    parts: ctx.parts,
    chain: ctx.chain,
    checks: ctx.checks,
    assumptions: ctx.assumptions,
    firmware: ctx.firmware,
    ...extra,
  };
}

function blocked(ctx: Ctx, summary: string): Design {
  return finish(ctx, { summary });
}

// ───────────────────────────── analog voltage ─────────────────────────────

interface AnalogProfile {
  pin: string;
  rail: number;
  vMax: number;
  vMaxWhy: string;
  vMaxRef?: SourceLink;
  minLoad?: { r: number; why: string; ref?: SourceLink };
  /** Overrides the sample rate for this sensor (e.g. RAW EMG). */
  sampleRateHz?: number;
  /** Filters the user builds from listed parts, before the divider. */
  external?: { id: string; label: string; sections: SSection[]; parts: Part[] }[];
  /** Signal band the pin capacitor must pass (Hz). */
  bandHz: number;
  /** Corner of the RC at the ADC pin (design choice). */
  fcTarget: number;
  fcWhy: string;
  /** Used only when no divider is needed. */
  seriesR?: Omit<Part, 'id' | 'kind'> & { value: number };
  bypass?: Omit<Part, 'id' | 'kind'>;
  /** Volts → measurand, to show the ADC error in the sensor's own unit. */
  perVolt?: { factor: number; unit: string };
  onboard?: { label: string; sections: { id: string; label: string; sections: SSection[] }[] };
  sim?: (k: number, hardware: SSection[], onboard: SSection[]) => Simulation;
}

function adcRangeCheck(best: AdcOption, options: AdcOption[], prof: AnalogProfile): Check {
  const conv = (v: number) =>
    prof.perVolt ? `${(v * prof.perVolt.factor).toFixed(2)} ${prof.perVolt.unit}` : fmtV(v);
  const others = options
    .filter((o) => o !== best)
    .map((o) => `${o.setting}: ${o.ok ? conv(o.inputReferredError) : o.reason}`)
    .join('; ');
  return {
    level: 'ok',
    text: `ADC range ${best.setting} (0–${best.vMax} V, ±${formatEng(best.totalError, 'V')}) gives the smallest error referred to the sensor pin: ±${conv(best.inputReferredError)}. Others: ${others}.`,
    ref: best.ref,
  };
}

function designAnalog(ctx: Ctx, prof: AnalogProfile): Design {
  const { mcu, o } = ctx;
  const absMax = spec(mcu, 'pinVoltageAbsMax');
  const vAbs = num(absMax, 'max');
  const protect = o.protectAgainstSupplyFault;
  if (protect) {
    ctx.assumptions.push(
      `Fault protection is on: the divider keeps even the sensor's own ${prof.rail} V rail below the ${vAbs} V pin limit. This is a design choice, not a datasheet requirement; turn it off to use more of the ADC range.`,
    );
  }
  ctx.assumptions.push(
    `Divider source resistance kept as low as the sensor's load limit allows: ≤ 10 kΩ if possible, else 20 kΩ, else 50 kΩ (design choice: the ESP32-S3 datasheet gives no source-impedance limit; the pin capacitor supplies the sampling charge).`,
  );
  const { best, options } = chooseAdcRange({
    mcu,
    vMax: prof.vMax,
    vFault: prof.rail,
    protect,
    minTotalResistance: prof.minLoad?.r,
    maxSourceImpedance: SOURCE_IMPEDANCE_STEPS,
  });
  if (!best) {
    ctx.checks.push({ level: 'error', text: 'No ADC range and divider combination fits this sensor.' });
    return blocked(ctx, 'No valid ADC range.');
  }
  ctx.checks.push({ level: 'info', text: prof.vMaxWhy, ref: prof.vMaxRef });
  ctx.checks.push(adcRangeCheck(best, options, prof));

  const pin = pickAdcPin(mcu);
  ctx.chain.push({ kind: 'rail', volts: prof.rail, label: `${prof.rail} V` });
  ctx.chain.push({ kind: 'sensor', label: ctx.sensor.name, pin: prof.pin });
  if (prof.bypass) {
    ctx.parts.push({ id: 'Cbyp', kind: 'C', ...prof.bypass });
    ctx.chain.push({ kind: 'bypass', partId: 'Cbyp' });
  }
  if (prof.onboard) ctx.chain.push({ kind: 'onboard-filter', label: prof.onboard.label });
  for (const f of prof.external ?? []) {
    ctx.parts.push(...f.parts);
    ctx.chain.push({ kind: 'filter-block', label: f.label, partIds: f.parts.map((p) => p.id) });
  }

  let rSource: number;
  let k = 1;
  if (best.divider) {
    const d = best.divider;
    k = d.ratio;
    rSource = d.rThevenin;
    const faultLine = protect
      ? ` Fault case: k_max·${prof.rail} V = ${fmtV(d.ratioMax * prof.rail)} ≤ ${vAbs} V.`
      : '';
    ctx.parts.push({
      id: 'R1',
      kind: 'R',
      value: d.r1,
      unit: 'Ω',
      role: 'Divider, top',
      why: `Scales ${fmtV(prof.vMax)} into the ${best.setting} range.${faultLine}`,
      formula: `k = R2/(R1+R2) = ${d.ratio.toFixed(4)};  V_pin,max = k·${fmtV(prof.vMax)} = ${fmtV(d.vOutMax)} (worst case with 1 % parts ${fmtV(d.vOutMaxWorstCase)})`,
      ref: best.ref,
    });
    ctx.parts.push({
      id: 'R2',
      kind: 'R',
      value: d.r2,
      unit: 'Ω',
      role: 'Divider, bottom',
      why: `Sets the ratio with R1. Source resistance seen by the pin: R1 ∥ R2 = ${fmtR(d.rThevenin)}.`,
      formula: `R_th = R1·R2/(R1+R2) = ${fmtR(d.rThevenin)};  I = ${formatEng(d.current, 'A')} at ${fmtV(prof.vMax)}`,
      ref: prof.minLoad?.ref,
    });
    ctx.chain.push({ kind: 'divider', r1PartId: 'R1', r2PartId: 'R2' });
    if (prof.minLoad)
      ctx.checks.push({
        level: 'ok',
        text: `${prof.minLoad.why} R1 + R2 = ${fmtR(d.r1 + d.r2)} ≥ ${fmtR(prof.minLoad.r)}.`,
        ref: prof.minLoad.ref,
      });
    if (protect)
      ctx.checks.push({
        level: 'ok',
        text: `If the sensor output ever reaches its ${prof.rail} V rail, the pin sees at most ${fmtV(d.ratioMax * prof.rail)} (limit ${vAbs} V).`,
        ref: link(absMax.ref, 'mcu'),
      });
  } else {
    const sr = prof.seriesR ?? {
      value: 1e3,
      unit: 'Ω' as const,
      role: 'Series resistor',
      why: 'Isolates the sensor output from the pin capacitor and limits fault current (1 kΩ is a design choice).',
    };
    if (!prof.seriesR) ctx.assumptions.push('Series resistor 1 kΩ between sensor and pin capacitor (design choice).');
    rSource = sr.value;
    ctx.parts.push({ id: 'Rs', kind: 'R', ...sr });
    ctx.chain.push({ kind: 'series-r', partId: 'Rs' });
    const pinV = prof.vMax <= vAbs;
    ctx.checks.push({
      level: pinV ? 'ok' : 'error',
      text: `No divider needed: ${fmtV(prof.vMax)} fits ${best.setting} and the ${vAbs} V pin limit${protect ? ` even at the ${prof.rail} V rail` : ''}.`,
      ref: link(absMax.ref, 'mcu'),
    });
  }

  const cap = nodeCapacitor(rSource, prof.fcTarget);
  ctx.assumptions.push(prof.fcWhy);
  ctx.parts.push({
    id: 'Cf',
    kind: 'C',
    value: cap.c,
    unit: 'F',
    role: 'Anti-alias / reservoir capacitor at the ADC pin',
    why: `With the ${fmtR(rSource)} source it forms a first-order low-pass at ${fmtHz(cap.fc)}, and it holds the pin steady while the ADC samples.`,
    formula: `C = 1/(2π·R·f_c) = 1/(2π·${fmtR(rSource)}·${fmtHz(prof.fcTarget)}) = ${fmtC(cap.ideal)} → ${cap.clamped ? 'capped at' : 'E6'} ${fmtC(cap.c)} → f_c = ${fmtHz(cap.fc)}`,
  });
  ctx.chain.push({ kind: 'shunt-c', partId: 'Cf' });
  ctx.chain.push({ kind: 'mcu-pin', label: pin.label, fn: 'adc' });
  ctx.checks.push({
    level: 'info',
    text: `Use ${pin.label}: ADC2 pins cannot be read while Wi-Fi is active.`,
    ref: pin.ref,
  });

  const hardware = [lowpass1(cap.fc)];
  const onboard = [...(prof.onboard?.sections.flatMap((s) => s.sections) ?? []), ...(prof.external?.flatMap((f) => f.sections) ?? [])];
  const fs = prof.sampleRateHz ?? o.sampleRateHz;
  ctx.checks.push(
    ...adcNodeChecks({ mcu, rSource, c: cap.c, sections: hardware, allSections: [...onboard, ...hardware], mainsHz: o.mainsHz, bandHz: prof.bandHz }),
  );
  ctx.checks.push(mainsAliasCheck(fs, o.mainsHz));
  const fsMax = spec(mcu, 'adcSampleRate');
  ctx.firmware.push(
    `Read ${pin.label} with attenuation ${best.setting}${fsMax.max ? ` (ADC limit ${formatEng(fsMax.max, 'Hz')})` : ''}, sampling at ${fmtHz(fs)}.`,
  );
  if (k !== 1) ctx.firmware.push(`Divide the reading by k = ${k.toFixed(4)} to get the sensor voltage (measure R1 and R2 for best accuracy).`);

  return finish(ctx, {
    summary: `${prof.rail} V supply, ${best.divider ? `divider ${fmtR(best.divider.r1)} / ${fmtR(best.divider.r2)}` : 'no divider'}, ${fmtC(cap.c)} at the pin, ADC ${best.setting}.`,
    rail: prof.rail,
    adc: {
      setting: best.setting,
      vMax: best.vMax,
      totalError: best.totalError,
      ratio: k,
      inputReferredError: best.inputReferredError,
      pinHint: pin.label,
    },
    simulation: prof.sim?.(k, hardware, onboard),
  });
}

/** Temperature-style slow scenario helpers. */
const ramp = (t: number, t0: number, t1: number) => Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
const SLOW_SIM = { duration: 20, fcs: [0.5, 1, 2, 5, 10] };

/** Slow sensors are simulated at 250 Hz (above both mains frequencies' Nyquist) to keep the app responsive. */
export const SLOW_SIM_FS = 250;

function slowSim(ctx: Ctx, title: string, clean: (t: number) => number, hardware: SSection[], stageLabel: string, bandHz: number): Simulation {
  const fs = SLOW_SIM_FS;
  ctx.assumptions.push(
    `Simulation noise at the pin: ${fmtV(SLOW_NOISE.mainsV)} of ${ctx.o.mainsHz} Hz mains pickup and ${fmtV(SLOW_NOISE.whiteV)} rms broadband noise (assumed, for illustration).`,
  );
  return {
    fs,
    duration: SLOW_SIM.duration,
    unit: 'V at ADC pin',
    description: `${title} Illustrative signal and noise, not a recording; simulated at ${SLOW_SIM_FS} Hz.`,
    build: slowScenario({ fs, duration: SLOW_SIM.duration, mainsHz: ctx.o.mainsHz, clean }),
    stages: [
      { id: 'hw', label: stageLabel, sections: hardware },
      { id: 'fw', label: 'Firmware low-pass 2nd order, 1 Hz', sections: butterworth('lowpass', 2, 1) },
    ],
    sweep: firmwareLowpassSweep(hardware, SLOW_SIM.fcs),
    bandHz,
  };
}

function lm35(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const scale = spec(s, 'scaleFactor');
  const top = spec(s, 'operatingTemperature');
  const vMax = num(scale, 'max') * num(top, 'max');
  const basic = s.referenceCircuits[0];
  if (basic) ctx.checks.push({ level: 'info', text: 'Single-supply basic circuit reads from 2 °C upward; the output cannot go below ground.', ref: sLink(basic.ref) });
  ctx.checks.push({
    level: 'info',
    text: `LM35 is rated to drive only ${fmtC(num(spec(s, 'capacitiveLoadUnbuffered'), 'max'))} directly; R1 (or a series resistor) isolates the pin capacitor.`,
    ref: sLink(spec(s, 'capacitiveLoadUnbuffered').ref),
  });
  ctx.assumptions.push('Simulation: temperature ramps 25 → 40 °C between 2 s and 14 s (illustrative).');
  return designAnalog(ctx, {
    pin: 'VOUT',
    rail,
    vMax,
    vMaxWhy: `Highest output: ${+(num(scale, 'max') * 1000).toPrecision(4)} mV/°C (max scale) × ${num(top, 'max')} °C = ${fmtV(vMax)}.`,
    vMaxRef: sLink(scale.ref),
    bandHz: 1,
    fcTarget: 10,
    fcWhy: 'Pin RC corner 10 Hz: temperature changes far slower; firmware filtering does the rest (design choice).',
    perVolt: { factor: 1 / num(scale, 'typ'), unit: '°C' },
    sim: (k, hw) =>
      slowSim(ctx, 'LM35 temperature ramp.', (t) => k * num(scale, 'typ') * (25 + 15 * ramp(t, 2, 14)), hw, 'RC at ADC pin', 1),
  });
}

function tmp36(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const range = spec(s, 'outputVoltageRange');
  const iLoad = spec(s, 'outputLoadCurrent');
  const vMax = num(range, 'max');
  const rc = s.referenceCircuits[0];
  const rSeries = rc?.components.find((c) => c.unit === 'Ω');
  const cByp = rc?.components.find((c) => c.unit === 'F');
  const scale = spec(s, 'scaleFactor');
  const offset = spec(s, 'offsetVoltage');
  ctx.assumptions.push('Simulation: temperature ramps 25 → 40 °C between 2 s and 14 s (illustrative).');
  return designAnalog(ctx, {
    pin: 'VOUT',
    rail,
    vMax,
    vMaxWhy: `Output range ${num(range, 'min')}–${vMax} V.`,
    vMaxRef: sLink(range.ref),
    minLoad: {
      r: vMax / num(iLoad, 'max'),
      why: `Output may source at most ${formatEng(num(iLoad, 'max'), 'A')}: R1 + R2 ≥ ${fmtV(vMax)} / ${formatEng(num(iLoad, 'max'), 'A')}.`,
      ref: sLink(iLoad.ref),
    },
    bandHz: 1,
    fcTarget: 10,
    fcWhy: 'Pin RC corner 10 Hz: temperature changes far slower; firmware filtering does the rest (design choice).',
    seriesR: rSeries && rc
      ? { value: rSeries.value, unit: 'Ω', role: 'Series resistor (datasheet)', why: 'Datasheet circuit for capacitive loads: isolates the output from the pin capacitor.', ref: sLink(rc.ref) }
      : undefined,
    bypass: cByp && rc
      ? { value: cByp.value, unit: 'F', role: 'Supply bypass', why: 'Datasheet bypass capacitor from +VS to GND, close to the sensor.', ref: sLink(rc.ref) }
      : undefined,
    perVolt: { factor: 1 / num(scale, 'typ'), unit: '°C' },
    sim: (k, hw) =>
      slowSim(ctx, 'TMP36 temperature ramp.', (t) => k * (num(offset, 'typ') + num(scale, 'typ') * (25 + 15 * ramp(t, 2, 14))), hw, 'RC at ADC pin', 1),
  });
}

function sharp(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const at80 = spec(s, 'outputAt80cm');
  const diff = spec(s, 'outputDifferential10to80cm');
  const vMax = num(at80, 'max') + num(diff, 'max');
  const period = num(spec(s, 'measurementPeriod'), 'typ');
  const byp = spec(s, 'supplyBypassCapacitor');
  const nonMono = s.notes.find((n) => n.text.startsWith('Output is non-monotonic'));
  ctx.checks.push({
    level: 'warn',
    text: 'Closer than 10 cm the output folds back and can read like a far object; keep targets beyond 10 cm or detect it in firmware.',
    ref: nonMono?.ref ? sLink(nonMono.ref) : undefined,
  });
  ctx.assumptions.push('Simulation: a target moving back and forth, output held between updates (illustrative path between the datasheet endpoints).');
  const v0 = num(at80, 'typ');
  const dv = num(diff, 'typ');
  return designAnalog(ctx, {
    pin: 'Vo',
    rail,
    vMax,
    vMaxWhy: `Highest output at 10 cm: V(80 cm) max + ΔV(10→80 cm) max = ${num(at80, 'max')} + ${num(diff, 'max')} = ${fmtV(vMax)}.`,
    vMaxRef: sLink(diff.ref),
    bandHz: 1 / (2 * period),
    fcTarget: 3 / (2 * period),
    fcWhy: `Pin RC corner 3 × the update-rate Nyquist frequency, 3/(2·${(period * 1000).toFixed(1)} ms) = ${fmtHz(3 / (2 * period))}: passes each new reading, smooths the emitter pulses (design choice).`,
    bypass: { value: num(byp, 'min'), unit: 'F', role: 'Supply bypass (datasheet: ≥ 10 µF)', why: 'Stabilises the supply against the emitter current pulses.', ref: sLink(byp.ref) },
    sim: (k, hw) =>
      slowSim(
        ctx,
        'Sharp distance staircase.',
        (t) => {
          const held = Math.floor(t / period) * period;
          return k * (v0 + dv * (0.35 + 0.3 * Math.sin(2 * Math.PI * 0.25 * held)));
        },
        hw,
        'RC at ADC pin',
        1 / (2 * period),
      ),
  });
}

function ad8232(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const swing = spec(s, 'outputSwing');
  const margin = num(swing, 'min');
  const vMax = rail - margin;
  const cardiac = s.referenceCircuits.find((r) => r.name.startsWith('Cardiac'));
  if (!cardiac) throw new Error('AD8232 cardiac reference circuit missing');
  const cref = sLink(cardiac.ref);
  const comp = (prefix: string) => {
    const c = cardiac.components.find((x) => x.ref.startsWith(prefix));
    if (!c) throw new Error(`Figure 66 part ${prefix} missing`);
    return c;
  };
  const hpNote = s.notes.find((n) => n.text.startsWith('Alternative two-pole high-pass'))!;
  const lpNote = s.notes.find((n) => n.text.startsWith('Two-pole Sallen-Key'))!;
  // High-pass, Figure 56 topology with the Figure 66 values: fC = 10 / (2π√(R1 C1 R2 C2)) (p. 22).
  const [hC1, hR1, hR2, hC2, hRc] = ['HP C1', 'HP R1', 'HP R2', 'HP C2', 'HP RCOMP'].map(comp);
  const hpFc = 10 / (2 * Math.PI * Math.sqrt(hR1.value * hC1.value * hR2.value * hC2.value));
  // Low-pass, Sallen-Key Figure 60 with the Figure 66 values (p. 23).
  const [lR1, lR2, lC1, lC2, lR3, lR4] = ['LP R1', 'LP R2', 'LP C1', 'LP C2', 'LP R3', 'LP R4'].map(comp);
  const lpFc = 1 / (2 * Math.PI * Math.sqrt(lR1.value * lC1.value * lR2.value * lC2.value));
  const gain = 1 + lR3.value / lR4.value;
  const lpQ = Math.sqrt(lR1.value * lC1.value * lR2.value * lC2.value) / (lR1.value * lC2.value + lR2.value * lC2.value + lR1.value * lC1.value * (1 - gain));
  const hpQ = Math.SQRT1_2;
  const lp = 40;
  const fs = ctx.o.sampleRateHz;
  const mains = ctx.o.mainsHz;
  ctx.assumptions.push(
    `High-pass simulated as a 2nd-order section at ${hpFc.toFixed(2)} Hz with Q = 0.707: the datasheet says RCOMP = 0.14·R1 gives a maximally flat pass band but gives no transfer function.`,
    'Simulation: synthetic ECG with baseline wander, mains hum and broadband noise, input-referred (mV).',
    'Breakout boards may already fit these filter parts: check your board schematic before adding them.',
  );
  ctx.checks.push({ level: 'info', text: `Filter parts follow the datasheet cardiac configuration: ${cardiac.description}`, ref: cref });
  ctx.checks.push({ level: 'ok', text: `High-pass corner from the Figure 66 values: 10 / (2π√(R1·C1·R2·C2)) = ${hpFc.toFixed(2)} Hz (datasheet text: 0.5 Hz).`, ref: sLink(hpNote.ref!) });
  ctx.checks.push({ level: 'ok', text: `Low-pass from the Figure 66 values: f_C = ${lpFc.toFixed(1)} Hz, gain 1 + R3/R4 = ${gain}, Q = ${lpQ.toFixed(2)} (datasheet text: 40 Hz, gain 11).`, ref: sLink(lpNote.ref!) });
  ctx.checks.push({ level: 'info', text: 'Not a medical device: the datasheet circuits are not complete systems for regulatory compliance.', ref: sLink(s.notes.find((n) => n.text.startsWith('Not a medical'))!.ref!) });
  const part = (id: string, c: { ref: string; value: number; unit: string }, role: string, why: string, formula?: string): Part => ({
    id,
    kind: c.unit === 'F' ? 'C' : 'R',
    value: c.value,
    unit: c.unit === 'F' ? 'F' : 'Ω',
    role,
    why,
    formula,
    ref: cref,
  });
  const hpFormula = `f_C = 10/(2π√(R1·C1·R2·C2)) = ${hpFc.toFixed(2)} Hz`;
  const lpFormula = `f_C = 1/(2π√(R1·C1·R2·C2)) = ${lpFc.toFixed(1)} Hz;  Q = ${lpQ.toFixed(2)}`;
  const external = [
    {
      id: 'hp',
      label: `2-pole high-pass ${hpFc.toFixed(2)} Hz`,
      sections: [highpass2(hpFc, hpQ)],
      parts: [
        part('HP-C1', hC1, 'High-pass C1, HPDRIVE to HPSENSE', 'With R1 forms the DC-blocking integrator that removes electrode offset (up to ±300 mV) and baseline wander.', hpFormula),
        part('HP-R1', hR1, 'High-pass R1, HPSENSE to IAOUT', 'Sets the high-pass corner with C1, R2, C2.', hpFormula),
        part('HP-R2', hR2, 'High-pass R2', 'Second pole of the high-pass (R1 = R2 recommended).', hpFormula),
        part('HP-C2', hC2, 'High-pass C2, to REFOUT', 'Second pole of the high-pass (C1 = C2 recommended).', hpFormula),
        part('HP-RCOMP', hRc, 'High-pass RCOMP', 'RCOMP = 0.14 × R1 gives a maximally flat pass band; lower it for more peaking.', `RCOMP = 0.14 × ${formatEng(hR1.value, 'Ω')} = ${formatEng(0.14 * hR1.value, 'Ω')}`),
      ],
    },
    {
      id: 'lp',
      label: `Sallen-Key low-pass ${lpFc.toFixed(0)} Hz, gain ${gain}`,
      sections: [lowpass2(lpFc, lpQ)],
      parts: [
        { id: 'A1', kind: 'opamp' as const, role: 'AD8232 uncommitted op amp (OPAMP+, OPAMP−, OUT)', why: 'Built into the AD8232: no extra IC. Runs the Sallen-Key low-pass and the gain of 11.', ref: sLink(lpNote.ref!) },
        part('LP-R1', lR1, 'Low-pass R1', 'Sallen-Key input resistor.', lpFormula),
        part('LP-R2', lR2, 'Low-pass R2', 'Sallen-Key second resistor (R1 = R2 here).', lpFormula),
        part('LP-C1', lC1, 'Low-pass C1, feedback to OUT', 'Feedback capacitor; with gain ≥ 3 keep C2 ≥ 4 × C1 for stability.', lpFormula),
        part('LP-C2', lC2, 'Low-pass C2, OPAMP+ to REFOUT', 'Capacitor to the reference: 10 nF ≥ 4 × 1.5 nF as the datasheet requires at this gain.', `Q = √(R1C1R2C2)/(R1C2 + R2C2 + R1C1(1 − G)) = ${lpQ.toFixed(2)}`),
        part('LP-R3', lR3, 'Gain R3, OUT to OPAMP−', 'Sets the gain with R4.', `G = 1 + R3/R4 = ${gain}`),
        part('LP-R4', lR4, 'Gain R4, OPAMP− to REFOUT', 'Sets the gain with R3.', `G = 1 + R3/R4 = ${gain}`),
      ],
    },
  ];
  return designAnalog(ctx, {
    pin: 'OUTPUT',
    rail,
    vMax,
    vMaxWhy: `Output swings 0.1 V to +VS − 0.1 V (RL = 50 kΩ): up to ${fmtV(vMax)} at ${rail} V.`,
    vMaxRef: sLink(swing.ref),
    minLoad: { r: 50e3, why: 'Output swing is specified into RL = 50 kΩ, so the divider loads it no harder.', ref: sLink(swing.ref) },
    bandHz: lp,
    fcTarget: 5 * lp,
    fcWhy: 'Pin RC corner 5 × the 40 Hz band edge, so the capacitor barely touches the ECG (design choice).',
    external,
    sim: (_k, hw) => {
      const notch = [notch2(mains, 5)];
      const sweepList: Simulation['sweep'] = [];
      for (const h of [0.5, 1, 2])
        for (const l of [25, 40, 100])
          for (const n of [0, 1])
            sweepList.push({
              label: `Butterworth HP ${h} Hz + LP ${l} Hz${n ? ` + ${mains} Hz notch` : ''}`,
              params: { hp: h, lp: l, notch: n },
              sections: [...butterworth('highpass', 2, h), ...butterworth('lowpass', 2, l), ...hw, ...(n ? notch : [])],
            });
      return {
        fs,
        duration: 6,
        unit: 'mV (input-referred)',
        description: 'SYNTHETIC ECG (Gaussian-bump model) + wander + mains + noise. Illustrative, not clinical.',
        build: ecgBuild(fs, 6, mains),
        stages: [
          { id: 'hp', label: external[0].label, sections: external[0].sections },
          { id: 'lp', label: external[1].label, sections: external[1].sections },
          { id: 'pin', label: 'RC at ADC pin', sections: hw },
          { id: 'notch', label: `Firmware ${mains} Hz notch (Q = 5)`, sections: notch },
        ],
        sweep: sweepList,
        bandHz: lp,
      };
    },
  });
}

function myoware(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const hpC = num(spec(s, 'highPassCorner'), 'typ');
  const lpC = num(spec(s, 'lowPassCorner'), 'typ');
  const env = num(spec(s, 'envelopeCorner'), 'typ');
  const useEnv = ctx.o.myowareOutput === 'ENV';
  const fs = Math.max(ctx.o.sampleRateHz, useEnv ? 0 : 2000);
  const mains = ctx.o.mainsHz;
  const chainNote = s.notes.find((n) => n.text.startsWith('Signal chain'));
  ctx.checks.push({ level: 'info', text: `Using the ${useEnv ? 'ENV' : 'RAW'} output. ${s.output.kind === 'analog-biopotential' ? s.output.referencedTo : ''} (output ranges as summarised in the guide).` });
  if (chainNote?.ref) ctx.checks.push({ level: 'info', text: chainNote.text, ref: sLink(chainNote.ref) });
  ctx.assumptions.push(
    'MyoWare output drive strength is not in the guide; the divider is kept ≥ 50 kΩ to load it lightly (design choice).',
    'On-board band-pass modelled as first-order sections at the guide\'s corners (order assumed).',
  );
  if (!useEnv && ctx.o.sampleRateHz < 2000)
    ctx.assumptions.push(`RAW EMG reaches ${lpC} Hz, so this design samples at ${fmtHz(fs)} (≈ 4 × the band edge, design choice).`);
  const onboard = [
    { id: 'hp', label: `MyoWare high-pass ${hpC} Hz`, sections: [highpass1(hpC)] },
    { id: 'lp', label: `MyoWare low-pass ${lpC} Hz`, sections: [lowpass1(lpC)] },
  ];
  return designAnalog(ctx, {
    pin: useEnv ? 'ENV' : 'RAW',
    rail,
    vMax: rail,
    vMaxWhy: `Output can swing to the ${rail} V supply.`,
    minLoad: { r: 50e3, why: 'Light load on the module output (design choice).' },
    sampleRateHz: fs,
    bandHz: useEnv ? env : lpC,
    fcTarget: useEnv ? 20 : 2 * lpC,
    fcWhy: useEnv
      ? 'Pin RC corner 20 Hz, above the 3.6 Hz envelope (design choice).'
      : `Pin RC corner 2 × the ${lpC} Hz band edge (design choice).`,
    onboard: { label: useEnv ? `MyoWare envelope (${env} Hz)` : `MyoWare band-pass ${hpC}–${lpC} Hz`, sections: useEnv ? [] : onboard },
    sim: useEnv
      ? undefined
      : (_k, hw) => {
          ctx.assumptions.push('Simulation: synthetic EMG bursts with wander, mains and noise, input-referred (mV).');
          const notch = [notch2(mains, 5)];
          const list: Simulation['sweep'] = [];
          for (const h of [10, 20, 40])
            for (const ho of [1, 2])
              for (const l of [250, 450])
                for (const n of [0, 1])
                  list.push({
                    label: `HP ${h} Hz (order ${ho}) + LP ${l} Hz${n ? ` + ${mains} Hz notch` : ''}`,
                    params: { hp: h, hpOrder: ho, lp: l, notch: n },
                    sections: [...butterworth('highpass', ho, h), ...butterworth('lowpass', 2, l), ...hw, ...(n ? notch : [])],
                  });
          return {
            fs,
            duration: 4,
            unit: 'mV (input-referred)',
            description: 'SYNTHETIC EMG (band-limited noise bursts) + wander + mains + noise. Illustrative only.',
            build: emgBuild(fs, 4, mains),
            stages: [
              { ...onboard[0], onboard: true },
              { ...onboard[1], onboard: true },
              { id: 'pin', label: 'RC at ADC pin', sections: hw },
              { id: 'notch', label: `Firmware ${mains} Hz notch (Q = 5)`, sections: notch },
            ],
            sweep: list,
            bandHz: lpC,
          };
        },
  });
}

// ───────────────────────────── resistive ─────────────────────────────

interface ResistiveProfile {
  rail: number;
  xs: number[];
  rOf: (x: number) => number;
  xUnit: string;
  /** 'x': error in measurand units (needs a known R(x)); 'relative': error as % of swing. */
  metric: 'x' | 'relative';
  orientations: boolean[];
  dissipation?: number;
  dissipationRef?: SourceLink;
  sensorLabel: string;
  why: string;
  ref?: SourceLink;
  fcTarget: number;
  fcWhy: string;
  sim: (v: (x: number) => number, hardware: SSection[]) => Simulation;
}

function designResistive(ctx: Ctx, prof: ResistiveProfile): Design {
  const { mcu, o } = ctx;
  ctx.assumptions.push(`Divider current kept ≤ ${formatEng(MAX_DIVIDER_CURRENT, 'A')} over the whole range (design choice).`);
  ctx.firmware.push('The ADC error figures are before your own calibration: a two-point calibration on the finished board can reduce offset and gain error.');
  const headroom = 0.02;
  type Cand = { rf: number; top: boolean; range: Mcu['adcRanges'][number]; err: number; selfHeat: number; vmin: number; vmax: number; rthMax: number };
  let best: Cand | null = null;
  const perRange: string[] = [];
  for (const range of mcu.adcRanges) {
    let bestHere: Cand | null = null;
    for (const rf of seriesValues('E24', 100, 1e6)) {
      for (const top of prof.orientations) {
        const vs = prof.xs.map((x) => dividerOut(prof.rail, prof.rOf(x), rf, top));
        const vmax = Math.max(...vs);
        const vmin = Math.min(...vs);
        if (vmax > range.vMax * (1 - headroom)) continue;
        const iMax = Math.max(...prof.xs.map((x) => prof.rail / (prof.rOf(x) + rf)));
        if (iMax > MAX_DIVIDER_CURRENT) continue;
        let err: number;
        let selfHeat = 0;
        if (prof.metric === 'x') {
          let minSens = Infinity;
          for (let i = 1; i < vs.length; i++) minSens = Math.min(minSens, Math.abs(vs[i] - vs[i - 1]) / Math.abs(prof.xs[i] - prof.xs[i - 1]));
          if (prof.dissipation)
            selfHeat = Math.max(...prof.xs.map((x) => selfHeating(prof.rail, prof.rOf(x), rf, prof.dissipation!).deltaT));
          err = range.totalError / minSens + selfHeat;
        } else {
          err = range.totalError / (vmax - vmin);
        }
        const rthMax = Math.max(...prof.xs.map((x) => (prof.rOf(x) * rf) / (prof.rOf(x) + rf)));
        if (!bestHere || err < bestHere.err) bestHere = { rf, top, range, err, selfHeat, vmin, vmax, rthMax };
      }
    }
    const show = (e: number) => (prof.metric === 'x' ? `±${e.toFixed(2)} ${prof.xUnit}` : `±${(e * 100).toFixed(2)} % of swing`);
    perRange.push(`${range.setting}: ${bestHere ? `${show(bestHere.err)} with ${fmtR(bestHere.rf)}` : 'no fit'}`);
    if (bestHere && (!best || bestHere.err < best.err)) best = bestHere;
  }
  if (!best) {
    ctx.checks.push({ level: 'error', text: 'No fixed resistor keeps the divider inside any ADC range.' });
    return blocked(ctx, 'No valid divider.');
  }
  const pin = pickAdcPin(mcu);
  const r = best.range;
  ctx.checks.push({ level: 'info', text: prof.why, ref: prof.ref });
  ctx.checks.push({
    level: 'ok',
    text: `Fixed resistor ${fmtR(best.rf)} ${best.top ? 'to GND (sensor on top)' : 'to the rail (sensor at the bottom)'} with ADC ${r.setting} gives the smallest worst-case error over the range. Per range: ${perRange.join('; ')}.`,
    ref: link(r.ref, 'mcu'),
  });
  ctx.checks.push({
    level: 'warn',
    text: `The ADC ranges are fixed voltages, not fractions of the ${prof.rail} V rail, so a 1 % rail change moves the reading by 1 %. Measure the rail on a spare ADC pin or calibrate on the board.`,
    ref: link(r.ref, 'mcu'),
  });
  if (prof.dissipation)
    ctx.checks.push({
      level: best.selfHeat > 0.1 ? 'warn' : 'ok',
      text: `Self-heating at most ${best.selfHeat.toFixed(3)} K (P = I²·R_ntc, ΔT = P/δ).`,
      ref: prof.dissipationRef,
    });
  ctx.chain.push({ kind: 'rail', volts: prof.rail, label: `${prof.rail} V` });
  ctx.parts.push({
    id: 'Rf',
    kind: 'R',
    value: best.rf,
    unit: 'Ω',
    role: 'Fixed divider resistor',
    why: `Pins the divider output to ${fmtV(best.vmin)}–${fmtV(best.vmax)} over the range, inside ${r.setting} (0–${r.vMax} V).`,
    formula: `V = ${prof.rail} V · ${best.top ? 'R_f/(R_f + R_s)' : 'R_s/(R_f + R_s)'}; chosen to minimise the worst-case error over the range`,
    ref: link(r.ref, 'mcu'),
  });
  ctx.chain.push({ kind: 'resistive-divider', sensorLabel: prof.sensorLabel, fixedPartId: 'Rf', sensorOnTop: best.top });
  const cap = nodeCapacitor(best.rthMax, prof.fcTarget);
  ctx.assumptions.push(prof.fcWhy);
  ctx.parts.push({
    id: 'Cf',
    kind: 'C',
    value: cap.c,
    unit: 'F',
    role: 'Anti-alias / reservoir capacitor at the ADC pin',
    why: `Low-pass with the divider's source resistance (at most ${fmtR(best.rthMax)}): corner ≥ ${fmtHz(cap.fc)} across the range.`,
    formula: `C = 1/(2π·R_th,max·f_c) = 1/(2π·${fmtR(best.rthMax)}·${fmtHz(prof.fcTarget)}) = ${fmtC(cap.ideal)} → ${cap.clamped ? 'capped at' : 'E6'} ${fmtC(cap.c)}`,
  });
  ctx.chain.push({ kind: 'shunt-c', partId: 'Cf' });
  ctx.chain.push({ kind: 'mcu-pin', label: pin.label, fn: 'adc' });
  const hardware = [lowpass1(cap.fc)];
  ctx.checks.push(...adcNodeChecks({ mcu, rSource: best.rthMax, c: cap.c, sections: hardware, mainsHz: o.mainsHz, bandHz: 1 }));
  ctx.checks.push(mainsAliasCheck(o.sampleRateHz, o.mainsHz));
  ctx.firmware.push(`Read ${pin.label} with attenuation ${r.setting}, then solve the divider equation for the sensor resistance.`);
  const rf = best.rf;
  const top = best.top;
  return finish(ctx, {
    summary: `${prof.rail} V divider with ${fmtR(rf)}, ${fmtC(cap.c)} at the pin, ADC ${r.setting}.`,
    rail: prof.rail,
    adc: { setting: r.setting, vMax: r.vMax, totalError: r.totalError, ratio: 1, inputReferredError: r.totalError, pinHint: pin.label },
    simulation: prof.sim((x) => dividerOut(prof.rail, prof.rOf(x), rf, top), hardware),
  });
}

function ntc(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const [t0, t1] = ctx.o.ntcRangeC;
  const op = spec(s, 'operatingTemperature');
  const coeffs = {
    A1: num(spec(s, 'shA1'), 'typ'),
    B1: num(spec(s, 'shB1'), 'typ'),
    C1: num(spec(s, 'shC1'), 'typ'),
    D1: num(spec(s, 'shD1'), 'typ'),
  };
  const r25 = num(spec(s, 'r25'), 'typ');
  // Invert the datasheet's Steinhart–Hart polynomial 1/T = A1 + B1·x + C1·x² + D1·x³ (x = ln R/R25) by Newton's method.
  const rOf = (tC: number) => {
    const invT = 1 / (tC + 273.15);
    let x = (invT - coeffs.A1) / coeffs.B1;
    for (let i = 0; i < 8; i++) {
      const f = coeffs.A1 + coeffs.B1 * x + coeffs.C1 * x * x + coeffs.D1 * x * x * x - invT;
      const df = coeffs.B1 + 2 * coeffs.C1 * x + 3 * coeffs.D1 * x * x;
      x -= f / df;
    }
    return r25 * Math.exp(x);
  };
  if (t0 < num(op, 'min') || t1 > num(op, 'max'))
    ctx.checks.push({ level: 'error', text: `Range ${t0}–${t1} °C is outside the ${num(op, 'min')}–${num(op, 'max')} °C rating.`, ref: sLink(op.ref) });
  ctx.assumptions.push(`Temperature range of interest ${t0}–${t1} °C (default, editable).`);
  const tau = num(spec(s, 'thermalTimeConstant'), 'typ');
  ctx.firmware.push('Convert resistance to temperature with the datasheet Steinhart–Hart coefficients (A1…D1, Rref = R25).');
  const xs = Array.from({ length: t1 - t0 + 1 }, (_, i) => t0 + i);
  return designResistive(ctx, {
    rail,
    xs,
    rOf,
    xUnit: '°C',
    metric: 'x',
    orientations: [true, false],
    dissipation: num(spec(s, 'dissipationFactor'), 'typ'),
    dissipationRef: sLink(spec(s, 'dissipationFactor').ref),
    sensorLabel: 'NTC 10 kΩ',
    why: `R(T) from the datasheet Steinhart–Hart fit: R(${t0} °C) = ${fmtR(rOf(t0))}, R(${t1} °C) = ${fmtR(rOf(t1))}. Error = ADC error ÷ worst slope dV/dT + self-heating.`,
    ref: sLink(spec(s, 'shA1').ref),
    fcTarget: 10,
    fcWhy: 'Pin RC corner about 10 Hz: the thermistor itself responds in seconds (design choice).',
    sim: (v, hw) => {
      ctx.assumptions.push(`Simulation: step 25 → 60 °C at 2 s, following the datasheet thermal time constant τ = ${tau} s.`);
      return slowSim(ctx, `NTC step response (τ = ${tau} s).`, (t) => v(t < 2 ? 25 : 25 + 35 * (1 - Math.exp(-(t - 2) / tau))), hw, 'RC at ADC pin', 1);
    },
  });
}

function fsr(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const [rMin, rMax] = ctx.o.fsrRangeOhm;
  const rc = s.referenceCircuits[0];
  ctx.assumptions.push(
    `FSR resistance range ${fmtR(rMin)}–${fmtR(rMax)} is a placeholder: the datasheet gives the curve only as a graph. Measure your part at the lightest and hardest press and enter it.`,
  );
  ctx.checks.push({
    level: 'info',
    text: `Datasheet repeatability ±${num(spec(s, 'repeatabilitySinglePart'), 'max')} % (single part), ±${num(spec(s, 'repeatabilityPartToPart'), 'max')} % part to part: calibrate each sensor.`,
    ref: sLink(spec(s, 'repeatabilitySinglePart').ref),
  });
  const xs = logspace(rMin, rMax, 40);
  return designResistive(ctx, {
    rail,
    xs,
    rOf: (x) => x,
    xUnit: 'Ω',
    metric: 'relative',
    orientations: [true],
    sensorLabel: 'FSR 402',
    why: 'Datasheet divider: FSR from V+ to the output, measuring resistor RM to GND, VOUT = RM·V+/(RM + RFSR); output rises with force.',
    ref: rc ? sLink(rc.ref) : undefined,
    fcTarget: 10,
    fcWhy: 'Pin RC corner about 10 Hz: finger presses are slower (design choice).',
    sim: (v, hw) => {
      ctx.assumptions.push('Simulation: one press from the light to the hard end of the range, 1.5 s to 3.5 s (illustrative).');
      const press = (t: number) => {
        const a = ramp(t, 1.5, 1.8) * (1 - ramp(t, 3.2, 3.5));
        return Math.exp(Math.log(rMax) + a * (Math.log(rMin) - Math.log(rMax)));
      };
      return slowSim(ctx, 'FSR press.', (t) => v(press(t)), hw, 'RC at ADC pin', 3);
    },
  });
}

// ───────────────────────────── I²C ─────────────────────────────

function mpu6050(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const mcu = ctx.mcu;
  const logic = spec(s, 'logicVoltage');
  const vihNote = s.notes.find((n) => n.text.includes('VIH = 0.7'));
  const mcuRail = num(spec(mcu, 'supplyVoltage'), 'typ');
  const adv = i2cLevelAdvice({
    mcuVdd: mcuRail,
    mcuVihFraction: num(spec(mcu, 'vihFraction'), 'min'),
    sensorVlogic: rail,
    sensorVihFraction: 0.7,
    sensorPinAbsMax: rail,
  });
  ctx.checks.push({
    level: rail >= num(logic, 'min') ? 'ok' : 'error',
    text: `Tie VLOGIC to the ${rail} V VDD: ≥ ${num(logic, 'min')} V and never above VDD.`,
    ref: sLink(logic.ref),
  });
  ctx.checks.push({
    level: 'ok',
    text: `I²C levels: ${adv.note} Sensor V_IH = 0.7·VLOGIC = ${(0.7 * rail).toFixed(2)} V; ESP32-S3 V_IH = ${num(spec(mcu, 'vihFraction'), 'min')}·VDD = ${(num(spec(mcu, 'vihFraction'), 'min') * mcuRail).toFixed(2)} V.`,
    ref: vihNote?.ref ? sLink(vihNote.ref) : undefined,
  });
  const addrNote = s.notes.find((n) => n.text.startsWith('I²C address'));
  ctx.checks.push({ level: 'info', text: 'Address 0x68 with AD0 tied low, 0x69 with AD0 high.', ref: addrNote?.ref ? sLink(addrNote.ref) : undefined });
  const clk = spec(s, 'i2cClock');
  ctx.checks.push({ level: 'info', text: `Bus clock up to ${formatEng(num(clk, 'max'), 'Hz')}.`, ref: sLink(clk.ref) });
  const pu = spec(mcu, 'weakPullUp');
  ctx.parts.push({
    id: 'Rpu',
    kind: 'R',
    role: 'I²C pull-ups on SDA and SCL (×2)',
    why: `Required: I²C lines are open-drain. The ESP32-S3 internal pull-up (${fmtR(pu.typ ?? pu.min ?? pu.max!)} typ) is weak, so fit external ones. Size them from bus capacitance and rise time (I²C specification, not yet in the database). Many GY-521 breakout boards already include them.`,
    ref: link(pu.ref, 'mcu'),
  });
  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: s.name, pin: 'SDA / SCL' });
  ctx.chain.push({ kind: 'i2c-bus', label: 'I²C', pullUpRail: adv.pullUpRail, shifter: adv.action === 'bidirectional-shifter', pullUpPartId: 'Rpu' });
  ctx.chain.push({ kind: 'mcu-pin', label: 'SDA / SCL (any free GPIOs, set in firmware)', fn: 'i2c' });

  // DLPF choice from the register-map table.
  const table = s.tables.dlpf;
  const band = ctx.o.imuBandHz;
  ctx.assumptions.push(`Motion bandwidth of interest ${band} Hz (default, editable).`);
  const rows = table.rows.map((r) => ({ cfg: r[0]!, aBw: r[1]!, aDelay: r[2]!, gBw: r[3]!, gDelay: r[4]!, gFs: r[5]! }));
  const chosen = rows.filter((r) => r.aBw >= band).sort((a, b) => a.aBw - b.aBw)[0] ?? rows[0];
  const tableRef = sLink(table.ref);
  ctx.checks.push({
    level: 'ok',
    text: `DLPF_CFG = ${chosen.cfg}: accel ${chosen.aBw} Hz (${chosen.aDelay} ms delay), gyro ${chosen.gBw} Hz (${chosen.gDelay} ms): the narrowest setting that still passes ${band} Hz.`,
    ref: tableRef,
  });
  const gyroRate = chosen.gFs * 1000;
  const targetRate = 4 * chosen.aBw;
  const div = Math.max(0, Math.floor(gyroRate / targetRate) - 1);
  const rate = gyroRate / (1 + div);
  ctx.assumptions.push('Output rate ≥ 4 × the DLPF bandwidth (design choice).');
  const rateNote = s.notes.find((n) => n.text.startsWith('Sample Rate'));
  ctx.firmware.push(
    `Write DLPF_CFG = ${chosen.cfg} to register 0x1A (CONFIG).`,
    `Write SMPLRT_DIV = ${div} to register 0x19: ${formatEng(gyroRate, 'Hz')} / (1 + ${div}) = ${formatEng(rate, 'Hz')}.`,
  );
  if (rateNote?.ref) ctx.checks.push({ level: 'info', text: `Sample rate = gyro output rate / (1 + SMPLRT_DIV) = ${formatEng(rate, 'Hz')}.`, ref: sLink(rateNote.ref) });

  const fs = 1000;
  const nd = num(spec(s, 'accelNoiseDensity'), 'typ');
  ctx.assumptions.push(
    'DLPF response simulated as a 2nd-order Butterworth at the table bandwidth: the register map gives bandwidth and delay only, so the curve is an approximation.',
    `Simulation: one accelerometer axis with slow motion, 0.05 g of 120 Hz motor vibration (assumed) and white noise from the datasheet ${nd * 1e6} µg/√Hz.`,
  );
  const dl = (bw: number) => butterworth('lowpass', 2, bw);
  const fw = butterworth('lowpass', 2, band);
  const sweepList: Simulation['sweep'] = [];
  for (const r of rows) {
    sweepList.push({ label: `DLPF_CFG ${r.cfg} (${r.aBw} Hz)`, params: { cfg: r.cfg, fw: 0 }, sections: dl(r.aBw) });
    sweepList.push({ label: `DLPF_CFG ${r.cfg} + firmware LP ${band} Hz`, params: { cfg: r.cfg, fw: 1 }, sections: [...dl(r.aBw), ...fw] });
  }
  return finish(ctx, {
    summary: `${rail} V supply and VLOGIC, I²C ${adv.action === 'direct' ? 'direct' : adv.action}, DLPF_CFG ${chosen.cfg}, ${formatEng(rate, 'Hz')} output rate.`,
    rail,
    simulation: {
      fs,
      duration: 4,
      unit: 'g',
      description: 'SYNTHETIC accelerometer axis: illustrative motion + assumed vibration + datasheet noise density.',
      build: imuBuild(fs, 4, nd),
      stages: [
        { id: 'dlpf', label: `On-chip DLPF ${chosen.aBw} Hz (approx.)`, sections: dl(chosen.aBw), onboard: true },
        { id: 'fw', label: `Firmware low-pass ${band} Hz`, sections: fw },
      ],
      sweep: sweepList,
      bandHz: band,
    },
  });
}

// ───────────────────────────── entry point ─────────────────────────────

const FLOWS: Record<string, (ctx: Ctx, rail: number) => Design> = {
  lm35,
  tmp36,
  'ntcle100e3-10k': ntc,
  'fsr-402': fsr,
  gp2y0a21yk0f: sharp,
  ad8232,
  'myoware-2': myoware,
  'mpu-6050': mpu6050,
};

export function design(sensor: Sensor, mcu: Mcu, options: Partial<DesignOptions> = {}): Design {
  const o = { ...DEFAULT_OPTIONS, ...options } as Required<DesignOptions>;
  const ctx: Ctx = { sensor, mcu, o, checks: [], parts: [], chain: [], assumptions: [], firmware: [] };
  if (sensor.verification.status === 'pending') {
    ctx.checks.push({ level: 'error', text: 'Datasheet not read yet: no design until its numbers are in the database.' });
    return blocked(ctx, 'Datasheet pending.');
  }
  const flow = FLOWS[sensor.id];
  if (!flow) {
    ctx.checks.push({ level: 'error', text: 'No design flow for this sensor yet.' });
    return blocked(ctx, 'Not supported yet.');
  }
  const rail = pickRail(sensor, mcu, o.rails, ctx.checks);
  if (rail === null) return blocked(ctx, 'No suitable supply rail.');
  return flow(ctx, rail);
}

export { TWO_PI };
