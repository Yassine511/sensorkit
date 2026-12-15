import { describe, expect, it } from 'vitest';
import { mcus, sensors } from '@sensorkit/sensor-db';
import { design, wiringGuide } from '../src';

const byId = (id: string) => sensors.find((s) => s.id === id)!;

for (const mcu of mcus) {
  const esp = mcu.id === 'esp32-s3';
  const pins = esp ? ['GPIO1', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO8', 'GPIO9'] : ['PA0', 'PA1', 'PA2', 'PA3', 'PA9', 'PA10'];
  const guide = (id: string) => wiringGuide(design(byId(id), mcu), mcu)!;
  describe('Guided wiring on ' + mcu.id, () => {
    for (const sensor of sensors) {
      it(sensor.id + ' follows the design across supply and protection choices', () => {
        for (const rails of [[3.3, 5], [3.3]]) {
          for (const protectAgainstSupplyFault of [true, false]) {
            const d = design(sensor, mcu, { rails, protectAgainstSupplyFault });
            const plan = wiringGuide(d, mcu);
            if (d.status === 'blocked') {
              expect(plan).toBeNull();
              continue;
            }
            expect(plan).toBeTruthy();
            const wires = plan!.connections;
            const boardPins = wires.filter((w) => w.to.kind === 'board').map((w) => w.to.label);
            expect(boardPins).toContain(d.rail === 5 ? '5V' : '3V3');
            expect(boardPins).toContain('GND');
            expect(boardPins.filter((p) => !['GND', '3V3', '5V', ...pins].includes(p))).toEqual([]);
            expect(wires.every((w) => w.from.label && w.to.label && w.instruction && w.title)).toBe(true);
            const fitted = d.chain.flatMap((x) =>
              x.kind === 'filter-block' ? x.partIds : x.kind === 'i2c-bus' ? [x.pullUpPartId] : [],
            );
            expect(plan!.external).toEqual(d.parts.filter((p) => !fitted.includes(p.id)));
            if (d.adc && !d.adc.channels) {
              const row = wires.findIndex((w) => w.to.kind === 'junction');
              expect(row).toBeGreaterThanOrEqual(0);
              expect(wires.at(-1)).toMatchObject({
                from: { kind: 'junction' },
                to: { kind: 'board', label: esp ? 'GPIO1' : 'PA0' },
              });
              expect(wires.slice(0, row).some((w) => w.from.kind === 'junction')).toBe(false);
              expect(wires.find((w) => w.part?.id === 'Cf')).toMatchObject({
                from: { kind: 'junction' },
                to: { label: 'GND' },
              });
            }
          }
        }
      });
    }

    it('uses breakout pin names and the chosen I²C pair with no duplicate pull-ups', () => {
      for (const id of ['bme280', 'mpu-6050', 'sgp30', 'max30102']) {
        const g = guide(id);
        const gravity = id === 'max30102';
        expect(g.connections.map((c) => [c.from.label, c.to.label])).toEqual([
          ['GND', 'GND'],
          [gravity ? 'VCC' : 'VIN', '3V3'],
          [id === 'bme280' ? 'SDI' : gravity ? 'D/T' : 'SDA', esp ? 'GPIO8' : 'PA10'],
          [id === 'bme280' ? 'SCK' : gravity ? 'C/R' : 'SCL', esp ? 'GPIO9' : 'PA9'],
        ]);
        expect(g.external).toHaveLength(0);
        expect(g.included.join(' ')).toContain('pull-ups');
      }
    });

    it('wires each ADXL335 axis straight to its own analog input from 3Vo', () => {
      const g = guide('adxl335');
      expect(g.connections.map((c) => [c.from.label, c.to.label])).toEqual([
        ['GND', 'GND'],
        ['3Vo', '3V3'],
        ['Xout', esp ? 'GPIO1' : 'PA0'],
        ['Yout', esp ? 'GPIO2' : 'PA1'],
        ['Zout', esp ? 'GPIO4' : 'PA2'],
      ]);
      expect(g.external).toHaveLength(0);
      expect(g.included.join(' ')).toContain('0.1 µF');
    });

    it('keeps 1-Wire data tied to the supply through the calculated pull-up', () => {
      const g = guide('ds18b20');
      expect(g.connections[2]).toMatchObject({ from: { label: 'DQ' }, to: { label: esp ? 'GPIO4' : 'PA3' } });
      expect(g.connections[3]).toMatchObject({
        from: { label: 'DQ' },
        to: { label: '3V3' },
        part: { value: 4700 },
      });
    });

    it('only permits direct echo on the tolerant capture pin', () => {
      const g = guide('hc-sr04');
      expect(g.connections[2].to.label).toBe(esp ? 'GPIO4' : 'PA3');
      expect(g.connections.slice(3).map((c) => [c.from.label, c.part?.id, c.to.label])).toEqual(
        esp
          ? [
              ['ECHO', 'R1', 'Shared row'],
              ['Shared row', 'R2', 'GND'],
              ['Shared row', undefined, 'GPIO5'],
            ]
          : [['ECHO', undefined, 'PA10']],
      );
      if (!esp) expect(g.firmware.join(' ')).toContain('internal pulls off');
    });

    it('uses only the external network on the assembled heart monitor', () => {
      const g = guide('ad8232');
      expect(g.hardware).toContain('SEN-12650');
      expect(g.external.every((p) => ['R1', 'R2', 'Rs', 'Cf'].includes(p.id))).toBe(true);
      expect(g.connections[2].from.label).toBe('OUTPUT');
      expect(g.preparation[0]).toContain('electrodes disconnected');
    });
    it('rejects a design calculated for a different board', () => {
      const other = mcus.find((m) => m.id !== mcu.id)!;
      expect(wiringGuide(design(byId('lm35'), other), mcu)).toBeNull();
    });
  });
}
