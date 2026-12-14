import { describe, expect, it } from 'vitest';
import { applyProcessor, boschSamplesTo, evaluateSteps, isLinear, lowpass1, runSteps, stepsMagDb, analog } from '../src';

describe('sample-domain processors', () => {
  it('Bosch IIR matches BME280 Table 6 (samples to reach 75 % of a step)', () => {
    expect([2, 4, 8, 16].map((c) => boschSamplesTo(0.75, c))).toEqual([2, 5, 11, 22]);
  });

  it('Bosch IIR recursion: y = (y·(c−1) + x)/c, first sample initialises', () => {
    const x = Float64Array.from([0, 1, 1, 1]);
    const y = applyProcessor({ kind: 'bosch-iir', coefficient: 2, rateHz: 1 }, x, 1);
    expect(Array.from(y)).toEqual([0, 0.5, 0.75, 0.875]);
  });

  it('Bosch IIR has unity DC gain and its Bode magnitude falls with frequency', () => {
    const s = [{ kind: 'bosch-iir' as const, coefficient: 16, rateHz: 25 }];
    expect(stepsMagDb(s, 1e-6)!).toBeCloseTo(0, 6);
    expect(stepsMagDb(s, 1)!).toBeLessThan(-3);
  });

  it('median removes a single spike, quantiser rounds to its step', () => {
    const x = Float64Array.from([1, 1, 9, 1, 1]);
    expect(applyProcessor({ kind: 'median', window: 3 }, x, 1)[3]).toBe(1);
    expect(Array.from(applyProcessor({ kind: 'quantize', step: 0.5 }, Float64Array.from([0.2, 0.3, 1.74]), 1))).toEqual([0, 0.5, 1.5]);
  });

  it('hold repeats each reading until the next update', () => {
    const x = Float64Array.from([0, 1, 2, 3, 4, 5]);
    expect(Array.from(applyProcessor({ kind: 'hold', rateHz: 1 }, x, 3))).toEqual([0, 0, 0, 3, 3, 3]);
  });

  it('nonlinear steps have no frequency response; analog steps match the analog filter', () => {
    expect(isLinear([{ kind: 'median', window: 5 }])).toBe(false);
    expect(stepsMagDb([{ kind: 'median', window: 5 }], 1)).toBeNull();
    expect(stepsMagDb([analog([lowpass1(10)])], 10)!).toBeCloseTo(-3.01, 1);
  });

  it('evaluateSteps improves SNR of a noisy slow signal with a median + low-pass pipeline', () => {
    const fs = 100;
    const n = 1000;
    const clean = Float64Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 0.2 * i) / fs));
    let s = 7;
    const noisy = clean.map((v) => v + 0.3 * (((s = (s * 16807) % 2147483647) / 2147483647) - 0.5));
    const sc = { fs, clean, noisy, components: [], synthetic: true as const, description: '' };
    const e = evaluateSteps([{ kind: 'median', window: 5 }, analog([lowpass1(2)])], sc);
    const raw = evaluateSteps([], sc);
    expect(e.snrDb).toBeGreaterThan(raw.snrDb + 5);
    expect(runSteps([], noisy, fs)).not.toBe(noisy);
  });
});
