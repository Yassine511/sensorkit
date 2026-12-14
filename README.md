# SensorKit (working name)

Pick a sensor, your MCU and your supply: get the wiring, divider / level shifter, analog filters with real part values, and the signal before and after each filter. Every number links to the datasheet page it came from.

- Design brief and engineering math: [docs/DESIGN.md](docs/DESIGN.md)
- First 10 sensors with sources: [docs/SENSORS.md](docs/SENSORS.md)

## Download

**Android:** [SensorKit APK](https://expo.dev/artifacts/eas/UubNQzLQN7P7Bvxt6ccJ6GYeoqgP3mw2FW5Be5XL5dI.apk) ([build page with QR code](https://expo.dev/accounts/yassine123456777/projects/sensorkit/builds/2fafba32-82f8-44be-b076-b3ef95a0504d)). Open the link on the phone and allow installs from your browser when Android asks.

## Screenshots

**Sensors, wiring and the Filter Lab.** Pick a sensor from the library, see the circuit drawn from the design and tap any part for why it is there, the formula that sized it and the datasheet page it comes from. The Filter Lab steps through each filter stage on a synthetic signal.

<p>
  <img src="docs/screenshots/sensors-light.png" alt="Sensor library in light mode: default board card for the ESP32-S3, search, category filter and sensors with verification badges" width="32%">
  <img src="docs/screenshots/wiring-ad8232-light.png" alt="AD8232 wiring with capacitor LP-C2 selected: its role, sizing formula and the datasheet page it comes from" width="32%">
  <img src="docs/screenshots/filters-light.png" alt="AD8232 Filter Lab, stage 3 of 7: Sallen-Key low-pass with input, clean and output traces and the SNR before and after" width="32%">
</p>

**Dark mode:**

<p>
  <img src="docs/screenshots/sensors-dark.png" alt="Sensor library in dark mode" width="32%">
  <img src="docs/screenshots/wiring-lm35-dark.png" alt="LM35 wiring in dark mode with divider resistor R1 selected and its divider formula" width="32%">
  <img src="docs/screenshots/filter-lab-dark.png" alt="AD8232 Filter Lab in dark mode: best candidate among the swept filters, with output SNR against the full chain" width="32%">
</p>

All signals in the app are synthetic and labelled as such. Screenshots are from the web build at phone size (`npm run mobile`, then `w`).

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
