/**
 * design(): sensor + MCU + board rails → parts, wiring chain, checks and a
 * simulation of the filtering. Four flows cover the four output kinds:
 * analog voltage, resistive, biopotential (an analog voltage with on-board
 * filters) and I²C.
 */
import {
  analog,
  applyProcessor,
  boschSamplesTo,
  gaussian,
  rng,
  timeAxis,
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
  type Step,
} from '@sensorkit/engine';
import type { Mcu, Sensor } from '@sensorkit/sensor-db';
import {
  adcNodeChecks,
  adcRangePhrase,
  anyVal,
  chooseAdcRange,
  optSpec,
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
import { teach } from './teach';
import type { ChainElement, Check, Design, DesignOptions, Part, Simulation, SourceLink, Teach } from './types';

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
  bmeIir: 16,
  ds18b20Bits: 12,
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
  sim?: (k: number, hardware: SSection[], onboard: SSection[], pinTeach: Teach) => Simulation;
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
    text: others
      ? `ADC range ${best.setting} (0–${best.vMax} V, ±${formatEng(best.totalError, 'V')}) gives the smallest error referred to the sensor pin: ±${conv(best.inputReferredError)}. Others: ${others}.`
      : `ADC range 0–${best.vMax} V (${best.setting}), ±${formatEng(best.totalError, 'V')} total error: ±${conv(best.inputReferredError)} referred to the sensor pin.`,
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
  const rain = optSpec(mcu, 'adcSourceImpedanceMax');
  ctx.assumptions.push(
    rain
      ? `Divider source resistance kept as low as the sensor's load limit allows: ≤ 10 kΩ if possible, else 20 kΩ, else 50 kΩ (design choice inside the ${mcu.name}'s R_AIN limit of ${fmtR(anyVal(rain))}; the pin capacitor also supplies the sampling charge).`
      : `Divider source resistance kept as low as the sensor's load limit allows: ≤ 10 kΩ if possible, else 20 kΩ, else 50 kΩ (design choice: the ${mcu.name} datasheet gives no source-impedance limit; the pin capacitor supplies the sampling charge).`,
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
      formula: `k = \\frac{R_{2}}{R_{1} + R_{2}} = \\frac{${fmtR(d.r2)}}{${fmtR(d.r1)} + ${fmtR(d.r2)}} = ${d.ratio.toFixed(4)};  V_{pin,max} = k·${fmtV(prof.vMax)} = ${fmtV(d.vOutMax)} (1 % parts, worst case ${fmtV(d.vOutMaxWorstCase)})`,
      ref: best.ref,
    });
    ctx.parts.push({
      id: 'R2',
      kind: 'R',
      value: d.r2,
      unit: 'Ω',
      role: 'Divider, bottom',
      why: `Sets the ratio with R1. Source resistance seen by the pin: R1 ∥ R2 = ${fmtR(d.rThevenin)}.`,
      formula: `R_{th} = \\frac{R_{1}·R_{2}}{R_{1} + R_{2}} = ${fmtR(d.rThevenin)};  I = \\frac{V}{R_{1} + R_{2}} = ${formatEng(d.current, 'A')} at ${fmtV(prof.vMax)}`,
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
      formula: `I_{fault,max} = \\frac{V_{rail}}{R_{s}} = \\frac{${prof.rail} V}{1 kΩ} = ${formatEng(prof.rail / 1e3, 'A')}`,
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
    cutoff: { hz: cap.fc, targetHz: prof.fcTarget, ohms: rSource, minimum: false },
    unit: 'F',
    role: 'Anti-alias / reservoir capacitor at the ADC pin',
    why: `With the ${fmtR(rSource)} source it forms a first-order low-pass at ${fmtHz(cap.fc)}, and it holds the pin steady while the ADC samples.`,
    formula: `C = \\frac{1}{2π·R·f_{c}} = \\frac{1}{2π·${fmtR(rSource)}·${fmtHz(prof.fcTarget)}} = ${fmtC(cap.ideal)} → ${cap.clamped ? 'capped at' : 'E6'} ${fmtC(cap.c)} → f_{c} = ${fmtHz(cap.fc)}`,
  });
  ctx.chain.push({ kind: 'shunt-c', partId: 'Cf' });
  ctx.chain.push({ kind: 'mcu-pin', label: pin.label, fn: 'adc' });
  ctx.checks.push({
    level: 'info',
    text: `Use ${pin.label}.${mcu.adcPinAdvice ? ` ${mcu.adcPinAdvice.text}` : ''}`,
    ref: mcu.adcPinAdvice ? link(mcu.adcPinAdvice.ref, 'mcu') : pin.ref,
  });

  const hardware = [lowpass1(cap.fc)];
  const onboard = [...(prof.onboard?.sections.flatMap((s) => s.sections) ?? []), ...(prof.external?.flatMap((f) => f.sections) ?? [])];
  const fs = prof.sampleRateHz ?? o.sampleRateHz;
  ctx.checks.push(
    ...adcNodeChecks({ mcu, rSource, c: cap.c, sections: hardware, allSections: [...onboard, ...hardware], mainsHz: o.mainsHz, bandHz: prof.bandHz }),
  );
  ctx.checks.push(mainsAliasCheck(fs, o.mainsHz));
  const fsMax = spec(mcu, 'adcSampleRate');
  const bestRange = mcu.adcRanges.find((r) => r.setting === best.setting)!;
  ctx.firmware.push(
    `Read ${pin.label} with ${adcRangePhrase(mcu, bestRange)}${fsMax.max ? ` (ADC limit ${formatEng(fsMax.max, 'Hz')})` : ''}, sampling at ${fmtHz(fs)}.`,
  );
  if (k !== 1) ctx.firmware.push(`Divide the reading by k = ${k.toFixed(4)} to get the sensor voltage (measure R1 and R2 for best accuracy).`);

  return finish(ctx, {
    summary: `${prof.rail} V supply, ${best.divider ? `divider R1 = ${fmtR(best.divider.r1)}, R2 = ${fmtR(best.divider.r2)} (k = ${best.divider.ratio.toFixed(3)})` : 'no divider'}, C = ${fmtC(cap.c)} at the pin, ADC ${best.setting}.`,
    rail: prof.rail,
    adc: {
      setting: best.setting,
      vMax: best.vMax,
      totalError: best.totalError,
      ratio: k,
      inputReferredError: best.inputReferredError,
      pinHint: pin.label,
    },
    simulation: prof.sim?.(k, hardware, onboard, teach.pinRc('R_{th}', rSource, cap.c, cap.fc)),
  });
}

/** Temperature-style slow scenario helpers. */
const ramp = (t: number, t0: number, t1: number) => Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
const SLOW_SIM = { duration: 20, fcs: [0.5, 1, 2, 5, 10] };

/** Slow sensors are simulated at 250 Hz (above both mains frequencies' Nyquist) to keep the app responsive. */
export const SLOW_SIM_FS = 250;

function slowSim(
  ctx: Ctx,
  title: string,
  clean: (t: number) => number,
  hardware: SSection[],
  stageLabel: string,
  bandHz: number,
  pinTeach: Teach,
  scenario: string,
  extra: { fwFc?: number } = {},
): Simulation {
  const fwFc = extra.fwFc ?? 1;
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
      { id: 'hw', label: stageLabel, steps: [analog(hardware)], teach: pinTeach },
      {
        id: 'fw',
        label: `Firmware low-pass 2nd order, ${fmtHz(fwFc)}`,
        steps: [analog(butterworth('lowpass', 2, fwFc))],
        firmware: true,
        teach: teach.lowpass(fwFc, 2, 'firmware', `The signal changes slowly, so a low corner removes most of the ${ctx.o.mainsHz} Hz hum and broadband noise the pin RC leaves.`),
      },
    ],
    sweep: firmwareLowpassSweep(hardware, SLOW_SIM.fcs),
    bandHz,
    scenario,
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
    sim: (k, hw, _o, pt) =>
      slowSim(ctx, 'LM35 temperature ramp.', (t) => k * num(scale, 'typ') * (25 + 15 * ramp(t, 2, 14)), hw, 'RC at ADC pin', 1, pt,
        'The room warms from 25 °C to 40 °C over 12 s. The wires pick up mains hum and broadband noise on the way to the ADC.'),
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
    sim: (k, hw, _o, pt) =>
      slowSim(ctx, 'TMP36 temperature ramp.', (t) => k * (num(offset, 'typ') + num(scale, 'typ') * (25 + 15 * ramp(t, 2, 14))), hw, 'RC at ADC pin', 1, pt,
        'The room warms from 25 °C to 40 °C over 12 s. The wires pick up mains hum and broadband noise on the way to the ADC.'),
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
    sim: (k, hw, _o, pt) =>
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
        pt,
        `A target moves back and forth; the sensor only updates every ${(period * 1000).toFixed(1)} ms, so its output is a staircase. Mains hum and noise ride on top.`,
        { fwFc: 5 },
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
    sim: (_k, hw, _o, pinTeach) => {
      const notch = [notch2(mains, 5)];
      const sweepList: Simulation['sweep'] = [];
      for (const h of [0.5, 1, 2])
        for (const l of [25, 40, 100])
          for (const n of [0, 1])
            sweepList.push({
              label: `Butterworth HP ${h} Hz + LP ${l} Hz${n ? ` + ${mains} Hz notch` : ''}`,
              params: { hp: h, lp: l, notch: n },
              steps: [analog([...butterworth('highpass', 2, h), ...butterworth('lowpass', 2, l), ...hw, ...(n ? notch : [])])],
            });
      return {
        fs,
        duration: 6,
        unit: 'mV (input-referred)',
        description: 'SYNTHETIC ECG (Gaussian-bump model) + wander + mains + noise. Illustrative, not clinical.',
        build: ecgBuild(fs, 6, mains),
        stages: [
          { id: 'hp', label: external[0].label, steps: [analog(external[0].sections)], teach: teach.highpass(hpFc, 'Electrodes add a DC offset of up to ±300 mV and breathing moves the baseline slowly; the high-pass removes both so the heartbeat stays centred.') },
          { id: 'lp', label: external[1].label, steps: [analog(external[1].sections)], teach: teach.sallenKey(lpFc, lpQ, gain) },
          { id: 'pin', label: 'RC at ADC pin', steps: [analog(hw)], teach: pinTeach },
          { id: 'notch', label: `Firmware ${mains} Hz notch (Q = 5)`, steps: [analog(notch)], firmware: true, teach: teach.notch(mains, 5, 'firmware') },
        ],
        sweep: sweepList,
        bandHz: lp,
        scenario: `A synthetic heartbeat (P, QRS, T waves) with slow baseline wander from breathing, ${mains} Hz mains hum and muscle noise, as seen at the electrodes.`,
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
      : (_k, hw, _o, pinTeach) => {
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
                    steps: [analog([...butterworth('highpass', ho, h), ...butterworth('lowpass', 2, l), ...hw, ...(n ? notch : [])])],
                  });
          return {
            fs,
            duration: 4,
            unit: 'mV (input-referred)',
            description: 'SYNTHETIC EMG (band-limited noise bursts) + wander + mains + noise. Illustrative only.',
            build: emgBuild(fs, 4, mains),
            stages: [
              { id: onboard[0].id, label: onboard[0].label, steps: [analog(onboard[0].sections)], onboard: true, teach: teach.highpass(hpC, 'On the MyoWare board: removes motion artefacts and electrode drift below the EMG band.') },
              { id: onboard[1].id, label: onboard[1].label, steps: [analog(onboard[1].sections)], onboard: true, teach: teach.lowpass(lpC, 1, 'hardware', 'On the MyoWare board: limits the band to where muscle activity has energy.') },
              { id: 'pin', label: 'RC at ADC pin', steps: [analog(hw)], teach: pinTeach },
              { id: 'notch', label: `Firmware ${mains} Hz notch (Q = 5)`, steps: [analog(notch)], firmware: true, teach: teach.notch(mains, 5, 'firmware') },
            ],
            sweep: list,
            bandHz: lpC,
            scenario: `Synthetic muscle bursts (band-limited noise, ${hpC}–${lpC} Hz) with slow electrode drift, ${mains} Hz hum and amplifier noise.`,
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
  sim: (v: (x: number) => number, hardware: SSection[], pinTeach: Teach) => Simulation;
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
  ctx.checks.push(
    r.ratiometric
      ? {
          level: 'ok',
          text: `The ${mcu.name} ADC measures 0–VDDA, and the divider runs from the same ${prof.rail} V rail: rail changes cancel out (ratiometric reading).`,
          ref: link(r.ref, 'mcu'),
        }
      : {
          level: 'warn',
          text: `The ${mcu.name} ADC ranges are fixed voltages, not fractions of the ${prof.rail} V rail, so a 1 % rail change moves the reading by 1 %. Measure the rail on a spare ADC pin or calibrate on the board.`,
          ref: link(r.ref, 'mcu'),
        },
  );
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
    formula: `V = ${prof.rail} V · ${best.top ? '\\frac{R_{f}}{R_{f} + R_{s}}' : '\\frac{R_{s}}{R_{f} + R_{s}}'}  (R_{f} chosen to minimise the worst-case error over the range)`,
    ref: link(r.ref, 'mcu'),
  });
  ctx.chain.push({ kind: 'resistive-divider', sensorLabel: prof.sensorLabel, fixedPartId: 'Rf', sensorOnTop: best.top });
  const cap = nodeCapacitor(best.rthMax, prof.fcTarget);
  ctx.assumptions.push(prof.fcWhy);
  ctx.parts.push({
    id: 'Cf',
    kind: 'C',
    value: cap.c,
    cutoff: { hz: cap.fc, targetHz: prof.fcTarget, ohms: best.rthMax, minimum: true },
    unit: 'F',
    role: 'Anti-alias / reservoir capacitor at the ADC pin',
    why: `Low-pass with the divider's source resistance (at most ${fmtR(best.rthMax)}): corner ≥ ${fmtHz(cap.fc)} across the range.`,
    formula: `C = \\frac{1}{2π·R_{th,max}·f_{c}} = \\frac{1}{2π·${fmtR(best.rthMax)}·${fmtHz(prof.fcTarget)}} = ${fmtC(cap.ideal)} → ${cap.clamped ? 'capped at' : 'E6'} ${fmtC(cap.c)}`,
  });
  ctx.chain.push({ kind: 'shunt-c', partId: 'Cf' });
  ctx.chain.push({ kind: 'mcu-pin', label: pin.label, fn: 'adc' });
  const hardware = [lowpass1(cap.fc)];
  ctx.checks.push(...adcNodeChecks({ mcu, rSource: best.rthMax, c: cap.c, sections: hardware, mainsHz: o.mainsHz, bandHz: 1 }));
  ctx.checks.push(mainsAliasCheck(o.sampleRateHz, o.mainsHz));
  ctx.firmware.push(`Read ${pin.label} with ${adcRangePhrase(mcu, r)}, then solve the divider equation for the sensor resistance.`);
  const rf = best.rf;
  const top = best.top;
  return finish(ctx, {
    summary: `${prof.rail} V divider with R_f = ${fmtR(rf)}, C = ${fmtC(cap.c)} at the pin, ADC ${r.setting}.`,
    rail: prof.rail,
    adc: { setting: r.setting, vMax: r.vMax, totalError: r.totalError, ratio: 1, inputReferredError: r.totalError, pinHint: pin.label },
    simulation: prof.sim((x) => dividerOut(prof.rail, prof.rOf(x), rf, top), hardware, teach.pinRc('R_{th,max}', best.rthMax, cap.c, cap.fc)),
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
    sim: (v, hw, pt) => {
      ctx.assumptions.push(`Simulation: step 25 → 60 °C at 2 s, following the datasheet thermal time constant τ = ${tau} s.`);
      return slowSim(ctx, `NTC step response (τ = ${tau} s).`, (t) => v(t < 2 ? 25 : 25 + 35 * (1 - Math.exp(-(t - 2) / tau))), hw, 'RC at ADC pin', 1, pt,
        `The thermistor is dropped into hot water at 2 s: its reading rises towards 60 °C with the datasheet time constant τ = ${tau} s. Mains hum and noise ride on the divider output.`);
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
    sim: (v, hw, pt) => {
      ctx.assumptions.push('Simulation: one press from the light to the hard end of the range, 1.5 s to 3.5 s (illustrative).');
      const press = (t: number) => {
        const a = ramp(t, 1.5, 1.8) * (1 - ramp(t, 3.2, 3.5));
        return Math.exp(Math.log(rMax) + a * (Math.log(rMin) - Math.log(rMax)));
      };
      return slowSim(ctx, 'FSR press.', (t) => v(press(t)), hw, 'RC at ADC pin', 3, pt,
        'A finger presses the pad from 1.5 s to 3.5 s. Mains hum and noise ride on the divider output.', { fwFc: 5 });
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
    text: `I²C levels: ${adv.note} Sensor V_IH = 0.7·VLOGIC = ${(0.7 * rail).toFixed(2)} V; ${mcu.name} V_IH = ${num(spec(mcu, 'vihFraction'), 'min')}·VDD = ${(num(spec(mcu, 'vihFraction'), 'min') * mcuRail).toFixed(2)} V.`,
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
    why: `Required: I²C lines are open-drain. The ${mcu.name} internal pull-up (${fmtR(pu.typ ?? pu.min ?? pu.max!)} typ) is weak, so fit external ones. Size them from bus capacitance and rise time (I²C specification, not yet in the database). Many GY-521 breakout boards already include them.`,
    ref: link(pu.ref, 'mcu'),
  });
  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: s.name, pin: 'SDA / SCL' });
  ctx.chain.push({ kind: 'i2c-bus', label: 'I²C', pullUpRail: adv.pullUpRail, shifter: adv.action === 'bidirectional-shifter', pullUpPartId: 'Rpu' });
  ctx.chain.push({ kind: 'mcu-pin', label: i2cPinLabel(mcu), fn: 'i2c' });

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
    sweepList.push({ label: `DLPF_CFG ${r.cfg} (${r.aBw} Hz)`, params: { cfg: r.cfg, fw: 0 }, steps: [analog(dl(r.aBw))] });
    sweepList.push({ label: `DLPF_CFG ${r.cfg} + firmware LP ${band} Hz`, params: { cfg: r.cfg, fw: 1 }, steps: [analog([...dl(r.aBw), ...fw])] });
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
        {
          id: 'dlpf',
          label: `On-chip DLPF ${chosen.aBw} Hz (approx.)`,
          steps: [analog(dl(chosen.aBw))],
          onboard: true,
          teach: { ...teach.lowpass(chosen.aBw, 2, 'hardware', 'The MPU-6050 filters inside the chip before you read it (register CONFIG, DLPF_CFG).'), why: `Set by DLPF_CFG = ${chosen.cfg}: ${chosen.aBw} Hz bandwidth at the cost of ${chosen.aDelay} ms delay. The register map gives only bandwidth and delay, so the curve here is a 2nd-order approximation.` },
        },
        { id: 'fw', label: `Firmware low-pass ${band} Hz`, steps: [analog(fw)], firmware: true, teach: teach.lowpass(band, 2, 'firmware', `Keeps only the motion band of interest (${band} Hz) and removes the motor vibration the DLPF still lets through.`) },
      ],
      sweep: sweepList,
      bandHz: band,
      scenario: 'One accelerometer axis: slow hand motion, plus vibration from a motor at 120 Hz and the sensor’s own white noise from its datasheet noise density.',
    },
  });
}

// ───────────────────────────── digital buses shared by the new sensors ─────────────────────────────

/** Highest voltage an MCU digital input may see: FT (5 V tolerant) pins where the MCU has them, else the general pin limit. */
function digitalPinMax(mcu: Mcu): { v: number; ref: SourceLink; ft: boolean } {
  const ft = optSpec(mcu, 'ftPinVoltageMax');
  if (ft) return { v: num(ft, 'max'), ref: link(ft.ref, 'mcu'), ft: true };
  const a = spec(mcu, 'pinVoltageAbsMax');
  return { v: num(a, 'max'), ref: link(a.ref, 'mcu'), ft: false };
}

function i2cPinLabel(mcu: Mcu) {
  const p = mcu.digitalPins.i2c;
  return p ? `SDA ${p.sda} / SCL ${p.scl}` : 'SDA / SCL (I²C pins, set in firmware)';
}

function mcuVih(mcu: Mcu) {
  const f = spec(mcu, 'vihFraction');
  const vdd = num(spec(mcu, 'supplyVoltage'), 'typ');
  return { v: num(f, 'min') * vdd, frac: num(f, 'min'), vdd, ref: link(f.ref, 'mcu') };
}

/** Pull-up line items for an I²C bus whose high level is `busV`, checked against both ends. */
function i2cBusChecks(ctx: Ctx, busV: number, sensorVih: { v: number; text: string; ref?: SourceLink }) {
  const { mcu } = ctx;
  const vih = mcuVih(mcu);
  const pin = digitalPinMax(mcu);
  ctx.checks.push({
    level: busV >= vih.v ? 'ok' : 'error',
    text: `Bus high level ${fmtV(busV)} ≥ ${mcu.name} V_IH = ${vih.frac}·VDD = ${fmtV(vih.v)}.`,
    ref: vih.ref,
  });
  ctx.checks.push({
    level: busV >= sensorVih.v ? 'ok' : 'error',
    text: `Bus high level ${fmtV(busV)} ≥ sensor V_IH = ${sensorVih.text} = ${fmtV(sensorVih.v)}.`,
    ref: sensorVih.ref,
  });
  ctx.checks.push({
    level: busV <= pin.v ? 'ok' : 'error',
    text:
      busV <= pin.v
        ? `Bus high level ${fmtV(busV)} is within the ${mcu.name} ${pin.ft ? '5 V-tolerant (FT) pin' : 'pin'} limit of ${fmtV(pin.v)}.`
        : `Bus high level ${fmtV(busV)} exceeds the ${mcu.name} pin limit of ${fmtV(pin.v)}: pull up to 3.3 V or add a level shifter.`,
    ref: pin.ref,
  });
}

function slowNoiseBuild(fs: number, duration: number, clean: (t: number) => number, white: number, spikes?: { rate: number; amp: (u: number) => number; seed: number }) {
  return () => {
    const t = timeAxis(fs, duration);
    const c = t.map(clean);
    const g = gaussian(rng(spikes?.seed ?? 21));
    const u = rng((spikes?.seed ?? 21) + 1);
    const noisy = c.map((v) => {
      let x = v + white * g();
      if (spikes && u() < spikes.rate / fs) x += spikes.amp(u());
      return x;
    });
    return { clean: c, noisy };
  };
}

// ───────────────────────────── BME280 (I²C, on-chip IIR) ─────────────────────────────

function bme280(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const vihF = num(spec(s, 'vihFraction'), 'min');
  const c = ctx.o.bmeIir;
  const odr = num(spec(s, 'indoorNavOdr'), 'typ');
  const iirNote = s.notes.find((n) => n.text.startsWith('IIR filter'))!;
  const addrNote = s.notes.find((n) => n.text.startsWith('I²C address'))!;
  const nyq = s.notes.find((n) => n.text.startsWith('The sensor samples'))!;
  const table = s.tables.iir;
  const samples75 = table.rows.find((r) => r[0] === c)?.[1] ?? boschSamplesTo(0.75, c);
  ctx.checks.push({
    level: rail <= num(spec(s, 'supplyVoltage'), 'max') ? 'ok' : 'error',
    text: `VDD and VDDIO from the ${rail} V rail: inside ${num(spec(s, 'supplyVoltage'), 'min')}–${num(spec(s, 'supplyVoltage'), 'max')} V; absolute maximum ${num(spec(s, 'supplyVoltageAbsMax'), 'max')} V, so never 5 V.`,
    ref: sLink(spec(s, 'supplyVoltageAbsMax').ref),
  });
  i2cBusChecks(ctx, rail, { v: vihF * rail, text: `${vihF}·VDDIO`, ref: sLink(spec(s, 'vihFraction').ref) });
  ctx.checks.push({ level: 'info', text: addrNote.text, ref: sLink(addrNote.ref!) });
  ctx.checks.push({
    level: 'ok',
    text: `IIR coefficient ${c}${c === 1 ? ' (off)' : ''}: ${samples75} sample${samples75 > 1 ? 's' : ''} to reach 75 % of a step, ${(samples75 / odr).toFixed(2)} s at ${odr} Hz.`,
    ref: sLink(table.ref),
  });
  ctx.checks.push({ level: 'info', text: nyq.text, ref: sLink(nyq.ref!) });
  const pu = spec(ctx.mcu, 'weakPullUp');
  ctx.parts.push({
    id: 'Rpu',
    kind: 'R',
    value: 10e3,
    unit: 'Ω',
    role: 'I²C pull-ups on SDA and SCL (×2), to the sensor rail',
    why: `I²C lines are open-drain. The ${ctx.mcu.name} internal pull-up (${fmtR(anyVal(pu))} typ) is too weak for a reliable bus. 10 kΩ is what most BME280 breakouts already fit (design choice: skip these if yours has them). Pull up to ${rail} V, never above VDDIO + 0.3 V.`,
    ref: link(pu.ref, 'mcu'),
  });
  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: s.name, pin: 'SDA / SCL' });
  ctx.chain.push({ kind: 'i2c-bus', label: 'I²C', pullUpRail: rail, shifter: false, pullUpPartId: 'Rpu' });
  ctx.chain.push({ kind: 'mcu-pin', label: i2cPinLabel(ctx.mcu), fn: 'i2c' });
  ctx.firmware.push(
    `Normal mode, pressure oversampling ×16, IIR coefficient ${c}, ${odr} Hz output (the datasheet's indoor-navigation settings, Table 9).`,
    'Read the factory trimming parameters once, then convert raw readings with the datasheet compensation formulas.',
  );
  const noise = num(spec(s, 'pressureNoiseUnfiltered'), 'typ');
  ctx.assumptions.push(
    `Simulation: the sensor is lifted 1 m (−12 Pa, from the datasheet's 0.2 Pa ↔ 1.7 cm) and put back; ${noise} Pa rms reading noise (datasheet, filter off) and two door slams (+25 Pa, assumed).`,
    `IIR coefficient ${c} (editable on this page); the datasheet's indoor-navigation setting is 16.`,
  );
  const fs = 100;
  const dur = 24;
  const slam = (t: number, t0: number) => (t >= t0 ? 25 * Math.exp(-(t - t0) / 0.25) : 0);
  const lift = (t: number) => -12 * (ramp(t, 6, 9) - ramp(t, 15, 18));
  const iir = (cc: number): Step => ({ kind: 'bosch-iir', coefficient: cc, rateHz: odr });
  const sweepList: Simulation['sweep'] = [];
  for (const cc of [1, 2, 4, 8, 16])
    for (const m of [0, 5]) sweepList.push({ label: `IIR ${cc === 1 ? 'off' : cc}${m ? ` + median of ${m}` : ''}`, params: { c: cc, median: m }, steps: [iir(cc), ...(m ? [{ kind: 'median' as const, window: m * (fs / odr) }] : [])] });
  return finish(ctx, {
    summary: `${rail} V supply, I²C at 0x76, IIR coefficient ${c}, ${odr} Hz output rate.`,
    rail,
    simulation: {
      fs,
      duration: dur,
      unit: 'Pa (change)',
      description: 'SYNTHETIC pressure: a 1 m lift and two door slams, with the datasheet reading noise. Illustrative.',
      build: () => {
        const t = timeAxis(fs, dur);
        const clean = t.map(lift);
        const g = gaussian(rng(31));
        const raw = t.map((ti) => lift(ti) + slam(ti, 3) + slam(ti, 12) + noise * g());
        // The sensor samples at its own rate: the host sees each reading held.
        const noisy = applyProcessor({ kind: 'hold', rateHz: odr }, raw, fs);
        return { clean, noisy };
      },
      stages: [
        {
          id: 'iir',
          label: `On-chip IIR, coefficient ${c}`,
          steps: [iir(c)],
          onboard: true,
          teach: teach.boschIir(c, odr, samples75),
        },
        {
          id: 'median',
          label: 'Firmware median of 5 readings',
          steps: [{ kind: 'median', window: 5 * (fs / odr) }],
          firmware: true,
          teach: teach.median(5, 'A door slam lasts a few readings, so a short median removes most of it while a real height change passes.'),
        },
      ],
      sweep: sweepList,
      bandHz: num(spec(s, 'indoorNavBandwidth'), 'typ'),
      scenario: `You carry the sensor up 1 m (pressure falls 12 Pa) and back down. Two doors slam (short pressure spikes) and every reading has ${noise} Pa of noise. The sensor updates ${odr} times per second.`,
      maxLagSec: 1.5,
    },
  });
}

// ───────────────────────────── SGP30 breakout (I²C, 1 Hz) ─────────────────────────────

function sgp30(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const pu = spec(s, 'boardPullUp');
  const interval = num(spec(s, 'measurementInterval'), 'typ');
  const warm = s.notes.find((n) => n.text.startsWith('For the first 15 s'))!;
  const base = s.notes.find((n) => n.text.startsWith('Save the baseline'))!;
  const puNote = s.notes.find((n) => n.text.startsWith("The breakout's"))!;
  const pin = digitalPinMax(ctx.mcu);
  ctx.checks.push({
    level: 'ok',
    text: `Power Vin from ${rail} V: the on-board regulator makes the chip's 1.8 V (chip limit ${num(spec(s, 'chipSupplyAbsMax'), 'max')} V, so never feed a bare SGP30 from 3.3 V).`,
    ref: sLink(spec(s, 'supplyVoltage').ref),
  });
  ctx.checks.push({
    level: rail <= pin.v ? 'ok' : 'error',
    text:
      rail <= pin.v
        ? `The board's ${fmtR(anyVal(pu))} pull-ups go to Vin, so the bus idles at ${rail} V: within the ${ctx.mcu.name} limit of ${fmtV(pin.v)}.${ctx.mcu.digitalPins.i2c?.fiveVoltTolerant ? ` Its I²C pins ${ctx.mcu.digitalPins.i2c.scl} and ${ctx.mcu.digitalPins.i2c.sda} are 5 V tolerant (FT), so Vin = 5 V would also be safe.` : ''}`
        : `With Vin = ${rail} V the board pulls SDA/SCL to ${rail} V, above the ${ctx.mcu.name} pin limit of ${fmtV(pin.v)}. Power Vin from 3.3 V.`,
    ref: sLink(puNote.ref!),
  });
  const vih = mcuVih(ctx.mcu);
  ctx.checks.push({ level: rail >= vih.v ? 'ok' : 'error', text: `Bus high ${fmtV(rail)} ≥ ${ctx.mcu.name} V_IH = ${fmtV(vih.v)}.`, ref: vih.ref });
  ctx.checks.push({ level: 'info', text: `I²C address 0x58 (fixed), up to ${formatEng(num(spec(s, 'i2cClock'), 'max'), 'Hz')} clock.`, ref: sLink(spec(s, 'i2cClock').ref) });
  ctx.checks.push({ level: 'info', text: `Supply current about ${formatEng(num(spec(s, 'supplyCurrent'), 'typ'), 'A')} while measuring: budget it on the rail.`, ref: sLink(spec(s, 'supplyCurrent').ref) });
  ctx.parts.push({ id: 'Rpu', kind: 'R', value: anyVal(pu), unit: 'Ω', role: 'I²C pull-ups on the breakout (to Vin)', why: 'Already on the Adafruit board: no external pull-ups needed. They set the bus high level to Vin.', ref: sLink(pu.ref) });
  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: 'SGP30 breakout', pin: 'SDA / SCL' });
  ctx.chain.push({ kind: 'i2c-bus', label: 'I²C', pullUpRail: rail, shifter: false, pullUpPartId: 'Rpu' });
  ctx.chain.push({ kind: 'mcu-pin', label: i2cPinLabel(ctx.mcu), fn: 'i2c' });
  ctx.firmware.push(
    'Send sgp30_iaq_init once, then sgp30_measure_iaq every 1 s (the baseline algorithm needs the steady rhythm).',
    `${warm.text} Discard these readings.`,
    `${base.text} Saving it hourly is a design choice.`,
  );
  ctx.assumptions.push('Simulation: cooking raises TVOC from 50 to 600 ppb at 30 s and it clears from 70 s; 15 ppb rms reading noise and occasional spikes (assumed, illustrative).');
  const fs = 4;
  const dur = 150;
  const clean = (t: number) => 50 + 550 * (t < 30 ? 0 : 1 - Math.exp(-(t - 30) / 10)) * (t < 70 ? 1 : Math.exp(-(t - 70) / 25));
  const sweepList: Simulation['sweep'] = [];
  for (const m of [0, 3, 5])
    for (const fc of [0, 0.02, 0.05, 0.1])
      sweepList.push({
        label: `${m ? `median of ${m}` : 'no median'}${fc ? ` + LP ${fc} Hz` : ''}`,
        params: { median: m, fc },
        steps: [...(m ? [{ kind: 'median' as const, window: m * fs * interval }] : []), ...(fc ? [analog(butterworth('lowpass', 1, fc))] : [])],
      });
  return finish(ctx, {
    summary: `Breakout on ${rail} V, I²C at 0x58, one reading per second.`,
    rail,
    simulation: {
      fs,
      duration: dur,
      unit: 'ppb TVOC',
      description: 'SYNTHETIC indoor-air event: illustrative TVOC rise and decay with reading noise.',
      build: () => {
        const b = slowNoiseBuild(fs, dur, clean, 15, { rate: 0.05, amp: (u) => 120 + 200 * u, seed: 41 })();
        return { clean: b.clean, noisy: applyProcessor({ kind: 'hold', rateHz: 1 / interval }, b.noisy, fs) };
      },
      stages: [
        { id: 'median', label: 'Firmware median of 3 readings', steps: [{ kind: 'median', window: 3 * fs * interval }], firmware: true, teach: teach.median(3, 'Gas readings jump when a draught or a spray passes the sensor for a second.') },
        { id: 'lp', label: 'Firmware low-pass 0.05 Hz', steps: [analog(butterworth('lowpass', 1, 0.05))], firmware: true, teach: teach.lowpass(0.05, 1, 'firmware', 'Indoor air changes over minutes, so a very low corner averages away reading noise. A 0.05 Hz corner means a time constant of about 3 s.') },
      ],
      sweep: sweepList,
      bandHz: 0.05,
      scenario: 'Someone starts cooking at 30 s: TVOC climbs from 50 to about 600 ppb, then the room airs out from 70 s. The sensor gives one reading per second, with noise and the odd spike.',
      maxLagSec: 6,
    },
  });
}

// ───────────────────────────── DS18B20 (1-Wire, quantised) ─────────────────────────────

function ds18b20(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const rc = s.referenceCircuits[0];
  const rpu = rc.components.find((x) => x.ref === 'Rpu')!;
  const bits = ctx.o.ds18b20Bits;
  const res = s.tables.resolution;
  const row = res.rows.find((r) => r[0] === bits)!;
  const step = row[1]!;
  const tconv = row[2]! / 1000;
  const vih = num(spec(s, 'vihLocal'), 'min');
  const pin = digitalPinMax(ctx.mcu);
  const mv = mcuVih(ctx.mcu);
  ctx.checks.push({ level: rail >= vih ? 'ok' : 'error', text: `DQ high level ${fmtV(rail)} ≥ sensor V_IH ${fmtV(vih)} (local power).`, ref: sLink(spec(s, 'vihLocal').ref) });
  ctx.checks.push({ level: rail >= mv.v ? 'ok' : 'error', text: `DQ high level ${fmtV(rail)} ≥ ${ctx.mcu.name} V_IH = ${fmtV(mv.v)}.`, ref: mv.ref });
  ctx.checks.push({
    level: rail <= pin.v ? 'ok' : 'error',
    text: rail <= pin.v ? `Pull-up to ${rail} V keeps DQ within the ${ctx.mcu.name} pin limit of ${fmtV(pin.v)}.` : `A pull-up to ${rail} V would exceed the ${ctx.mcu.name} pin limit of ${fmtV(pin.v)}.`,
    ref: pin.ref,
  });
  ctx.checks.push({
    level: 'ok',
    text: `${bits}-bit resolution: steps of ${step} °C, one conversion every ${formatEng(tconv, 's')} at most. Accuracy ±${num(spec(s, 'accuracy'), 'max')} °C from −10 to +85 °C.`,
    ref: sLink(res.ref),
  });
  ctx.parts.push({
    id: 'Rpu',
    kind: 'R',
    value: rpu.value,
    unit: 'Ω',
    role: `1-Wire pull-up, DQ to ${rail} V`,
    why: 'DQ is open-drain: the sensor and the MCU only pull it low. The datasheet circuit uses 4.7 kΩ to the supply.',
    formula: `I_{low} = \\frac{V_{PU}}{R_{PU}} = \\frac{${rail} V}{${fmtR(rpu.value)}} = ${formatEng(rail / rpu.value, 'A')}  (≤ 4 mA sink)`,
    ref: sLink(rc.ref),
  });
  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: s.name, pin: 'DQ' });
  ctx.chain.push({ kind: 'onewire-bus', pullUpPartId: 'Rpu', rail });
  ctx.chain.push({ kind: 'mcu-pin', label: 'Any GPIO (open-drain mode)', fn: 'onewire' });
  ctx.firmware.push(
    `Set the configuration register to ${bits}-bit resolution.`,
    `Send Convert T (44h), wait ${formatEng(tconv, 's')}, then read the scratchpad (temperature in steps of ${step} °C).`,
    'Several sensors can share DQ: address each by its 64-bit ROM code.',
  );
  ctx.assumptions.push('Simulation: the probe goes from 22 °C air into 30 °C water at 5 s, settling with a 3 s time constant (assumed: the datasheet gives no thermal time constant); 0.15 °C rms fluctuation from convection in the water (assumed).');
  const fs = 20;
  const dur = 30;
  const conv = (b: number): Step[] => {
    const r = res.rows.find((x) => x[0] === b)!;
    return [{ kind: 'hold', rateHz: 1000 / r[2]! }, { kind: 'quantize', step: r[1]! }];
  };
  const sweepList: Simulation['sweep'] = [];
  for (const b of [9, 10, 11, 12])
    for (const fc of [0, 0.2])
      sweepList.push({ label: `${b}-bit${fc ? ` + firmware LP ${fc} Hz` : ''}`, params: { bits: b, fc }, steps: [...conv(b), ...(fc ? [analog(butterworth('lowpass', 1, fc))] : [])] });
  return finish(ctx, {
    summary: `${rail} V supply, 4.7 kΩ pull-up on DQ, ${bits}-bit (${step} °C) every ${formatEng(tconv, 's')}.`,
    rail,
    simulation: {
      fs,
      duration: dur,
      unit: '°C',
      description: 'SYNTHETIC probe step from air into water; quantisation and update rate from the datasheet.',
      build: slowNoiseBuild(fs, dur, (t) => (t < 5 ? 22 : 30 - 8 * Math.exp(-(t - 5) / 3)), 0.15),
      stages: [
        { id: 'conv', label: `${bits}-bit conversion every ${formatEng(tconv, 's')}`, steps: conv(bits), onboard: true, teach: { ...teach.quantize(step, '°C', bits), why: `The DS18B20 rounds each conversion to ${step} °C and needs ${formatEng(tconv, 's')} per conversion at ${bits} bits: finer steps cost slower updates (9-bit: 0.5 °C in 94 ms; 12-bit: 0.0625 °C in 750 ms).` } },
        { id: 'lp', label: 'Firmware low-pass 0.2 Hz', steps: [analog(butterworth('lowpass', 1, 0.2))], firmware: true, teach: teach.lowpass(0.2, 1, 'firmware', 'Smooths the staircase between updates; useful at 9–10 bits where the steps are coarse.') },
      ],
      sweep: sweepList,
      bandHz: 0.2,
      scenario: 'The probe moves from 22 °C air into 30 °C water at 5 s and settles over a few seconds. The sensor converts at a fixed rate and rounds to its resolution step.',
      maxLagSec: 2,
    },
  });
}

// ───────────────────────────── HC-SR04 (trigger / echo pulse) ─────────────────────────────

function echoDivider(vEcho: number, vMin: number, vMax: number) {
  let best: { r1: number; r2: number; k: number } | null = null;
  const target = (vMin + vMax) / 2 / vEcho;
  for (const r1 of seriesValues('E24', 1e3, 10e3))
    for (const r2 of seriesValues('E24', 1e3, 22e3)) {
      const k = r2 / (r1 + r2);
      const lo = (vEcho * r2 * 0.99) / (r2 * 0.99 + r1 * 1.01);
      const hi = (vEcho * r2 * 1.01) / (r2 * 1.01 + r1 * 0.99);
      if (lo < vMin || hi > vMax) continue;
      if (!best || Math.abs(k - target) < Math.abs(best.k - target) - 1e-9 || (Math.abs(k - target) < Math.abs(best.k - target) + 1e-9 && r1 + r2 < best.r1 + best.r2))
        best = { r1, r2, k };
    }
  return best;
}

function hcsr04(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const vEcho = num(spec(s, 'echoHighLevel'), 'typ');
  const pin = digitalPinMax(ctx.mcu);
  const mv = mcuVih(ctx.mcu);
  const echoRef = sLink(spec(s, 'echoHighLevel').ref);
  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: 'HC-SR04', pin: 'TRIG / ECHO' });
  let k = 1;
  // Straight connection only to a named timer pin that is itself 5 V tolerant: on many MCUs only some pins are.
  const cap = ctx.mcu.digitalPins.timerCapture;
  const direct = vEcho <= pin.v && !!cap?.fiveVoltTolerant;
  if (direct) {
    ctx.checks.push({
      level: 'ok',
      text: `ECHO swings to ${fmtV(vEcho)}; ${cap!.pin} (${cap!.fn}) is a 5 V tolerant FT pin rated to ${fmtV(pin.v)}, so ECHO can go straight to it, in digital mode with its pull-up and pull-down off. No divider. Do not use an analog-capable TTa pin (PA0–PA7, PB0, PB1): those are 3.3 V only.`,
      ref: link(cap!.ref, 'mcu'),
    });
    ctx.chain.push({ kind: 'pulse-io' });
  } else {
    const d = echoDivider(vEcho, mv.v * 1.15, pin.v * 0.95);
    if (!d) {
      ctx.checks.push({ level: 'error', text: 'No E24 divider puts ECHO between the MCU V_IH and its pin limit.' });
      return blocked(ctx, 'No echo divider fits.');
    }
    k = d.k;
    const formula = `V_{pin} = V_{ECHO}·\\frac{R_{2}}{R_{1} + R_{2}} = ${fmtV(vEcho)}·\\frac{${fmtR(d.r2)}}{${fmtR(d.r1)} + ${fmtR(d.r2)}} = ${fmtV(vEcho * d.k)}`;
    ctx.parts.push(
      { id: 'R1', kind: 'R', value: d.r1, unit: 'Ω', role: 'Echo divider, top (ECHO to pin)', why: `ECHO swings to ${fmtV(vEcho)} but the ${ctx.mcu.name} pin allows ${fmtV(pin.v)}: the divider brings it down.`, formula, ref: echoRef },
      { id: 'R2', kind: 'R', value: d.r2, unit: 'Ω', role: 'Echo divider, bottom (pin to GND)', why: `Keeps the high level above the ${ctx.mcu.name} V_IH (${fmtV(mv.v)}) with 15 % margin, and below ${fmtV(pin.v * 0.95)} with 1 % parts.`, formula, ref: mv.ref },
    );
    ctx.chain.push({ kind: 'pulse-io', echoR1PartId: 'R1', echoR2PartId: 'R2' });
    ctx.checks.push({ level: 'ok', text: `Echo divider: ${fmtV(vEcho)} → ${fmtV(vEcho * d.k)} at the pin (limit ${fmtV(pin.v)}, V_IH ${fmtV(mv.v)}).`, ref: pin.ref });
  }
  ctx.chain.push({ kind: 'mcu-pin', label: cap ? `TRIG: any GPIO out · ECHO: ${cap.pin} (${cap.fn})` : 'TRIG: any GPIO out · ECHO: timer input', fn: 'gpio' });
  ctx.checks.push({ level: 'warn', text: `The source gives no TRIG input threshold: check that the ${ctx.mcu.name}'s ${num(spec(ctx.mcu, 'supplyVoltage'), 'typ')} V output triggers your module.` });
  const echoNote = s.notes.find((n) => n.text.startsWith('Echoes'))!;
  ctx.checks.push({ level: 'info', text: echoNote.text, ref: sLink(echoNote.ref!) });
  const rate = 20;
  ctx.assumptions.push(`One ping every 50 ms (${rate} Hz): leaves 38 ms after the longest 4 m echo for stray echoes to die out (design choice).`);
  ctx.firmware.push(
    `Pulse TRIG high for ${formatEng(num(spec(s, 'triggerPulse'), 'typ'), 's')}.`,
    `Measure the ECHO high time with a timer input capture${cap ? ` on ${cap.pin} (${cap.fn})` : ''}. Distance in cm is the high time divided by 58 µs.`,
    `Ping at ${rate} Hz at most; run a median of 5 readings to reject stray echoes.`,
  );
  ctx.assumptions.push('Simulation: an object moves between 0.5 m and 1.5 m; 5 mm timing jitter, 0.3 cm resolution, 6 % of pings catch a stray short echo and 2 % see nothing (assumed).');
  const fs = rate;
  const dur = 20;
  const sweepList: Simulation['sweep'] = [];
  for (const m of [1, 3, 5, 7])
    for (const fc of [0, 1, 2, 4])
      sweepList.push({ label: `${m > 1 ? `median of ${m}` : 'no median'}${fc ? ` + LP ${fc} Hz` : ''}`, params: { median: m, fc }, steps: [...(m > 1 ? [{ kind: 'median' as const, window: m }] : []), ...(fc ? [analog(butterworth('lowpass', 1, fc))] : [])] });
  return finish(ctx, {
    summary: direct ? `${rail} V supply, ECHO straight to ${cap!.pin} (5 V tolerant), ${rate} pings per second.` : `${rail} V supply, ECHO divider R1 = ${fmtR(ctx.parts[0].value!)}, R2 = ${fmtR(ctx.parts[1].value!)} (k = ${k.toFixed(3)}), ${rate} pings per second.`,
    rail,
    simulation: {
      fs,
      duration: dur,
      unit: 'm',
      description: 'SYNTHETIC distance readings with jitter, stray echoes and dropouts. Illustrative.',
      build: () => {
        const t = timeAxis(fs, dur);
        const clean = t.map((ti) => 1 + 0.5 * Math.sin(2 * Math.PI * 0.08 * ti));
        const g = gaussian(rng(51));
        const u = rng(52);
        const noisy = clean.map((v) => {
          const r = u();
          if (r < 0.06) return 0.25 + 0.3 * u();
          if (r < 0.08) return 4;
          return Math.round((v + 0.005 * g()) / 0.003) * 0.003;
        });
        return { clean, noisy };
      },
      stages: [
        { id: 'median', label: 'Firmware median of 5 pings', steps: [{ kind: 'median', window: 5 }], firmware: true, teach: teach.median(5, 'A stray echo or a missed echo gives one absurd reading among good ones: the median throws it away.') },
        { id: 'lp', label: 'Firmware low-pass 2 Hz', steps: [analog(butterworth('lowpass', 1, 2))], firmware: true, teach: teach.lowpass(2, 1, 'firmware', 'Smooths the remaining timing jitter; the object moves slower than 2 Hz.') },
      ],
      sweep: sweepList,
      bandHz: 0.5,
      scenario: 'An object moves slowly between 0.5 m and 1.5 m in front of the sensor. Most pings are good to a few millimetres, but some catch a stray echo (reads too close) or miss entirely (reads 4 m).',
      maxLagSec: 0.6,
    },
  });
}

// ───────────────────────────── analog modules: pH, TDS, light ─────────────────────────────

function ph4502c(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const out = spec(s, 'outputRange');
  const mid = num(spec(s, 'neutralOutput'), 'typ');
  const slope = num(spec(s, 'slope'), 'typ');
  const fwNote = s.notes.find((n) => n.text.startsWith('Firmware in the vendor sketch'))!;
  ctx.checks.push({ level: 'warn', text: `No output impedance is given for PO: the divider is kept ≥ 20 kΩ total to load it lightly (design choice). Calibrate with buffer solutions on the finished board.` });
  ctx.checks.push({ level: 'info', text: `Set the offset pot so a shorted BNC (pH 7) reads ${mid} V at PO, before connecting the probe.`, ref: sLink(spec(s, 'neutralOutput').ref) });
  ctx.assumptions.push('Simulation: the probe moves from pH 7 water into a pH 4 buffer at 5 s and settles with a 6 s time constant (assumed; the source only says to wait 2 minutes).');
  return designAnalog(ctx, {
    pin: 'PO',
    rail,
    vMax: num(out, 'max'),
    vMaxWhy: `PO spans 0–${num(out, 'max')} V (pH 14 → 5 V).`,
    vMaxRef: sLink(out.ref),
    minLoad: { r: 20e3, why: 'Light load on PO (design choice; the source gives no drive figure).' },
    bandHz: 0.5,
    fcTarget: 5,
    fcWhy: 'Pin RC corner 5 Hz: pH changes over seconds (design choice).',
    perVolt: { factor: Math.abs(slope), unit: 'pH' },
    sim: (k, hw, _o, pt) => {
      ctx.firmware.push(
        `${fwNote.text}`,
        `Divide the ADC voltage by k = ${k.toFixed(4)} before applying pH = ${slope} · V + calibration: the vendor slope assumes PO read directly.`,
      );
      const fs = SLOW_SIM_FS;
      const dur = 24;
      const pH = (t: number) => (t < 5 ? 7 : 4 + 3 * Math.exp(-(t - 5) / 6));
      const tm: Step = { kind: 'trimmed-mean', window: Math.round(0.3 * fs), drop: Math.round(0.06 * fs) };
      return {
        fs,
        duration: dur,
        unit: 'V at ADC pin',
        description: 'SYNTHETIC pH step from 7 to 4 with mains hum and noise on the PO line. Illustrative.',
        build: slowScenario({ fs, duration: dur, mainsHz: ctx.o.mainsHz, clean: (t) => k * (mid + (7 - pH(t)) / Math.abs(slope)) }),
        stages: [
          { id: 'hw', label: 'RC at ADC pin', steps: [analog(hw)], teach: pt },
          { id: 'tm', label: 'Firmware trimmed mean (vendor sketch)', steps: [tm], firmware: true, teach: { ...teach.trimmedMean(10, 2), what: 'The vendor sketch reads 10 times 30 ms apart (a 300 ms window), sorts them, drops the 2 lowest and 2 highest, and averages the middle 6.' } },
          { id: 'lp', label: 'Firmware low-pass 0.5 Hz', steps: [analog(butterworth('lowpass', 2, 0.5))], firmware: true, teach: teach.lowpass(0.5, 2, 'firmware', 'pH settles over seconds; a low corner removes the hum the pin RC and the trimmed mean leave.') },
        ],
        sweep: [...firmwareLowpassSweep(hw, [0.2, 0.5, 1, 2]), { label: '+ trimmed mean only', params: { tm: 1 }, steps: [analog(hw), tm] }, { label: '+ trimmed mean + LP 0.5 Hz', params: { tm: 1, fc: 0.5 }, steps: [analog(hw), tm, analog(butterworth('lowpass', 2, 0.5))] }],
        bandHz: 0.5,
        scenario: `The probe moves from neutral water (pH 7) into a pH 4 buffer at 5 s. The module's output follows with a lag; ${ctx.o.mainsHz} Hz hum and noise ride on the long probe cable.`,
        maxLagSec: 1,
      };
    },
  });
}

/** TDS from the DFRobot sample-code cubic (p. 5), and its inverse by Newton's method. */
const tdsOf = (v: number) => (133.42 * v ** 3 - 255.86 * v ** 2 + 857.39 * v) * 0.5;
function voltsForTds(ppm: number) {
  let v = ppm / 430;
  for (let i = 0; i < 20; i++) v -= (tdsOf(v) - ppm) / ((3 * 133.42 * v * v - 2 * 255.86 * v + 857.39) * 0.5);
  return v;
}

function sen0244(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const out = spec(s, 'outputRange');
  const fw = s.notes.find((n) => n.text.startsWith('Firmware in the example'))!;
  const interval = num(spec(s, 'sampleInterval'), 'typ');
  ctx.checks.push({ level: 'info', text: `Probe in water ≤ ${num(spec(s, 'probeWaterTempMax'), 'max')} °C; accuracy ±${num(spec(s, 'accuracy'), 'max')} % of full scale at 25 °C.`, ref: sLink(spec(s, 'accuracy').ref) });
  ctx.assumptions.push('Simulation: salt is added at 8 s, TDS rises from 150 to 450 ppm as it mixes (4 s time constant); 8 mV rms noise and bubble spikes (assumed).');
  return designAnalog(ctx, {
    pin: 'A',
    rail,
    vMax: num(out, 'max'),
    vMaxWhy: `Output A spans 0–${num(out, 'max')} V whatever the supply.`,
    vMaxRef: sLink(out.ref),
    bandHz: 0.5,
    fcTarget: 10,
    fcWhy: 'Pin RC corner 10 Hz: TDS changes over seconds; the firmware median does the rest (design choice).',
    sim: (k, hw, _o, pt) => {
      ctx.firmware.push(fw.text, `Read every ${formatEng(interval, 's')} as in the example sketch.`);
      const fs = 100;
      const dur = 30;
      const ppm = (t: number) => (t < 8 ? 150 : 450 - 300 * Math.exp(-(t - 8) / 4));
      const medN = Math.round((30 * interval) * fs);
      const held: Step = { kind: 'hold', rateHz: 1 / interval };
      return {
        fs,
        duration: dur,
        unit: 'V at ADC pin',
        description: 'SYNTHETIC TDS step with noise and bubble spikes. Illustrative.',
        build: slowNoiseBuild(fs, dur, (t) => k * voltsForTds(ppm(t)), 0.008, { rate: 0.5, amp: (u) => (u - 0.5) * 0.4, seed: 61 }),
        stages: [
          { id: 'hw', label: 'RC at ADC pin', steps: [analog(hw)], teach: pt },
          { id: 'median', label: 'Firmware median of 30 readings (example sketch)', steps: [held, { kind: 'median', window: medN }], firmware: true, teach: { ...teach.median(30, 'The DFRobot sketch reads every 40 ms and takes the median of the last 30 (a 1.2 s window): bubbles and spikes disappear.') } },
        ],
        sweep: [...firmwareLowpassSweep(hw, [0.5, 1, 2], [1]), ...[9, 15, 30].map((n) => ({ label: `+ median of ${n}`, params: { median: n }, steps: [analog(hw), held, { kind: 'median' as const, window: Math.round(n * interval * fs) }] }))],
        bandHz: 0.5,
        scenario: 'Salt is stirred into the water at 8 s: dissolved solids rise from 150 to 450 ppm as it mixes. Bubbles on the probe cause brief spikes.',
        maxLagSec: 1,
      };
    },
  });
}

function dfr0026(ctx: Ctx, rail: number): Design {
  const s = ctx.sensor;
  const mains = ctx.o.mainsHz;
  ctx.checks.push({ level: 'info', text: 'The output is not calibrated in lux: map readings to a light meter for absolute values.', ref: sLink(s.notes.find((n) => n.text.startsWith('Converting'))!.ref!) });
  ctx.checks.push({ level: 'info', text: `Response time ${formatEng(num(spec(s, 'responseTime'), 'typ'), 's')}: fast enough to see lamps flicker at ${2 * mains} Hz (twice the mains frequency).`, ref: sLink(spec(s, 'responseTime').ref) });
  ctx.assumptions.push(`Simulation: a lamp at 60 % of full scale flickering ±15 % at ${2 * mains} Hz (assumed), a hand shadow from 1.5 s to 2.5 s; output assumed proportional to light.`);
  return designAnalog(ctx, {
    pin: 'S',
    rail,
    vMax: rail,
    vMaxWhy: `Output S can reach the ${rail} V supply in bright light.`,
    vMaxRef: sLink(s.notes[0].ref!),
    bandHz: 5,
    fcTarget: 10,
    fcWhy: `Pin RC corner 10 Hz: passes hand-speed light changes, attenuates the ${2 * mains} Hz lamp flicker (design choice).`,
    sim: (k, hw, _o, pt) => {
      const fs = 1000;
      const dur = 4;
      const smooth = (t: number) => 0.6 - 0.4 * (ramp(t, 1.5, 1.6) - ramp(t, 2.4, 2.5));
      const avgN = Math.round(fs / (2 * mains));
      ctx.firmware.push(`Average over whole flicker periods: ${avgN} samples at ${fmtHz(fs)} = 1/${2 * mains} Hz cancels the lamp ripple exactly.`);
      return {
        fs,
        duration: dur,
        unit: 'V at ADC pin',
        description: `SYNTHETIC room light with ${2 * mains} Hz lamp flicker and a passing shadow. Illustrative.`,
        build: () => {
          const t = timeAxis(fs, dur);
          const clean = t.map((ti) => k * rail * smooth(ti));
          const g = gaussian(rng(71));
          const noisy = t.map((ti) => k * rail * (smooth(ti) * (1 + 0.15 * Math.sin(2 * Math.PI * 2 * mains * ti)) + 0.004 * g()));
          return { clean, noisy };
        },
        stages: [
          { id: 'hw', label: 'RC at ADC pin', steps: [analog(hw)], teach: pt },
          { id: 'avg', label: `Firmware average over 1/${2 * mains} s`, steps: [{ kind: 'trimmed-mean', window: avgN, drop: 0 }], firmware: true, teach: { what: `Average the last ${avgN} samples: exactly one flicker period at ${2 * mains} Hz.`, why: 'A moving average has zeros at multiples of 1/window, so a window of one flicker period removes the flicker completely while a shadow still shows within 10 ms.', formula: `H(f) = 0 at f = \\frac{k}{T_{window}} = k·${2 * mains} Hz` } },
        ],
        sweep: [...firmwareLowpassSweep(hw, [5, 10, 20], [1, 2]), ...[1, 2].map((m) => ({ label: `+ average over ${m} flicker period${m > 1 ? 's' : ''}`, params: { periods: m }, steps: [analog(hw), { kind: 'trimmed-mean' as const, window: m * avgN, drop: 0 }] }))],
        bandHz: 5,
        scenario: `A ceiling lamp lights the sensor; like most lamps on AC it flickers at ${2 * mains} Hz. A hand passes over the sensor between 1.5 s and 2.5 s.`,
      };
    },
  });
}

// ───────────────────────────── ADXL335 (three ratiometric analog outputs) ─────────────────────────────

const cap1 = (t: string) => t[0].toUpperCase() + t.slice(1);

/** ESP32-S3 strapping pins: read at reset, so an analog signal on them can change the boot mode. */
const STRAPPING = new Set(['GPIO0', 'GPIO3', 'GPIO45', 'GPIO46']);

function adxl335(ctx: Ctx, rail: number): Design {
  const { sensor: s, mcu, o } = ctx;
  const S = spec(s, 'sensitivity');
  const z0xy = spec(s, 'zeroGBiasXY');
  const z0z = spec(s, 'zeroGBiasZ');
  const range = spec(s, 'measurementRange');
  const rf = spec(s, 'rFilt');
  const cBoard = spec(s, 'boardFilterCapacitor');
  const nd = num(spec(s, 'noiseDensityXY'), 'typ');
  const vAbs = num(spec(mcu, 'pinVoltageAbsMax'), 'max');
  const scale = rail / 3; // datasheet values are at VS = 3 V and scale with VS
  const ratioNote = s.notes.find((n) => n.text.startsWith('Output sensitivity'))!;
  const g = num(range, 'min');

  ctx.checks.push({
    level: 'ok',
    text: `Feed ${rail} V into 3Vo (the chip's VS, ${num(spec(s, 'supplyVoltage'), 'min')}–${num(spec(s, 'supplyVoltage'), 'max')} V) and leave Vin open: the board's regulator needs more than ${rail} V at Vin to make ${rail} V.`,
    ref: sLink(spec(s, 'supplyVoltage').ref),
  });
  // Ratiometric output: sensitivity and 0 g bias scale with VS.
  const sTyp = num(S, 'typ') * scale;
  const vTyp = (rail / 2) + g * sTyp;
  const vWorst = Math.max(num(z0xy, 'max'), num(z0z, 'max')) * scale + g * num(S, 'max') * scale;
  ctx.checks.push({
    level: 'info',
    text: `At VS = ${rail} V: sensitivity ${formatEng(sTyp, 'V')}/g typ (${formatEng(num(S, 'typ'), 'V')}/g × ${rail} V / 3 V), 0 g output ≈ VS/2 = ${fmtV(rail / 2)}. At +${g} g the output is ${fmtV(vTyp)} typ, ${fmtV(vWorst)} worst case (Z-axis bias and sensitivity both at their maximum).`,
    ref: sLink(ratioNote.ref!),
  });

  // Choose the ADC range: no divider, because the 32 kΩ output resistance would form a gain error with it.
  const ranges = [...mcu.adcRanges].sort((a, b) => a.vMax - b.vMax);
  const fit = ranges.find((r) => r.vMax >= vWorst) ?? ranges.find((r) => r.vMax >= vTyp) ?? ranges.at(-1)!;
  const clip = vWorst > fit.vMax;
  ctx.checks.push({
    level: clip ? 'warn' : 'ok',
    text: clip
      ? `${cap1(adcRangePhrase(mcu, fit))} covers the typical +${g} g output (${fmtV(vTyp)}) but not the worst case (${fmtV(vWorst)}): on an unlucky part, readings above about +${((fit.vMax - rail / 2) / (num(S, 'max') * scale)).toFixed(1)} g clip. Fine for tilt and normal motion; calibrate each axis.`
      : `${cap1(adcRangePhrase(mcu, fit))} covers the full ±${g} g swing even with worst-case bias and sensitivity (${fmtV(vWorst)}).`,
    ref: link(fit.ref, 'mcu'),
  });
  ctx.checks.push({
    level: 'ok',
    text: `No divider: a divider would load the ${fmtR(num(rf, 'typ'))} ± 15 % output resistance and add a gain error that changes from part to part. The output cannot rise above VS = ${rail} V, inside the ${vAbs} V pin limit.`,
    ref: sLink(rf.ref),
  });

  // The board's own RC sets the bandwidth.
  const c = num(cBoard, 'typ');
  const fc = 1 / (TWO_PI * num(rf, 'typ') * c);
  const fcLo = 1 / (TWO_PI * num(rf, 'max') * c);
  const fcHi = 1 / (TWO_PI * num(rf, 'min') * c);
  const capTable = s.tables.filterCapacitors;
  ctx.checks.push({
    level: 'ok',
    text: `The board's ${fmtC(c)} on each output with the ${fmtR(num(rf, 'typ'))} R_FILT gives f−3dB = 1 / (2π × ${fmtR(num(rf, 'typ'))} × ${fmtC(c)}) = ${fmtHz(fc)} (${fmtHz(fcLo)}–${fmtHz(fcHi)} over the ±15 % tolerance). No external capacitor is needed.`,
    ref: capTable ? sLink(capTable.ref) : sLink(cBoard.ref),
  });

  // One ADC1 input per axis, skipping restricted and strapping pins.
  const pins = mcu.adcPins.filter((p) => !p.restriction && !STRAPPING.has(p.pin)).slice(0, 3);
  if (pins.length < 3) {
    ctx.checks.push({ level: 'error', text: `The ${mcu.name} has fewer than three free analog inputs.` });
    return blocked(ctx, 'Not enough analog inputs.');
  }
  if (mcu.id === 'esp32-s3')
    ctx.assumptions.push('GPIO3 is skipped because it is an ESP32-S3 strapping pin (read at reset); GPIO1, GPIO2 and GPIO4 are free ADC1 inputs.');
  const axes = ['X', 'Y', 'Z'].map((name, i) => ({ name, sensorPin: name + 'out', pin: pins[i].pin, channel: pins[i].channel }));
  const pinList = axes.map((a) => a.pin).join('/');

  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: s.name, pin: 'Xout / Yout / Zout' });
  ctx.chain.push({ kind: 'onboard-filter', label: `On-board RC (${fmtHz(fc)})` });
  ctx.chain.push({ kind: 'mcu-pin', label: `${pinList} (${axes.map((a) => a.channel).join(', ')})`, fn: 'adc' });

  const band = o.imuBandHz;
  const fs = 500;
  ctx.assumptions.push(
    `Sample each axis at ${fmtHz(fs)}: ten times the ${fmtHz(fc)} on-board corner (design choice).`,
    `Motion bandwidth of interest ${band} Hz (default, editable).`,
  );
  const hw = [lowpass1(fc)];
  ctx.checks.push(...adcNodeChecks({ mcu, rSource: num(rf, 'max'), c, sections: hw, mainsHz: o.mainsHz, bandHz: band }));
  ctx.checks.push(mainsAliasCheck(fs, o.mainsHz));
  ctx.checks.push({
    level: 'info',
    text: `Leave Test open: ${s.notes.find((n) => n.text.startsWith('ST can'))!.text}`,
    ref: sLink(s.notes.find((n) => n.text.startsWith('ST can'))!.ref!),
  });

  ctx.firmware.push(
    `Read ${axes.map((a) => `${a.name} on ${a.pin} (${a.channel})`).join(', ')} with ${adcRangePhrase(mcu, fit)}, ${fmtHz(fs)} per axis.`,
    `Acceleration a = (V − V0g) / S, with S ≈ ${formatEng(sTyp, 'V')}/g and V0g ≈ ${fmtV(rail / 2)} at VS = ${rail} V.`,
    'Calibrate each axis: point it straight up (+1 g) and straight down (−1 g). Then S = (V₊ − V₋) / 2 and V0g = (V₊ + V₋) / 2.',
    `Low-pass each axis in firmware to the ${band} Hz band you need.`,
  );
  ctx.assumptions.push(`Simulation: one axis with slow motion, 0.05 g of 120 Hz motor vibration (assumed) and white noise from the datasheet ${nd * 1e6} µg/√Hz.`);
  const simFs = 1000;
  const fw = butterworth('lowpass', 2, band);
  return finish(ctx, {
    summary: `3Vo on ${rail} V, X/Y/Z straight to ${pinList}, board RC ${fmtHz(fc)}, ${fit.setting}.`,
    rail,
    adc: {
      setting: fit.setting,
      vMax: fit.vMax,
      totalError: fit.totalError,
      ratio: 1,
      inputReferredError: fit.totalError,
      pinHint: `${axes[0].pin} (${axes[0].channel})`,
      channels: axes,
    },
    simulation: {
      fs: simFs,
      duration: 4,
      unit: 'g',
      description: 'SYNTHETIC accelerometer axis: illustrative motion + assumed vibration + datasheet noise density.',
      build: imuBuild(simFs, 4, nd),
      stages: [
        {
          id: 'rc',
          label: `On-board RC ${fmtHz(fc)}`,
          steps: [analog(hw)],
          onboard: true,
          teach: teach.onboard(`A first-order RC at ${fmtHz(fc)}`, `The chip's ${fmtR(num(rf, 'typ'))} output resistance and the board's ${fmtC(c)} capacitor limit the bandwidth before the ADC samples, so noise above the motion band does not alias.`),
        },
        { id: 'fw', label: `Firmware low-pass ${band} Hz`, steps: [analog(fw)], firmware: true, teach: teach.lowpass(band, 2, 'firmware', `Keeps only the motion band (${band} Hz) and removes the motor vibration the board RC still lets through.`) },
      ],
      sweep: firmwareLowpassSweep(hw, [5, 10, 20, 40]),
      bandHz: band,
      scenario: 'One accelerometer axis: slow hand motion, plus vibration from a motor at 120 Hz and the sensor’s own white noise from its datasheet noise density.',
    },
  });
}

// ───────────────────────────── MAX30102 module (MCU computes HR and SpO₂) ─────────────────────────────

function max30102(ctx: Ctx, rail: number): Design {
  const { sensor: s, mcu } = ctx;
  const pu = spec(s, 'boardPullUp');
  const pin = digitalPinMax(mcu);
  const vih = mcuVih(mcu);
  const note = (start: string) => s.notes.find((n) => n.text.startsWith(start))!;
  const reg = note('On-board regulators');
  const proto = note('Start collection');
  ctx.checks.push({
    level: 'ok',
    text: `Power VCC from ${rail} V. ${reg.text} The chip core never sees VCC (limit ${num(spec(s, 'chipSupplyAbsMax'), 'max')} V).`,
    ref: sLink(reg.ref!),
  });
  ctx.checks.push({
    level: rail <= pin.v ? 'ok' : 'error',
    text:
      rail <= pin.v
        ? `The module's ${fmtR(anyVal(pu))} pull-ups sit on the host side of its level shifters and go to VCC, so the bus idles at ${rail} V: within the ${mcu.name} limit of ${fmtV(pin.v)}.`
        : `With VCC = ${rail} V the module pulls the bus to ${rail} V, above the ${mcu.name} pin limit of ${fmtV(pin.v)}. Power VCC from 3.3 V.`,
    ref: sLink(pu.ref),
  });
  ctx.checks.push({ level: rail >= vih.v ? 'ok' : 'error', text: `Bus high ${fmtV(rail)} ≥ ${mcu.name} V_IH = ${fmtV(vih.v)}.`, ref: vih.ref });
  ctx.checks.push({ level: 'info', text: `${note('I²C address').text} Use 100 kHz: the chip allows ${formatEng(num(spec(s, 'i2cClock'), 'max'), 'Hz')}, but DFRobot gives no limit for its on-board MCU (design choice).`, ref: sLink(spec(s, 'i2cClock').ref) });
  ctx.checks.push({ level: 'info', text: `Module current up to ${formatEng(num(spec(s, 'supplyCurrent'), 'max'), 'A')}: budget it on the rail.`, ref: sLink(spec(s, 'supplyCurrent').ref) });
  ctx.checks.push({ level: 'info', text: `LEDs: red ${formatEng(num(spec(s, 'redWavelength'), 'typ'), 'm')}, IR ${formatEng(num(spec(s, 'irWavelength'), 'typ'), 'm')}; ${num(spec(s, 'adcResolution'), 'typ')}-bit ADC inside the chip.`, ref: sLink(spec(s, 'redWavelength').ref) });
  ctx.parts.push({ id: 'Rpu', kind: 'R', value: anyVal(pu), unit: 'Ω', role: 'I²C pull-ups on the module (to VCC)', why: 'Already on the DFRobot board behind its 2N7002 level shifters: no external pull-ups needed.', ref: sLink(pu.ref) });
  ctx.chain.push({ kind: 'rail', volts: rail, label: `${rail} V` });
  ctx.chain.push({ kind: 'sensor', label: 'SEN0518 module', pin: 'D/T / C/R' });
  ctx.chain.push({ kind: 'i2c-bus', label: 'I²C', pullUpRail: rail, shifter: false, pullUpPartId: 'Rpu' });
  ctx.chain.push({ kind: 'mcu-pin', label: i2cPinLabel(mcu), fn: 'i2c' });
  ctx.firmware.push(
    'Set the switch on the module to I2C before powering it.',
    proto.text,
    'Poll once per second and keep the finger still on the window: the module needs several seconds of steady signal (design choice; DFRobot gives no refresh period).',
  );
  ctx.assumptions.push('Simulation: heart rate climbs from 70 to 95 bpm between 20 s and 40 s; ±2 bpm reading jitter and occasional jumps when the finger moves (assumed, illustrative).');
  const fs = 4;
  const dur = 90;
  const clean = (t: number) => 70 + 25 * ramp(t, 20, 40);
  const sweepList: Simulation['sweep'] = [];
  for (const m of [0, 3, 5])
    for (const fc of [0, 0.05, 0.1, 0.2])
      sweepList.push({
        label: `${m ? `median of ${m}` : 'no median'}${fc ? ` + LP ${fc} Hz` : ''}`,
        params: { median: m, fc },
        steps: [...(m ? [{ kind: 'median' as const, window: m * fs }] : []), ...(fc ? [analog(butterworth('lowpass', 1, fc))] : [])],
      });
  return finish(ctx, {
    summary: `Module on ${rail} V, I²C at 0x57, heart rate and SpO₂ computed on the module.`,
    rail,
    simulation: {
      fs,
      duration: dur,
      unit: 'bpm',
      description: 'SYNTHETIC heart-rate readings: illustrative exercise ramp with reading jitter and motion jumps.',
      build: () => {
        const b = slowNoiseBuild(fs, dur, clean, 2, { rate: 0.06, amp: (u) => (u < 0.5 ? -1 : 1) * (15 + 20 * u), seed: 57 })();
        return { clean: b.clean, noisy: applyProcessor({ kind: 'hold', rateHz: 1 }, b.noisy, fs) };
      },
      stages: [
        { id: 'median', label: 'Firmware median of 5 readings', steps: [{ kind: 'median', window: 5 * fs }], firmware: true, teach: teach.median(5, 'A moving finger makes single readings jump far from the true rate.') },
        { id: 'lp', label: 'Firmware low-pass 0.1 Hz', steps: [analog(butterworth('lowpass', 1, 0.1))], firmware: true, teach: teach.lowpass(0.1, 1, 'firmware', 'Heart rate changes over several seconds, so a low corner smooths the jitter between readings.') },
      ],
      sweep: sweepList,
      bandHz: 0.1,
      scenario: 'A resting heart rate of 70 bpm rises to 95 bpm during light exercise from 20 s to 40 s. The module reports once a second, with small jitter and the odd jump when the finger shifts.',
      maxLagSec: 6,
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
  bme280,
  sgp30,
  ds18b20,
  'hc-sr04': hcsr04,
  'ph-4502c': ph4502c,
  sen0244,
  dfr0026,
  adxl335,
  max30102,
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
