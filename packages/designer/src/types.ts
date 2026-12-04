import type { SSection } from '@sensorkit/engine';
import type { Mcu, Sensor } from '@sensorkit/sensor-db';

export interface SourceLink {
  doc: string;
  page: number;
  where: string;
  /** Which part this reference belongs to: sensor or MCU. */
  of: 'sensor' | 'mcu';
}

export interface Check {
  level: 'ok' | 'info' | 'warn' | 'error';
  text: string;
  ref?: SourceLink;
}

export interface Part {
  id: string;
  kind: 'R' | 'C' | 'opamp' | 'module';
  value?: number;
  unit?: 'Ω' | 'F';
  role: string;
  /** Plain-language reason plus the formula that sized it. */
  why: string;
  formula?: string;
  ref?: SourceLink;
}

/** Ordered elements from the sensor (left) to the MCU (right); the UI draws the schematic from this. */
export type ChainElement =
  | { kind: 'rail'; volts: number; label: string }
  | { kind: 'sensor'; label: string; pin: string }
  | { kind: 'bypass'; partId: string }
  | { kind: 'resistive-divider'; sensorLabel: string; fixedPartId: string; sensorOnTop: boolean }
  | { kind: 'divider'; r1PartId: string; r2PartId: string }
  | { kind: 'series-r'; partId: string }
  | { kind: 'shunt-c'; partId: string }
  | { kind: 'onboard-filter'; label: string }
  /** A filter the user builds from listed parts (drawn as a block; tap a part id). */
  | { kind: 'filter-block'; label: string; partIds: string[] }
  | { kind: 'mcu-pin'; label: string; fn: 'adc' | 'i2c' }
  | { kind: 'i2c-bus'; label: string; pullUpRail: number | null; shifter: boolean; pullUpPartId: string };

export interface SimStage {
  id: string;
  label: string;
  sections: SSection[];
  /** true for filtering that happens inside the sensor/module (not user hardware). */
  onboard?: boolean;
}

export interface Simulation {
  fs: number;
  duration: number;
  unit: string;
  description: string;
  /** Builds the scenario at the ADC node (volts), deterministic. */
  build: () => { clean: Float64Array; noisy: Float64Array };
  stages: SimStage[];
  /** Filter family swept for the "optimal" curve. */
  sweep: { label: string; params: Record<string, number>; sections: SSection[] }[];
  bandHz: number;
}

export interface DesignOptions {
  mainsHz: 50 | 60;
  /** Rails available on the board, e.g. [3.3, 5] for an ESP32-S3 devkit on USB. */
  rails: number[];
  /** ADC sample rate the firmware will use. */
  sampleRateHz?: number;
  /** Size dividers so that even the sensor's own supply rail cannot exceed the pin's abs-max. Default true. */
  protectAgainstSupplyFault?: boolean;
  /** Temperature range of interest for thermistors (°C). Default 0..100. */
  ntcRangeC?: [number, number];
  /** Calibrated FSR resistance range (Ω). There is no datasheet value: the user must measure. */
  fsrRangeOhm?: [number, number];
  /** MyoWare output used. */
  myowareOutput?: 'ENV' | 'RAW';
  /** Signal bandwidth of interest for the IMU (Hz). */
  imuBandHz?: number;
}

export interface Design {
  sensorId: string;
  mcuId: string;
  status: 'ok' | 'warnings' | 'blocked';
  summary: string;
  rail?: number;
  adc?: { setting: string; vMax: number; totalError: number; ratio: number; inputReferredError: number; pinHint: string };
  parts: Part[];
  chain: ChainElement[];
  checks: Check[];
  /** Design choices (not datasheet facts) the user can change. */
  assumptions: string[];
  simulation?: Simulation;
  /** Plain-language firmware settings this design relies on. */
  firmware: string[];
}

export type { Mcu, Sensor };
