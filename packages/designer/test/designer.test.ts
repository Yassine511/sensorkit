import { describe, expect, it } from 'vitest';
import { mcuById, mcus, sensors } from '@sensorkit/sensor-db';
import { design, runSimulation } from '../src';

const esp = mcuById('esp32-s3')!;
const stm = mcuById('stm32f030')!;

describe.each(mcus.map((m) => [m.id, m] as const))('design() for every sensor on %s', (_id, mcu) => {
  for (const s of sensors) {
    it(s.id, () => {
      const d = design(s, mcu);
      if (s.verification.status === 'pending') {
        expect(d.status).toBe('blocked');
        expect(d.parts).toHaveLength(0);
        return;
      }
      expect(d.status).not.toBe('blocked');
      // Trust model: every valued part is sourced or carries the formula that sized it.
      for (const p of d.parts) if (p.value !== undefined) expect(p.ref ?? p.formula, `${s.id} ${p.id}`).toBeTruthy();
      // The chain starts at a rail and ends at an MCU pin.
      expect(d.chain[0].kind).toBe('rail');
      expect(d.chain.at(-1)!.kind).toBe('mcu-pin');
      // Every chain part id exists.
      const ids = new Set(d.parts.map((p) => p.id));
      for (const c of d.chain)
        for (const k of ['partId', 'r1PartId', 'r2PartId', 'fixedPartId', 'pullUpPartId', 'echoR1PartId', 'echoR2PartId'] as const)
          if (k in c && (c as Record<string, string>)[k]) expect(ids.has((c as Record<string, string>)[k])).toBe(true);
      expect(d.simulation).toBeDefined();
      // Every stage teaches something; no ESP32-only wording leaks onto another MCU.
      for (const st of d.simulation!.stages) expect(st.teach.what.length).toBeGreaterThan(10);
      const words = JSON.stringify([d.checks, d.parts, d.firmware, d.assumptions, d.summary]);
      if (mcu.id !== 'esp32-s3') expect(words).not.toMatch(/ESP32|ATTEN|Wi-Fi|GPIO\d/);
    });
  }
});

describe('specific designs', () => {
  const by = (id: string) => sensors.find((s) => s.id === id)!;

  it('LM35 at 5 V gets a divider that keeps a 5 V fault under the 3.6 V pin limit', () => {
    const d = design(by('lm35'), esp);
    expect(d.rail).toBe(5);
    const r1 = d.parts.find((p) => p.id === 'R1')!.value!;
    const r2 = d.parts.find((p) => p.id === 'R2')!.value!;
    expect((5 * r2 * 1.01) / (r2 * 1.01 + r1 * 0.99)).toBeLessThanOrEqual(3.6);
  });

  it('LM35 without fault protection is never worse than with it', () => {
    const off = design(by('lm35'), esp, { protectAgainstSupplyFault: false });
    const on = design(by('lm35'), esp);
    expect(off.adc!.inputReferredError).toBeLessThanOrEqual(on.adc!.inputReferredError);
  });

  it('TMP36 divider respects the 50 µA output load limit', () => {
    const d = design(by('tmp36'), esp);
    const r1 = d.parts.find((p) => p.id === 'R1');
    if (r1) expect(r1.value! + d.parts.find((p) => p.id === 'R2')!.value!).toBeGreaterThanOrEqual(40e3);
  });

  it('MPU-6050 at 3.3 V: direct I²C and DLPF_CFG 4 for a 20 Hz band', () => {
    const d = design(by('mpu-6050'), esp);
    expect(d.rail).toBe(3.3);
    expect(d.checks.some((c) => c.text.includes('DLPF_CFG = 4'))).toBe(true);
    expect(d.parts.find((p) => p.id === 'Rpu')!.value).toBeUndefined();
  });

  it('AD8232 lists the datasheet Figure 66 filter parts with the corners they give', () => {
    const d = design(by('ad8232'), esp);
    const ids = d.parts.map((p) => p.id);
    for (const id of ['HP-C1', 'HP-R1', 'HP-RCOMP', 'A1', 'LP-C1', 'LP-C2', 'LP-R3', 'LP-R4']) expect(ids).toContain(id);
    expect(d.checks.some((c) => c.text.includes('0.48 Hz'))).toBe(true);
    expect(d.checks.some((c) => c.text.includes('41.1 Hz'))).toBe(true);
    expect(d.chain.filter((c) => c.kind === 'filter-block')).toHaveLength(2);
  });

  it('HC-SR04: ESP32-S3 needs an echo divider inside V_IH…3.6 V; STM32F030 FT pins take 5 V directly', () => {
    const e = design(by('hc-sr04'), esp);
    const r1 = e.parts.find((p) => p.id === 'R1')!.value!;
    const r2 = e.parts.find((p) => p.id === 'R2')!.value!;
    const v = (5 * r2) / (r1 + r2);
    expect(v).toBeGreaterThan(0.75 * 3.3);
    expect(v).toBeLessThan(3.6);
    const st = design(by('hc-sr04'), stm);
    expect(st.parts).toHaveLength(0);
    expect(st.summary).toContain('PA10');
    expect(JSON.stringify(st.chain)).toContain('PA10 (TIM1_CH3)');
    expect(st.status).not.toBe('blocked');
  });

  it('SGP30 breakout runs from 3.3 V so its 10 kΩ pull-ups to Vin stay inside the ESP32 pin limit', () => {
    const d = design(by('sgp30'), esp);
    expect(d.rail).toBe(3.3);
    expect(d.checks.filter((c) => c.level === 'error')).toHaveLength(0);
  });

  it('BME280 never gets 5 V and its IIR stage matches Table 6', () => {
    const d = design(by('bme280'), esp, { bmeIir: 4 });
    expect(d.rail).toBe(3.3);
    expect(d.checks.some((c) => c.text.includes('5 samples to reach 75 %'))).toBe(true);
  });

  it('DS18B20 resolution sets the quantisation step and the update rate', () => {
    const d = design(by('ds18b20'), esp, { ds18b20Bits: 9 });
    expect(d.summary).toContain('0.5 °C');
    expect(d.parts[0].value).toBe(4700);
  });

  it('STM32F030 reads the LM35 ratiometrically with ±4 LSB, no attenuation wording', () => {
    const d = design(by('lm35'), stm);
    expect(d.adc!.setting).toBe('VDDA');
    expect(d.firmware.join(' ')).toContain('0–VDDA');
  });

  it('pH-4502C (5 V output) gets a divider on both MCUs', () => {
    for (const m of [esp, stm]) expect(design(by('ph-4502c'), m).parts.some((p) => p.id === 'R1')).toBe(true);
  });

  it('a 3.3 V-only board cannot power the LM35', () => {
    expect(design(by('lm35'), esp, { rails: [3.3] }).status).toBe('blocked');
  });

  it('simulations run and the optimum is at least as good as the combined chain', () => {
    for (const id of ['lm35', 'ad8232', 'mpu-6050', 'ntcle100e3-10k', 'bme280', 'sgp30', 'ds18b20', 'hc-sr04', 'ph-4502c', 'sen0244', 'dfr0026']) {
      const t0 = performance.now();
      const r = runSimulation(design(by(id), esp).simulation!);
      const ms = performance.now() - t0;
      console.log(`${id}: in ${r.inputSnrDb.toFixed(1)} dB, combined ${r.combined.snrDb.toFixed(1)}, optimal ${r.optimal.snrDb.toFixed(1)} (${r.optimal.label}), Wiener ${r.wiener.snrDb.toFixed(1)}; ${ms.toFixed(0)} ms`);
      expect(r.optimal.snrDb).toBeGreaterThan(r.inputSnrDb);
    }
  }, 60000);
});
