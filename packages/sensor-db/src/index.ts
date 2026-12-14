import { Mcu, Sensor } from './schema';
import esp32s3 from '../data/mcus/esp32-s3.json';
import lm35 from '../data/sensors/lm35.json';
import tmp36 from '../data/sensors/tmp36.json';
import ntc from '../data/sensors/ntcle100e3-10k.json';
import fsr402 from '../data/sensors/fsr-402.json';
import gp2y0a21 from '../data/sensors/gp2y0a21yk0f.json';
import ad8232 from '../data/sensors/ad8232.json';
import myoware from '../data/sensors/myoware-2.json';
import mpu6050 from '../data/sensors/mpu-6050.json';
import adxl335 from '../data/sensors/adxl335.json';
import max30102 from '../data/sensors/max30102.json';
import bme280 from '../data/sensors/bme280.json';
import ds18b20 from '../data/sensors/ds18b20.json';
import sgp30 from '../data/sensors/sgp30.json';
import hcsr04 from '../data/sensors/hc-sr04.json';
import ph4502c from '../data/sensors/ph-4502c.json';
import sen0244 from '../data/sensors/sen0244.json';
import dfr0026 from '../data/sensors/dfr0026.json';
import stm32f030 from '../data/mcus/stm32f030.json';

export * from './schema';

export const rawSensors: unknown[] = [
  lm35, tmp36, ntc, ds18b20, bme280, sgp30, fsr402, gp2y0a21, hcsr04, ph4502c, sen0244, dfr0026, ad8232, myoware, mpu6050, adxl335, max30102,
];

/** Parsed and validated. Throws on the first invalid entry: bad data never reaches the UI. */
export const sensors: Sensor[] = rawSensors.map((s) => Sensor.parse(s));

export const sensorById = (id: string): Sensor | undefined => sensors.find((s) => s.id === id);

export const rawMcus: unknown[] = [esp32s3, stm32f030];
export const mcus: Mcu[] = rawMcus.map((m) => Mcu.parse(m));
export const mcuById = (id: string): Mcu | undefined => mcus.find((m) => m.id === id);
