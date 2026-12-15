import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Sensor, rawSensors } from '../src/index';

const dir = join(__dirname, '..', 'data', 'sensors');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

describe('sensor database', () => {
  it('registers every JSON file in src/index.ts', () => {
    expect(rawSensors).toHaveLength(files.length);
  });

  for (const f of files) {
    const raw = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    it(`${f}: matches the schema (every number sourced)`, () => {
      const r = Sensor.safeParse(raw);
      if (!r.success) throw new Error(JSON.stringify(r.error.issues, null, 2));
      expect(r.data.id + '.json').toBe(f);
    });
  }

  it('rejects a spec without a source reference', () => {
    const bad = JSON.parse(readFileSync(join(dir, 'lm35.json'), 'utf8'));
    delete bad.specs.supplyVoltage.ref;
    expect(Sensor.safeParse(bad).success).toBe(false);
  });

  it('rejects a source with neither url nor local file', () => {
    const bad = JSON.parse(readFileSync(join(dir, 'lm35.json'), 'utf8'));
    delete bad.sources.ds.url;
    expect(Sensor.safeParse(bad).success).toBe(false);
  });

  it('rejects numbers on a pending sensor', () => {
    const bad = JSON.parse(readFileSync(join(dir, 'adxl335.json'), 'utf8'));
    bad.verification = { status: 'pending' };
    bad.sources = { ds: { title: 't', publisher: 'p', revision: 'r', url: 'https://example.com/x.pdf', readOn: '2026-12-04' } };
    bad.specs = { supplyVoltage: { typ: 3, unit: 'V', ref: { doc: 'ds', page: 1, where: 'x' } } };
    expect(Sensor.safeParse(bad).success).toBe(false);
  });

  it('min ≤ typ ≤ max wherever present', () => {
    for (const s of rawSensors.map((x) => Sensor.parse(x)))
      for (const [k, v] of Object.entries(s.specs)) {
        const vals = [v.min, v.typ, v.max].filter((x): x is number => x !== undefined);
        for (let i = 1; i < vals.length; i++) expect(vals[i], `${s.id}.${k}`).toBeGreaterThanOrEqual(vals[i - 1]);
      }
  });
});

describe('MCU database', () => {
  it('every MCU parses, every number sourced, ADC ranges ascending, required specs enforced', async () => {
    const { mcus, Mcu } = await import('../src/index');
    expect(mcus.map((m) => m.id)).toEqual(['esp32-s3', 'stm32f030']);
    for (const m of mcus) {
      const r = m.adcRanges.map((x) => x.vMax);
      expect([...r].sort((a, b) => a - b)).toEqual(r);
      const bad = JSON.parse(JSON.stringify(m));
      delete bad.specs.vihFraction;
      expect(Mcu.safeParse(bad).success).toBe(false);
    }
  });

  it('STM32F030 total error is ±4 LSB of a 12-bit 0…VDDA range', async () => {
    const { mcuById } = await import('../src/index');
    const m = mcuById('stm32f030')!;
    expect(m.adcRanges[0].ratiometric).toBe(true);
    expect(m.adcRanges[0].totalError).toBeCloseTo((4 * 3.3) / 4096, 5);
  });
});
