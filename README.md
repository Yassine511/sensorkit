# SensorKit

Choose your sensor and development board, then follow one connection at a time. Tap the photo to inspect the pins. The parts list explains how each component was selected. Filter Lab compares simulated signals before and after each stage.

- [Board variants, guided wiring and photo sources](docs/HARDWARE.md)
- [Design brief and engineering math](docs/DESIGN.md)
- [Initial sensor sources](docs/SENSORS.md)

## Download

The linked Android build predates guided wiring. Use the local development commands below for the current version.

**Android:** [SensorKit APK](https://expo.dev/artifacts/eas/UubNQzLQN7P7Bvxt6ccJ6GYeoqgP3mw2FW5Be5XL5dI.apk) ([build page with QR code](https://expo.dev/accounts/yassine123456777/projects/sensorkit/builds/2fafba32-82f8-44be-b076-b3ef95a0504d)). Open the link on the phone and allow installs from your browser when Android asks.

## Screenshots

The same SGP30 data connection on the ESP32-S3 and STM32F030 boards is shown alongside the library.

<p>
  <img src="docs/screenshots/sensors-light.png" alt="Sensor library with the default ESP32-S3" width="32%">
  <img src="docs/screenshots/wiring-sgp30-light.png" alt="SGP30 data wire to GPIO8 on ESP32-S3" width="32%">
  <img src="docs/screenshots/wiring-sgp30-stm.png" alt="SGP30 data wire to PA10 on STM32F030" width="32%">
</p>

An assembled breakout, a component calculation and a filter stage

<p>
  <img src="docs/screenshots/wiring-ad8232-light.png" alt="AD8232 SparkFun breakout power pins" width="32%">
  <img src="docs/screenshots/cutoff.png" alt="LM35 capacitor and cutoff calculation" width="32%">
  <img src="docs/screenshots/filters-light.png" alt="Filter Lab showing the change in signal-to-noise ratio" width="32%">
</p>

### Dark mode

<p>
  <img src="docs/screenshots/sensors-dark.png" alt="Sensor library in dark mode" width="32%">
  <img src="docs/screenshots/wiring-lm35-dark.png" alt="LM35 resistor R1 between the output and shared breadboard row" width="32%">
  <img src="docs/screenshots/filter-lab-dark.png" alt="Best simulated filter for the AD8232 example" width="32%">
</p>

Screenshots are from the exported web app at phone size. All signals are synthetic.

## Layout
| Path | What |
|---|---|
| `packages/engine` | Pure TypeScript computation core: E-series, dividers + ADC settling, resistive sensors (NTC, FSR), scaling/level shifting, Butterworth / Sallen-Key / twin-T realisation, bilinear simulation, anti-alias planning, MSE-optimal sweep + Wiener reference |
| `packages/sensor-db` | Sensor JSON + zod schema. A spec without `{doc, page, where}` fails the tests |
| `packages/sensor-db/data/mcus` | MCU entries (ESP32-S3 first): supply, pin abs-max, I/O thresholds, ADC ranges with their datasheet error, ADC pins |
| `packages/designer` | `design(sensor, mcu, options)`: picks the rail, the ADC range with the smallest error at the sensor pin, divider, pin capacitor, I²C levels / DLPF, checks, firmware settings and a simulation; `runSimulation()` gives each stage, combined, optimal and Wiener curves |
| `apps/mobile` | Expo SDK 58 app (Expo Router): searchable Sensors list → sensor detail (tap-to-explain wiring diagram, parts, before/after curves, checks, sources), plus the Filter Lab |

## Commands (from this folder)
```
npm install
npm test            # engine + database + designer tests
npm run mobile      # start Expo (press a for Android, w for web; iOS via Expo Go)
```

## Adding a sensor
1. Read the manufacturer PDF. Copy numbers with their test conditions, page and table.
2. Add `packages/sensor-db/data/sensors/<id>.json` and register it in `src/index.ts`.
3. `npm test` must pass. If you could not read the datasheet, set status `pending` and leave `specs` empty.

## Adding an MCU
Add `packages/sensor-db/data/mcus/<id>.json` with the specs the validator requires (supplyVoltage, pinVoltageAbsMax, vihFraction, vilFraction, adcBits), its ADC ranges and ADC pins, each with a page reference.

## What the designer will and won't say
- Datasheet facts carry a page reference. Formula results show the formula with the numbers filled in.
- Everything else (corner frequencies, source-impedance limit, fault protection, simulation noise levels) is listed under "Design choices" on the sensor screen and can be changed.
- Sensors whose datasheet has not been read get no design.
