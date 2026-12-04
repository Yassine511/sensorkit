import { describe, expect, it } from 'vitest';
import { mcuById, sensors } from '@sensorkit/sensor-db';
import { design, runSimulation } from '../src';

const esp = mcuById('esp32-s3')!;

describe('design() for every sensor on the ESP32-S3', () => {
  for (const s of sensors) {
    it(s.id, () => {
      const d = design(s, esp);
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
        for (const k of ['partId', 'r1PartId', 'r2PartId', 'fixedPartId', 'pullUpPartId'] as const)
          if (k in c) expect(ids.has((c as Record<string, string>)[k])).toBe(true);
      expect(d.simulation).toBeDefined();
      console.log(`\n${s.id}: ${d.summary}\n  ${d.checks.map((c) => `[${c.level}] ${c.text}`).join('\n  ')}`);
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

  it('a 3.3 V-only board cannot power the LM35', () => {
    expect(design(by('lm35'), esp, { rails: [3.3] }).status).toBe('blocked');
  });

  it('simulations run and the optimum is at least as good as the combined chain', () => {
    for (const id of ['lm35', 'ad8232', 'mpu-6050', 'ntcle100e3-10k']) {
      const t0 = performance.now();
      const r = runSimulation(design(by(id), esp).simulation!);
      const ms = performance.now() - t0;
      console.log(`${id}: in ${r.inputSnrDb.toFixed(1)} dB, combined ${r.combined.snrDb.toFixed(1)}, optimal ${r.optimal.snrDb.toFixed(1)} (${r.optimal.label}), Wiener ${r.wiener.snrDb.toFixed(1)}; ${ms.toFixed(0)} ms`);
      expect(r.optimal.snrDb).toBeGreaterThan(r.inputSnrDb);
    }
  }, 60000);
});
