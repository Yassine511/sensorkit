/**
 * SYNTHETIC scenarios at the ADC pin and the runner that produces the
 * pre/post-filter curves (each stage alone, all combined, sweep optimum,
 * non-causal Wiener reference). Nothing here is measured data.
 */
import {
  add,
  analog,
  butterworth,
  ecgScenario,
  evaluateSteps,
  gaussian,
  inputSnrDb,
  mainsHum,
  rng,
  syntheticEmg,
  timeAxis,
  whiteNoise,
  wienerReference,
  type Scenario,
  type SSection,
  type Step,
} from '@sensorkit/engine';
import type { Simulation } from './types';

/** Noise levels at the ADC pin used by the slow-signal scenarios: design assumptions, not data. */
export const SLOW_NOISE = { mainsV: 0.005, whiteV: 0.002 };

export function slowScenario(p: {
  fs: number;
  duration: number;
  mainsHz: 50 | 60;
  clean: (t: number) => number;
  seed?: number;
}) {
  return () => {
    const t = timeAxis(p.fs, p.duration);
    const clean = t.map(p.clean);
    const noisy = add(
      clean,
      mainsHum(p.fs, p.duration, p.mainsHz, SLOW_NOISE.mainsV),
      whiteNoise(p.fs, p.duration, SLOW_NOISE.whiteV, p.seed ?? 11),
    );
    return { clean, noisy };
  };
}

/** Firmware IIR low-pass candidates (no parts) appended after fixed hardware steps. */
export function firmwareLowpassSweep(hardware: SSection[] | Step[], fcs: number[], orders = [1, 2]) {
  const hw: Step[] = isSteps(hardware) ? hardware : hardware.length ? [analog(hardware)] : [];
  const out: Simulation['sweep'] = [{ label: 'Hardware only', params: { order: 0 }, steps: hw }];
  for (const fc of fcs)
    for (const order of orders)
      out.push({
        label: `+ firmware Butterworth LP, order ${order}, ${fc} Hz`,
        params: { order, fc },
        steps: [...hw, analog(butterworth('lowpass', order, fc))],
      });
  return out;
}

const isSteps = (x: SSection[] | Step[]): x is Step[] => x.length > 0 && 'kind' in x[0];

export const ecgBuild = (fs: number, duration: number, mainsHz: 50 | 60) => () => {
  const sc = ecgScenario({ fs, duration, mainsHz });
  return { clean: sc.clean, noisy: sc.noisy };
};

/** EMG at the electrodes (mV, input-referred): bursts + wander + mains + broadband noise. */
export const emgBuild = (fs: number, duration: number, mainsHz: 50 | 60) => () => {
  const clean = syntheticEmg(fs, duration, { amplitude: 0.5, fLo: 20, fHi: 450 });
  const t = timeAxis(fs, duration);
  const wander = t.map((ti) => 0.6 * Math.sin(2 * Math.PI * 0.4 * ti));
  const noisy = add(clean, wander, mainsHum(fs, duration, mainsHz, 0.3), whiteNoise(fs, duration, 0.03, 5));
  return { clean, noisy };
};

/** Accelerometer axis (g): slow motion + motor vibration + sensor noise from its noise density. */
export const imuBuild = (fs: number, duration: number, noiseDensityG: number, vibrationHz = 120) => () => {
  const t = timeAxis(fs, duration);
  const clean = t.map((ti) => 0.5 * Math.sin(2 * Math.PI * 0.5 * ti) + 0.2 * Math.sin(2 * Math.PI * 2 * ti + 1) + 0.1 * Math.sin(2 * Math.PI * 5 * ti + 2));
  const sigma = noiseDensityG * Math.sqrt(fs / 2);
  const g = gaussian(rng(9));
  const noisy = clean.map((v, i) => v + 0.05 * Math.sin(2 * Math.PI * vibrationHz * t[i]) + sigma * g());
  return { clean, noisy };
};

export interface SimTrace {
  id: string;
  label: string;
  output: Float64Array;
  snrDb: number;
  onboard?: boolean;
}

export interface SimResult {
  fs: number;
  unit: string;
  description: string;
  clean: Float64Array;
  noisy: Float64Array;
  inputSnrDb: number;
  stages: SimTrace[];
  combined: SimTrace;
  optimal: SimTrace & { params: Record<string, number> };
  wiener: SimTrace;
  ranked: { label: string; snrDb: number }[];
}

/** Analog sections only, for the Bode plot; null when a stage has a nonlinear step. */
export const stageSections = (steps: Step[]): SSection[] => steps.flatMap((s) => (s.kind === 'analog' ? s.sections : []));

const opts = (sim: Simulation) => ({ maxLagSec: sim.maxLagSec ?? 0.1 });

const yieldFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Runs every curve. Heavy: do not call it during render. The async form yields
 * between candidates so the UI keeps drawing, and stops early when `signal.aborted`.
 */
export async function runSimulationAsync(sim: Simulation, signal?: { aborted: boolean }): Promise<SimResult | null> {
  const { clean, noisy } = sim.build();
  const sc: Scenario = { fs: sim.fs, clean, noisy, components: [], synthetic: true, description: sim.description };
  // Cumulative: stage k's output is the signal after stages 1..k (what the lesson steps through).
  const stages: SimTrace[] = [];
  const acc: Step[] = [];
  let comb = { output: noisy, snrDb: inputSnrDb(sc) };
  for (const s of sim.stages) {
    await yieldFrame();
    if (signal?.aborted) return null;
    acc.push(...s.steps);
    comb = evaluateSteps(acc, sc, opts(sim));
    stages.push({ id: s.id, label: s.label, output: comb.output, snrDb: comb.snrDb, onboard: s.onboard });
  }
  const ranked: { label: string; params: Record<string, number>; snrDb: number; mse: number; output?: Float64Array }[] = [];
  let best: (typeof ranked)[number] | null = null;
  for (const c of sim.sweep) {
    await yieldFrame();
    if (signal?.aborted) return null;
    const e = evaluateSteps(c.steps, sc, opts(sim));
    const r = { label: c.label, params: c.params, snrDb: e.snrDb, mse: e.mse };
    ranked.push(r);
    if (!best || e.mse < best.mse) best = { ...r, output: e.output };
  }
  ranked.sort((a, b) => a.mse - b.mse);
  await yieldFrame();
  if (signal?.aborted) return null;
  const w = wienerReference(sc);
  return {
    fs: sim.fs,
    unit: sim.unit,
    description: sim.description,
    clean,
    noisy,
    inputSnrDb: inputSnrDb(sc),
    stages,
    combined: { id: 'combined', label: 'All stages combined', output: comb.output, snrDb: comb.snrDb },
    optimal: {
      id: 'optimal',
      label: `Optimal: ${best!.label}`,
      output: best!.output!,
      snrDb: best!.snrDb,
      params: best!.params,
    },
    wiener: { id: 'wiener', label: 'Wiener reference (non-causal, not buildable)', output: w.output, snrDb: w.snrDb },
    ranked: ranked.map((r) => ({ label: r.label, snrDb: r.snrDb })),
  };
}

/** Synchronous form for tests and scripts. */
export function runSimulation(sim: Simulation): SimResult {
  const { clean, noisy } = sim.build();
  const sc: Scenario = { fs: sim.fs, clean, noisy, components: [], synthetic: true, description: sim.description };
  const acc: Step[] = [];
  const stages = sim.stages.map((s) => {
    acc.push(...s.steps);
    const e = evaluateSteps(acc, sc, opts(sim));
    return { id: s.id, label: s.label, output: e.output, snrDb: e.snrDb, onboard: s.onboard };
  });
  const comb = stages.length ? stages[stages.length - 1] : { output: noisy, snrDb: inputSnrDb(sc) };
  const all = sim.sweep.map((c) => ({ c, e: evaluateSteps(c.steps, sc, opts(sim)) })).sort((a, b) => a.e.mse - b.e.mse);
  const w = wienerReference(sc);
  return {
    fs: sim.fs,
    unit: sim.unit,
    description: sim.description,
    clean,
    noisy,
    inputSnrDb: inputSnrDb(sc),
    stages,
    combined: { id: 'combined', label: 'All stages combined', output: comb.output, snrDb: comb.snrDb },
    optimal: { id: 'optimal', label: `Optimal: ${all[0].c.label}`, output: all[0].e.output, snrDb: all[0].e.snrDb, params: all[0].c.params },
    wiener: { id: 'wiener', label: 'Wiener reference (non-causal, not buildable)', output: w.output, snrDb: w.snrDb },
    ranked: all.map((r) => ({ label: r.c.label, snrDb: r.e.snrDb })),
  };
}
