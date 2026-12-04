import { describe, expect, it } from 'vitest';
import {
  acCouplingBias,
  affineMap,
  amplitudeSpectrum,
  antiAliasPlan,
  bilinear,
  butterworth,
  butterworthChain,
  butterworthQs,
  chooseScaling,
  designDivider,
  digitalResponseAt,
  ecgScenario,
  evaluate,
  i2cLevelAdvice,
  inputSnrDb,
  lowpass1,
  magDb,
  minButterworthOrder,
  nearest,
  notch2,
  ntcResistanceBeta,
  ntcTemperatureSH,
  optimalFixedResistor,
  rcStage,
  requiredAttenuationDb,
  sallenKeyHighpass,
  sallenKeyLowpass,
  sectionsOf,
  selfHeating,
  settlingTime,
  sweep,
  wienerReference,
} from '../src/index';

const M3DB = -10 * Math.log10(2); // −3.0103 dB

describe('E-series', () => {
  it('snaps to the nearest preferred value in log distance', () => {
    expect(nearest(4800, 'E24')).toBe(4700);
    expect(nearest(1234, 'E96')).toBe(1240);
    expect(nearest(0.9e-6, 'E6')).toBeCloseTo(1e-6, 12);
  });
});

describe('voltage divider', () => {
  it('maps 5 V into a 3.3 V ADC without exceeding full scale at worst-case tolerance', () => {
    const r = designDivider({ vInMax: 5, vAdcFullScale: 3.3 });
    expect(r.needed).toBe(true);
    const b = r.best!;
    expect(b.vOutMaxWorstCase).toBeLessThanOrEqual(3.3);
    expect(b.rThevenin).toBeLessThanOrEqual(10e3);
    expect(b.rangeUse).toBeGreaterThan(0.97);
    expect(b.ratio).toBeCloseTo(b.r2 / (b.r1 + b.r2), 12);
  });
  it('reports no divider when the signal already fits', () => {
    expect(designDivider({ vInMax: 1.5, vAdcFullScale: 3.3 }).needed).toBe(false);
  });
  it('settling time = τ·(N+1)·ln2', () => {
    const t = settlingTime({ rSource: 10e3, cSample: 10e-12, bits: 12 });
    expect(t).toBeCloseTo(10e3 * 10e-12 * 13 * Math.LN2, 15);
  });
});

describe('resistive sensors', () => {
  it('optimal fixed resistor is the geometric mean of the range', () => {
    const r = optimalFixedResistor(1e3, 100e3);
    expect(r.ideal).toBeCloseTo(10e3, 6);
    expect(r.chosen).toBe(10e3);
    // Any other value gives a smaller swing
    const sw = (R: number) => R / (R + 1e3) - R / (R + 100e3);
    expect(sw(10e3)).toBeGreaterThan(sw(8.2e3));
    expect(sw(10e3)).toBeGreaterThan(sw(12e3));
  });
  it('Vishay Mat A Steinhart–Hart gives 25 °C at R = Rref', () => {
    // NTCLE100E3 datasheet, doc 29049 (rev. 07-May-2025), p. 4, material 9 (B25/85 = 3977 K)
    const matA = { A1: 3.354016e-3, B1: 2.56985e-4, C1: 2.620131e-6, D1: 6.383091e-8 };
    expect(ntcTemperatureSH(10e3, 10e3, matA)).toBeCloseTo(25, 2);
    // Datasheet worked example (p. 4): R25 = 10 kΩ part is 32.55 kΩ at 0 °C
    expect(ntcTemperatureSH(32.55e3, 10e3, matA)).toBeCloseTo(0, 1);
    // B-model and S-H agree to within ~1 K over 0..85 °C for this material
    for (const t of [0, 50, 85]) {
      const r = ntcResistanceBeta(t, 10e3, 3977);
      expect(Math.abs(ntcTemperatureSH(r, 10e3, matA) - t)).toBeLessThan(1.5);
    }
  });
  it('self-heating: P = I²R, ΔT = P/δ', () => {
    const s = selfHeating(3.3, 10e3, 10e3, 7e-3);
    expect(s.current).toBeCloseTo(165e-6, 9);
    expect(s.power).toBeCloseTo((165e-6) ** 2 * 10e3, 12);
    expect(s.deltaT).toBeCloseTo(s.power / 7e-3, 12);
  });
});

describe('scaling and level shifting', () => {
  it('TMP36 range 0.1–2.0 V into 0–3.3 V needs gain > 1 with a positive reference', () => {
    const m = affineMap(0.1, 2.0, 0, 3.3);
    const t = chooseScaling(m, { vRef: 3.3, vSupplyMax: 3.3 });
    expect(t.kind).toBe('opamp-noninverting-offset');
    if (t.kind === 'opamp-noninverting-offset') {
      expect(t.vR).toBeCloseTo(-m.offset / (m.gain - 1), 9);
      expect(Math.abs(t.actual.gain - m.gain) / m.gain).toBeLessThan(0.02);
    }
  });
  it('AC-coupling bias corner = 1/(π C R_b)', () => {
    const a = acCouplingBias(0.5, 1e6);
    expect(a.fcActual).toBeCloseTo(1 / (Math.PI * a.c * 1e6), 12);
  });
  it('I²C: 5 V MCU with 3.3 V sensor needs a shifter when V_IH = 0.7·VDD', () => {
    expect(i2cLevelAdvice({ mcuVdd: 5, mcuVihFraction: 0.7, sensorVlogic: 3.3, sensorVihFraction: 0.7, sensorPinAbsMax: 3.6 }).action).toBe('bidirectional-shifter');
    expect(i2cLevelAdvice({ mcuVdd: 3.3, mcuVihFraction: 0.7, sensorVlogic: 3.3, sensorVihFraction: 0.7, sensorPinAbsMax: 3.6 }).action).toBe('direct');
  });
});

describe('analog filter models', () => {
  it('first-order RC is −3.01 dB at fc and −20 dB/dec above', () => {
    const s = [lowpass1(100)];
    expect(magDb(s, 100)).toBeCloseTo(M3DB, 6);
    expect(magDb(s, 10e3) - magDb(s, 1e3)).toBeCloseTo(-20, 1);
  });
  it('Butterworth Qs match the textbook table', () => {
    expect(butterworthQs(2).qs[0]).toBeCloseTo(Math.SQRT1_2, 9);
    const q4 = butterworthQs(4).qs;
    expect(q4[0]).toBeCloseTo(1.30656, 4);
    expect(q4[1]).toBeCloseTo(0.541196, 5);
    expect(butterworthQs(3)).toMatchObject({ hasRealPole: true });
    expect(butterworthQs(3).qs[0]).toBeCloseTo(1, 9);
  });
  it('Nth-order Butterworth: −3.01 dB at fc, −20·N dB/dec far above', () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const s = butterworth('lowpass', n, 50);
      expect(magDb(s, 50)).toBeCloseTo(M3DB, 6);
      expect(magDb(s, 50e3) - magDb(s, 5e3)).toBeCloseTo(-20 * n, 1);
    }
  });
  it('notch has a deep null at f0', () => {
    expect(magDb([notch2(50, 0.25)], 50)).toBeLessThan(-200);
  });
});

describe('bilinear transform with prewarping', () => {
  it('digital response equals analog at the prewarp frequency', () => {
    const fs = 1000;
    for (const sec of butterworth('lowpass', 4, 120)) {
      const z = bilinear(sec, fs);
      const f0 = Math.sqrt(sec.a[0] / (sec.a[2] || 1)) / (2 * Math.PI);
      const hd = digitalResponseAt([z], f0, fs);
      expect(20 * Math.log10(Math.hypot(hd.re, hd.im))).toBeCloseTo(magDb([sec], f0), 6);
    }
  });
});

describe('component realisation', () => {
  it('RC stage hits fc within one E96 step', () => {
    const s = rcStage('lowpass', 40);
    expect(Math.abs(s.actual.f0 / 40 - 1)).toBeLessThan(0.025);
  });
  it('Sallen–Key LP/HP hit f0 and Q', () => {
    const lp = sallenKeyLowpass(40, Math.SQRT1_2);
    expect(Math.abs(lp.actual.f0 / 40 - 1)).toBeLessThan(0.03);
    expect(Math.abs(lp.actual.q! / Math.SQRT1_2 - 1)).toBeLessThan(0.1);
    const hp = sallenKeyHighpass(0.5, Math.SQRT1_2);
    expect(Math.abs(hp.actual.f0 / 0.5 - 1)).toBeLessThan(0.03);
    expect(Math.abs(hp.actual.q! / Math.SQRT1_2 - 1)).toBeLessThan(0.05);
  });
  it('a realised 4th-order chain is within 0.5 dB of ideal at fc', () => {
    const chain = butterworthChain('lowpass', 4, 40);
    expect(chain).toHaveLength(2);
    expect(Math.abs(magDb(sectionsOf(chain), 40) - M3DB)).toBeLessThan(0.5);
  });
});

describe('anti-aliasing', () => {
  it('full-scale sine needs 6.02·N dB', () => {
    expect(requiredAttenuationDb({ interfererAmplitude: 1.65, fullScale: 3.3, bits: 12 })).toBeCloseTo(20 * Math.log10(2 ** 12), 9);
  });
  it('minimum Butterworth order satisfies the requirement and order−1 does not', () => {
    const att = 72.25;
    const n = minButterworthOrder(att, 1000, 60);
    const a = (k: number) => 10 * Math.log10(1 + (1000 / 60) ** (2 * k));
    expect(a(n)).toBeGreaterThanOrEqual(att);
    expect(a(n - 1)).toBeLessThan(att);
  });
  it('plan uses fs − f_band as the first alias', () => {
    expect(antiAliasPlan({ fs: 500, bandHz: 40, bits: 12, fullScale: 3.3 }).fAlias).toBe(460);
  });
});

describe('FFT', () => {
  it('recovers the amplitude of a bin-centred sine', () => {
    const fs = 1024;
    const x = Float64Array.from({ length: 1024 }, (_, i) => 0.7 * Math.sin((2 * Math.PI * 64 * i) / fs));
    const { f, a } = amplitudeSpectrum(x, fs);
    let k = 0;
    for (let i = 1; i < a.length; i++) if (a[i] > a[k]) k = i;
    expect(f[k]).toBe(64);
    expect(a[k]).toBeCloseTo(0.7, 2);
  });
});

describe('optimal filtering on a synthetic ECG', () => {
  const sc = ecgScenario({ mainsHz: 50, fs: 1000, duration: 6 });
  it('a band-pass improves SNR and the Wiener reference is at least as good as the best hardware filter', () => {
    const cands = [] as { params: { hp: number; lp: number }; sections: ReturnType<typeof butterworth> }[];
    for (const hp of [0.5, 1, 2])
      for (const lp of [25, 40, 60])
        cands.push({ params: { hp, lp }, sections: [...butterworth('highpass', 2, hp), ...butterworth('lowpass', 2, lp), notch2(50, 0.25)] });
    const r = sweep(cands, sc);
    const snrIn = inputSnrDb(sc);
    expect(r.best.snrDb).toBeGreaterThan(snrIn + 3);
    const w = wienerReference(sc);
    expect(w.snrDb).toBeGreaterThanOrEqual(r.best.snrDb - 0.5);
  });
  it('each stage alone is worse than the cascade', () => {
    const hp = butterworth('highpass', 2, 0.5);
    const lp = butterworth('lowpass', 2, 40);
    const n = [notch2(50, 0.25)];
    const all = evaluate([...hp, ...lp, ...n], sc).snrDb;
    for (const s of [hp, lp, n]) expect(evaluate(s, sc).snrDb).toBeLessThan(all);
  });
});
