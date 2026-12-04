/**
 * SYNTHETIC scenarios at the ADC pin and the runner that produces the
 * pre/post-filter curves (each stage alone, all combined, sweep optimum,
 * non-causal Wiener reference). Nothing here is measured data.
 */
import {
  add,
  butterworth,
  ecgScenario,
  evaluate,
  gaussian,
  inputSnrDb,
  mainsHum,
  rng,
  sweep,
  syntheticEmg,
  timeAxis,
  whiteNoise,
  wienerReference,
  type Scenario,
  type SSection,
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

/** Firmware IIR low-pass candidates (no parts) appended after fixed hardware sections. */
export function firmwareLowpassSweep(hardware: SSection[], fcs: number[], orders = [1, 2, 4]) {
  const out: Simulation['sweep'] = [{ label: 'Hardware only', params: { order: 0 }, sections: hardware }];
  for (const fc of fcs)
    for (const order of orders)
      out.push({
        label: `+ firmware Butterworth LP, order ${order}, ${fc} Hz`,
        params: { order, fc },
        sections: [...hardware, ...butterworth('lowpass', order, fc)],
      });
  return out;
}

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

/** Runs every curve. Heavy: call it when the user opens the plot, not inside design(). */
export function runSimulation(sim: Simulation): SimResult {
  const { clean, noisy } = sim.build();
  const sc: Scenario = { fs: sim.fs, clean, noisy, components: [], synthetic: true, description: sim.description };
  const stages = sim.stages.map((s) => {
    const e = evaluate(s.sections, sc);
    return { id: s.id, label: s.label, output: e.output, snrDb: e.snrDb, onboard: s.onboard };
  });
  const all = sim.stages.flatMap((s) => s.sections);
  const comb = evaluate(all, sc);
  const sw = sweep(
    sim.sweep.map((c) => ({ params: { label: c.label, params: c.params }, sections: c.sections })),
    sc,
  );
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
      label: `Optimal: ${sw.best.params.label}`,
      output: sw.best.output,
      snrDb: sw.best.snrDb,
      params: sw.best.params.params,
    },
    wiener: { id: 'wiener', label: 'Wiener reference (non-causal, not buildable)', output: w.output, snrDb: w.snrDb },
    ranked: sw.ranked.map((r) => ({ label: r.params.label, snrDb: r.snrDb })),
  };
}
