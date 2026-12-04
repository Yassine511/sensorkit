# SensorKit (working name)

Pick a sensor, your MCU and your supply: get the wiring, divider / level shifter, analog filters with real part values, and the signal before and after each filter. Every number links to the datasheet page it came from.

- Design brief and engineering math: [docs/DESIGN.md](docs/DESIGN.md)
- First 10 sensors with sources: [docs/SENSORS.md](docs/SENSORS.md)

## Screenshots

**Interactive wiring.** The schematic is drawn from the design. Tap any part to see why it is there, the formula that sized it and the datasheet page it comes from.

<p>
  <img src="docs/screenshots/wiring-ad8232-light.png" alt="AD8232 wiring: sensor, 2-pole high-pass and Sallen-Key low-pass filter blocks, divider into the ESP32-S3, with capacitor LP-C2 selected and its sizing rule shown below" width="49%">
  <img src="docs/screenshots/wiring-lm35-dark.png" alt="LM35 wiring in dark mode: 5 V rail, divider R1/R2, anti-alias capacitor Cf into ESP32-S3 GPIO1, with R1 selected and its divider formula shown below" width="49%">
</p>

**Sensors, filters and the Filter Lab**, in light and dark mode:

<p>
  <img src="docs/screenshots/sensors-light.png" alt="Sensors list in light mode with search, category filters and verification badges" width="24%">
  <img src="docs/screenshots/filters-light.png" alt="AD8232 filters card: synthetic-signal notice, stage picker, SNR before and after, and noisy, clean and filtered traces" width="24%">
  <img src="docs/screenshots/sensors-dark.png" alt="Sensors list in dark mode" width="24%">
  <img src="docs/screenshots/filter-lab-dark.png" alt="Filter Lab in dark mode: combined chain and optimal sweep with output SNR and gain over the input" width="24%">
</p>

All signals in the app are synthetic and labelled as such. Screenshots are from the web build (`npm run mobile`, then `w`).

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
