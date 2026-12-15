# First 10 sensors: sourced key specs

All values come from the JSON files in `packages/sensor-db/data/sensors/`, which carry the page and table for every number. Read on 2026-12-04. "±" values are stored as magnitudes.

| Sensor | Supply | Output | Key interface facts | Source (rev., pages) | Status |
|---|---|---|---|---|---|
| **TI LM35** | 4–30 V (abs max −0.2…35 V) | 10 mV/°C (9.8–10.2), 0 V at 0 °C | ±0.4 typ / ±1 max °C at 25 °C; 56 µA typ (80 max) at 5 V; drives 50 pF unbuffered; damper 75 Ω + 1 µF | [SNIS159H, Dec 2017](https://www.ti.com/lit/ds/symlink/lm35.pdf) pp. 1, 4, 8, 14 | verified |
| **ADI TMP36** | 2.7–5.5 V | 0.5 V + 10 mV/°C; 750 mV at 25 °C; range 0.1–2.0 V | G grade ±1/±3 °C at 25 °C; ≤ 50 µA; load ≤ 50 µA; 750 Ω series + 0.1 µF bypass for cables | [Rev. F](https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf) (mirror) pp. 3, 8, 17 | partial |
| **Vishay NTCLE100E3 10 kΩ** | passive | R25 = 10 kΩ (±2/3/5 %), B25/85 = 3977 K ±0.75 % | −40…125 °C; δ = 7 mW/K; τ = 15 s; S-H Mat A: A1 = 3.354016e-3, B1 = 2.569850e-4, C1 = 2.620131e-6, D1 = 6.383091e-8 | [doc 29049, 07-May-2025](https://www.vishay.com/docs/29049/ntcle100.pdf) pp. 1, 2, 4 | verified |
| **Interlink FSR 402** | passive | R falls with force; > 10 MΩ unloaded | 0.2–20 N typ; repeatability ±2 % (part), ±6 % (batch); rise < 3 µs; divider VOUT = RM·V+/(RM+RFSR) | [PDS-10004-C](https://www.interlinkelectronics.com/downloads/datasheets/fsr-400-series-datasheet.pdf) pp. 2–3 | verified |
| **Sharp GP2Y0A21YK0F** | 4.5–5.5 V, 30 mA typ (40 max) | analog, 0.4 V typ at 80 cm; ΔV 1.9 V typ (10→80 cm) | 10–80 cm; update every 38.3 ± 9.6 ms; ≥ 10 µF bypass; non-monotonic below ~7 cm | [E4-A00201EN](https://global.sharp/products/device/lineup/data/pdf/datasheet/gp2y0a21yk_e.pdf) pp. 3–6 | verified |
| **ADI AD8232** | 2.0–3.5 V, 170 µA typ | biopotential around REFOUT | in-amp G = 100; CMRR ≥ 80 dB; ±300 mV electrode offset; HPF f = 100/(2πRC); cardiac 0.5–40 Hz, G = 1100, all 11 filter parts of Fig. 66 stored (HP 0.48 Hz, Sallen-Key LP 41 Hz, Q 0.77) | [Rev. A](https://www.analog.com/media/en/technical-documentation/data-sheets/ad8232.pdf) (mirror) pp. 3–4, 21–25 | partial |
| **MyoWare 2.0** | 2.27–5.47 V | RAW at Vs/2; RECT, ENV 0–Vin | G = 200 (RAW); HP 20.8 Hz, LP 498.4 Hz (1st order); envelope 3.6 Hz; CMRR 140 dB | [Advanced Guide v12](https://myoware.com/wp-content/uploads/2022/03/MyoWare_v2_AdvancedGuide-Updated.pdf) p. 1 | partial |
| **TDK MPU-6050** | VDD 2.375–3.46 V; VLOGIC 1.71 V…VDD | I²C 0x68/0x69, 400 kHz | 131 LSB/(°/s), 16384 LSB/g; accel noise 400 µg/√Hz; DLPF 5–260 Hz; V_IH = 0.7·VLOGIC; 3.9 mA | PS Rev. 3.1 pp. 12–15; RM Rev. 4.0 p. 13 (mirrors) | partial |
| **ADI ADXL335** (Adafruit 163) | 1.8–3.6 V (3Vo); board Vin up to 5 V | ratiometric analog, 300 mV/g typ at 3 V, 0 g at VS/2 | ±3 g min; R_FILT 32 kΩ ±15 %; board 0.1 µF → 50 Hz; noise 150 µg/√Hz X/Y, 300 Z | [Rev. A](https://www.analog.com/media/en/technical-documentation/data-sheets/ADXL335.pdf) (mirror) pp. 3–4, 11–12; Adafruit product page | partial |
| **ADI MAX30102** (DFRobot SEN0518) | module 3.3–5 V, < 15 mA; chip VDD 1.7–2.0 V | I²C 0x57, HR and SpO₂ from the on-board MCU | chip 400 kHz, 18-bit ADC, red 660 nm, IR 880 nm; module pull-ups 10 kΩ to VCC | [19-7740 Rev 1](https://www.analog.com/media/en/technical-documentation/data-sheets/MAX30102.pdf) (DFRobot copy) pp. 2–5; SEN0518 wiki and schematic V1.0 | partial |

## What "partial" means here
The values were read from a real manufacturer PDF, but either from an older revision or mirror (analog.com and the TDK site did not respond from this network), or with a known gap such as MyoWare's unit-less input impedance. Before launch, each partial entry needs a check against the current revision. ADXL335 and MAX30102 were read on 2026-12-15 from mirror copies of the manufacturer PDFs.

## Known gaps
- MyoWare guide prints input impedance as "800" without a unit, so it is not stored.
- FSR and Sharp transfer curves are graph-only "reference" data; the app treats them as calibration-required.
- Adafruit publishes no ADXL335 schematic, so its regulator part is unconfirmed. DFRobot gives no refresh period or I²C speed limit for the SEN0518's on-board MCU.
