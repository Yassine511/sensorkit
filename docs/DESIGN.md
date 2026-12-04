# SensorKit design brief (working name)

**Status:** brainstorm v0.1, 2026-12-04. The engine and data model below are scaffolded in this repo and pass their tests.
**One-line pitch:** pick a sensor, your microcontroller and your supply. The app gives you the wiring, the divider or level shifter, the analog filters with real part values, and shows what the signal looks like before and after each filter. Every number links back to the datasheet page it came from.

---

## 1. Product scope

### 1.1 The problem
Wiring a sensor today means opening a 30–60 page PDF, finding 5 numbers (supply range, output range, output impedance, bandwidth, logic levels), then doing the same small calculations again: a divider for the ADC, a level shifter for I²C, an RC or Sallen-Key filter, an anti-alias check. Students and junior engineers get these wrong in predictable ways:
- a 5 V output straight into a 3.3 V ADC pin,
- a 100 kΩ divider feeding a SAR ADC (sample capacitor never settles),
- no anti-alias filter at all,
- a passive RC stage loading the stage before it.

### 1.2 What the app does (MVP)
1. **Sensor card**: the 10–15 numbers that matter, each with document, revision, page and table. Nothing is shown that is not sourced.
2. **Interface engine**: given sensor + supply + MCU ADC, it computes
   - divider / scaling / offset network (or says "connect directly"),
   - digital level compatibility (I²C pull-up rail or a bidirectional shifter),
   - recommended analog filters (RC, Sallen-Key, twin-T notch) with E-series parts and the *actual* corner after rounding,
   - anti-alias order for the chosen sample rate and resolution.
3. **Wiring diagram**: an interactive schematic built from the engine's netlist. Tap a part to see why it is there and the formula that sized it.
4. **Filter Lab**: time-domain plots, spectrum and Bode for the raw signal, each filter alone, the full chain, the MSE-optimal chain, and a Wiener reference. Signals are synthetic and labelled as such.

### 1.3 Non-goals (for now)
- Not a medical device. Biopotential front ends (AD8232, MyoWare) are educational; the AD8232 datasheet itself states its circuits are not complete regulatory designs (Rev. A p. 25).
- Not a datasheet host. We store numbers and citations, not PDFs (copyright). The app links to the manufacturer.
- No PCB layout, no firmware generation in v1 (firmware snippets are a good v2).

### 1.4 Who it is for
1. ECE students in labs and senior projects (first market, reachable through the university).
2. Makers and hobbyists.
3. Junior hardware engineers who want a fast sanity check.

---

## 2. Trust model (the core of the product)

A wrong number here burns a board, or worse, so trust has to be designed in from the start, not added later.

| Rule | How it is enforced |
|---|---|
| Every numeric spec carries `{doc, page, where}` | zod schema; the test suite fails on any spec without `ref` |
| Test conditions travel with the number | `conditions` field, copied verbatim ("VS = 5 V, 25 °C") |
| min / typ / max are kept separate | engine uses **max/min for safety checks** and typ only for display |
| Unread datasheet means no numbers | status `pending` must have empty `specs` (enforced) |
| Revision drift is visible | `revision`, `readFrom` (mirror), `supersededCheck` fields; status `partial` when an older revision was read |
| IC is not the same as a breakout board | `level: ic | module | component`; modules need their own schematic as a source |
| Graph-only data is not turned into numbers | FSR force curve and Sharp distance curve are `notes`, not specs |

Later: a second-person review for every new sensor (two-key rule), and a "report a wrong value" button that links to the exact spec.

---

## 3. Architecture and stack

```
Project/
├─ packages/engine      pure TypeScript, no UI, no network → runs offline on the phone, on web, and in tests
├─ packages/sensor-db   JSON sensor files + zod schema + validator tests
├─ apps/mobile          Expo (SDK 58) + Expo Router + react-native-svg
└─ docs/                this brief, sensor list
```

### 3.1 Why Expo / React Native over Flutter

| | Expo + TypeScript (chosen) | Flutter |
|---|---|---|
| Engine shared with web app and tests | Same TS code everywhere | Dart engine; a separate port for the web/backend |
| iOS builds without a Mac | EAS cloud builds | Needs a Mac (or a CI service) for iOS |
| Plotting | react-native-svg now; Skia later if needed | Excellent built-in canvas |
| Team ramp-up | JS/TS is common among ECE students | Dart is new for most |
| Over-the-air DB/engine updates | expo-updates | Possible but less turnkey |

Flutter would draw large plots more smoothly. The engine already decimates to about 600 points per trace, so react-native-svg is fast enough for now. If it isn't, `@shopify/react-native-skia` is the upgrade path without leaving React Native.

### 3.2 Data flow
`sensor-db` (validated at import) → user picks MCU + supply → `engine` computes a **design** (netlist + stages + checks) → UI renders the wiring diagram and the plots from that same object, so the schematic and the simulation cannot disagree.

---

## 4. Interface math (implemented in `packages/engine`)

### 4.1 Voltage divider into an ADC (`divider.ts`)
Vin → R1 → node → R2 → GND, ADC on the node.

- Ideal ratio: k = R2 / (R1 + R2).
- With ADC input resistance R_in: R2' = R2 ‖ R_in, so k' = R2' / (R1 + R2').
- The ADC sees a Thévenin source R_th = R1 ‖ R2'.
- **Worst case with tolerance t** (R1 low, R2 high): k_max = R2(1+t) / (R2(1+t) + R1(1−t)). The engine requires Vin_max · k_max ≤ V_FS, so the pin is safe even with unlucky resistors.
- **Search:** all E24 pairs from 100 Ω to 1 MΩ. Keep the pairs that satisfy the constraints (k ≤ target, R_th ≤ limit, I ≤ limit, worst case ≤ FS). Rank by how much of the ADC range they use.
- *Worked example (tested):* 5 V into a 3.3 V ADC with 2 % headroom gives R1 = 8.2 kΩ, R2 = 15 kΩ, k = 0.6466, worst-case Vout = 3.256 V, R_th = 5.3 kΩ.

**Why R_th matters: SAR settling.** The sample capacitor C_sh charges through R_th: V(t) = V(1 − e^(−t/τ)), τ = (R_th + R_sw)·C_sh. For the error to fall below ½ LSB of an N-bit ADC:

e^(−t/τ) ≤ 2^−(N+1)  ⇒  t ≥ τ (N+1) ln 2

**Reservoir capacitor.** A capacitor C_ext on the node shares charge with C_sh. The node moves by ΔV/V = C_sh / (C_ext + C_sh). Keeping that below ½ LSB requires C_ext ≥ C_sh (2^(N+1) − 1). The same capacitor also forms a low-pass with R_th at fc = 1/(2π R_th C_ext). The engine reports it as a filter too.

> The MCU's sampling capacitance and recommended source impedance are **MCU datasheet facts**. They belong in a sourced MCU database (next milestone), not in code defaults. The 10 kΩ default is a placeholder that the UI must flag.

### 4.2 Resistive sensors (`resistive.ts`)
Sensor on top, fixed R_f to ground: Vout = Vs · R_f / (R_f + R_s).

**Best R_f.** The swing over [R_min, R_max] is ΔV(R_f) = Vs [R_f/(R_f+R_min) − R_f/(R_f+R_max)]. Setting the derivative to zero:

R_min/(R_f+R_min)² = R_max/(R_f+R_max)²  ⇒  √R_min (R_f+R_max) = √R_max (R_f+R_min)  ⇒  **R_f = √(R_min R_max)**

This is the geometric mean. For an FSR calibrated to 1 kΩ to 100 kΩ, R_f = 10 kΩ uses 81.8 % of Vs (tested).

**NTC models.**
- B model: R(T) = R25 exp[B(1/T − 1/T25)].
- Vishay extended Steinhart–Hart (doc 29049 p. 4): 1/T = A1 + B1 ln(R/R25) + C1 ln² + D1 ln³.
- *Check against the datasheet (tested):* with material A coefficients, R = 32.55 kΩ gives 0.0 °C, which matches Vishay's own worked example on p. 4.

**Self-heating.** I = Vs/(R_f + R_ntc), P = I² R_ntc, ΔT = P/δ. Vishay gives δ = 7 mW/K (p. 1). With 3.3 V, 10 kΩ + 10 kΩ, P = 272 µW, so ΔT ≈ 0.04 K. This is negligible, but the app computes it anyway because a 1 kΩ R_f at 5 V makes it about 8× worse.

**Sensitivity** (B model, NTC on top): dV/dT = Vs R_f R B / ((R_f + R)² T²).

### 4.3 Scaling, offset and level shifting (`scaling.ts`)
Any linear map from the sensor range [a, b] to the ADC window [c, d] is affine: Vout = G·Vin + V_off, with G = (d−c)/(b−a) and V_off = c − G·a. The sign of G − 1 and of V_off picks the topology:

| Case | Topology | Design equations |
|---|---|---|
| G ≤ 1, V_off ≈ 0 | divider | §4.1 |
| G ≤ 1, V_off > 0 | 3 resistors to V_ref | G = g_a/Σg, V_off = V_ref g_b/Σg; feasible iff G + V_off/V_ref ≤ 1 |
| G > 1, V_off ≤ 0 | non-inverting op-amp, R_g returned to V_r | G = 1 + R_f/R_g, V_r = −V_off/(G−1) |
| bipolar AC signal | AC coupling + mid-supply bias | fc = 1/(π C R_b) for two equal R_b |

*Example (tested):* TMP36 output range 0.1–2.0 V (Rev. F p. 3) mapped to 0–3.3 V needs G = 1.737 with V_r = 0.236 V. That is a single-supply op-amp stage. The app should also show that you can skip the stage and lose about 0.8 bits.

**I²C (open-drain).** The pull-up rail sets the bus high level. Pulling up to the lower rail works if it still meets the higher side's V_IH. For example, the MPU-6050 V_IH is 0.7·VLOGIC (PS p. 15). Otherwise use a MOSFET bidirectional shifter (NXP AN10441 topology). A 5 V MCU with V_IH = 0.7·VDD = 3.5 V cannot read a 3.3 V pull-up reliably, so the engine says "shifter".

---

## 5. Filters (`filters/`)

### 5.1 One representation for everything
Every filter is a cascade of first- and second-order sections in s:
H(s) = Π (b0 + b1 s + b2 s²)/(a0 + a1 s + a2 s²).

Buffered hardware stages multiply, so "each filter alone", "combined" and "optimal" are just different section lists. The Bode plot, the time simulation and the schematic all come from the same list.

### 5.2 Realisation with real parts (`realize.ts`)
- **RC:** fc = 1/(2πRC). Capacitors come from E6 (100 pF–10 µF) and the resistor is snapped to E96. Among candidates the engine picks the smallest fc error with R near the middle of 1 kΩ–1 MΩ.
- **Unity-gain Sallen–Key low-pass** (R1, R2 in series; C1 to output, C2 to ground). Node analysis gives
  H(s) = 1 / (s² R1R2C1C2 + s C2(R1+R2) + 1), ω0 = 1/√(R1R2C1C2), Q = √(R1R2C1C2) / (C2(R1+R2)).
  With R1 = R2: **Q = ½√(C1/C2)**, so C1/C2 = 4Q² (= 2 for Butterworth).
- **Unity-gain Sallen–Key high-pass** (C1, C2 in series; R1 to output, R2 to ground). Derived in `realize.ts`:
  H(s) = s² / (s² + s(C1+C2)/(C1C2R2) + 1/(R1R2C1C2)). With C1 = C2: **Q = ½√(R2/R1)**.
- **Butterworth order N:** poles at ωc e^(jθk), θk = π/2 + (2k−1)π/2N. Each conjugate pair is a biquad with Q = 1/(2cos φ). Odd N adds one real pole as an RC stage. Tested: N = 2 gives Q = 0.7071; N = 4 gives Q = 1.3066 and 0.5412.
- **Twin-T notch:** R, R, R/2 and C, C, 2C give f0 = 1/(2πRC) with passive Q = ¼. A Q of ¼ is broad, so the engine shows how much ECG content it removes around the mains frequency. Note: 2C rarely lands on a standard value; use two C in parallel.
- **The engine always reports the snapped f0 and Q** next to the ideal ones. In the Filter Lab: the SK low-pass at 40 Hz realises as R = 10.2 kΩ, C1 = 560 nF, C2 = 270 nF, giving f0 = 40.1 Hz, Q = 0.720.

### 5.3 Simulating analog filters on a phone (`discrete.ts`)
Use the bilinear transform with **per-section prewarping**: s = K(1 − z⁻¹)/(1 + z⁻¹), K = ω_p / tan(ω_p T/2).

The digital response then equals the analog one exactly at each section's ω_p (unit-tested to 6 decimals). Elsewhere frequencies warp as ω_d = (2/T) atan(ω_a T/2), so the simulation runs at ≥ 20× the highest corner (≥ 1 kHz). With that oversampling the warping is negligible in the plotted band.

Second-order coefficients, after multiplying by (1+z⁻¹)²:
β0 = b0 + b1K + b2K², β1 = 2b0 − 2b2K², β2 = b0 − b1K + b2K²

The same formulas apply to a with α0 for normalisation. The filters run as cascaded transposed direct-form II sections, initialised to steady state so the plot has no start-up step.

### 5.4 Anti-aliasing (`antialias.ts`)
The first frequency that folds into the band [0, f_b] is f_a = fs − f_b, not fs/2. For an interferer of amplitude A to land below ½ LSB of an N-bit converter with full scale V_FS:

Att(f_a) ≥ 20 log10( A / (V_FS / 2^(N+1)) ) dB

For a full-scale sine this is about 6.02·N dB (72.2 dB at 12 bits).

A Butterworth gives Att(f) = 10 log10(1 + (f/fc)^2N), so N ≥ log10(10^(Att/10) − 1) / (2 log10(f_a/fc)).

*Example (tested):* ECG band 40 Hz, fs = 500 Hz, 12 bits, fc = 60 Hz gives f_a = 460 Hz and N = 5. That order is impractical in hardware, and the app should say so and propose the real fix: oversample (fs ↑), use a lower-amplitude interferer assumption, or filter digitally after a modest analog stage. This trade-off is the kind of reasoning the app should teach.

---

## 6. Simulation and "optimal"

### 6.1 Signals are synthetic and labelled
`signals.ts` generates seeded, reproducible scenarios: an illustrative ECG (Gaussian-bump model in the spirit of McSharry et al. 2003), respiration baseline wander, mains hum at the **user's mains frequency (50 or 60 Hz)** with odd harmonics, white noise, and band-limited burst EMG. The UI prints "SYNTHETIC SIGNAL" on every plot. Later, users can import a real recording (CSV from their own ADC), which is the most convincing demo.

### 6.2 Definition of optimal
For a scenario with known clean s[n] and input x[n] = s[n] + v[n], and a family F of buildable filters:

h* = argmin over h ∈ F of [ min over 0 ≤ ℓ ≤ L of (1/M) Σn (y_h[n+ℓ] − s[n])² ]

- **Mean-squared error after the best pure delay ℓ.** Every causal analog filter delays the signal; latency is not counted as error.
- The start-up transient (first second) is excluded.
- **Reference bound:** the non-causal Wiener filter H_W = S_ss/(S_ss + S_vv) with smoothed PSDs. It is not buildable with RC parts. It shows how much any linear filter could still gain.

*Result on the default ECG scenario, 50 Hz mains (tested; shown in the app):*

| Filter | Output SNR |
|---|---|
| Input | −5.7 dB |
| HP 0.5 Hz alone | 0.2 dB |
| LP 40 Hz alone | −5.1 dB |
| Twin-T 50 Hz alone | −5.0 dB |
| Datasheet cardiac corners (2-pole HP 0.5 Hz + 2-pole LP 40 Hz, Butterworth Q assumed) | 3.6 dB |
| **Sweep optimum:** 2-pole HP 1 Hz + 4-pole LP 25 Hz, no notch | **5.6 dB** |
| Wiener reference | 6.8 dB |

Reading the result: the optimiser drops the notch because a 4th-order 25 Hz low-pass already attenuates 50 Hz by about 24 dB, without the notch's damage to the signal around 50 Hz. **MSE is not a clinical criterion.** A 25 Hz corner smooths QRS edges. The app must show the criterion next to the winner, and let the user add constraints (for example "LP ≥ 40 Hz") that shrink F.

---

## 7. Interactive views (next UI milestone)
- **Wiring diagram:** generated from the engine netlist with react-native-svg: sensor block, supply rails, divider, op-amp stages, MCU pin. Tapping a part shows its value, its tolerance effect, and the formula from §4–5 that set it. Wires turn red when a check fails (pin over-voltage, R_th too high).
- **Curves:** toggles for each stage, the combined chain, optimal and Wiener; time, spectrum (`fft.ts`) and Bode views; sliders for fc and order with a live SNR readout. The Filter Lab already has the time and Bode parts.

---

## 8. Data model (`packages/sensor-db/src/schema.ts`)
```
Sensor { id, name, manufacturer, category, measurand, level: ic|module|component,
         output: analog-voltage{ratiometric} | resistive | analog-biopotential{referencedTo} | digital-i2c{addresses7bit},
         verification { status: verified|partial|pending, checkedOn, notes },
         sources { key → { title, publisher, docNumber, revision, url, readFrom?, readOn, supersededCheck? } },
         specs   { key → { min?, typ?, max?, unit, conditions?, note?, ref { doc, page, where } } },
         referenceCircuits [ { name, description, components[], ref } ],
         notes [ { text, ref? } ] }
```
Next tables, with the same sourcing rules:
- `mcu`: ADC bits, V_ref options, sample capacitance, recommended source impedance, pin abs-max, V_IH/V_IL. ESP32, ATmega328P (Uno), RP2040, STM32 are the obvious first four.
- `module`: a breakout board that wraps an IC with regulator, pull-ups and filters.

---

## 9. The first 10 sensors
See `docs/SENSORS.md` for the sourced table. They were chosen so that each one exercises a different part of the engine:

| # | Sensor | Engine feature it exercises | Status |
|---|---|---|---|
| 1 | TI LM35 | analog out, capacitive-load damper, negative-temperature pull-down | verified |
| 2 | ADI TMP36 | offset + gain scaling to the ADC window | partial (Rev. F) |
| 3 | Vishay NTCLE100E3 10 kΩ | resistive divider, √(RminRmax), Steinhart–Hart, self-heating | verified |
| 4 | Interlink FSR 402 | resistive divider with a user-calibrated range | verified |
| 5 | Sharp GP2Y0A21YK0F | 5 V output into a 3.3 V ADC (divider), stair-step sampling, 10 µF bypass | verified |
| 6 | ADI AD8232 | biopotential chain, HP/LP/notch, the full Filter Lab | partial (Rev. A) |
| 7 | MyoWare 2.0 | EMG band-pass 20.8–498.4 Hz, envelope 3.6 Hz | partial (unit missing on Z_in) |
| 8 | TDK MPU-6050 | I²C level shifting, on-chip DLPF table, digital vs analog filtering | partial (Rev. 3.1) |
| 9 | ADI ADXL335 | expected (to confirm): ratiometric analog output, capacitor-set bandwidth | **pending** (datasheet not reachable today) |
| 10 | ADI MAX30102 | expected (to confirm): PPG, separate LED supply, low-voltage I²C | **pending** (datasheet not reachable today) |

---

## 10. Open questions for the team
1. **Name.** "SensorKit" is a placeholder.
2. **MCU list.** ESP32-S3 is in (datasheet v2.2). Which boards come next (Arduino Uno / ATmega328P, STM32, RP2040)? Each one needs a sourced ADC entry.
3. **Scope of the engine.** Does your teammate want the engine to also emit firmware (sample rate, digital IIR coefficients for the MCU)? The bilinear code already produces them.
4. **Modules vs ICs.** Students wire GY-521 / SparkFun boards, not bare ICs. Do we add module entries in v1? This needs the board schematics as sources.
5. **Business model.** Free for students (university pilot), paid "pro" for custom sensors and BOM export? Worth deciding before the data-entry workflow is built.

## 10b. How `design()` decides (ESP32-S3 example)
1. **Rail.** Lowest board rail inside the sensor's supply range (LM35 needs ≥ 4 V and the Sharp ≥ 4.5 V, so both get 5 V).
2. **ADC range.** For each attenuation setting in Table 5-6, size the divider (if needed) and refer the datasheet total error back to the sensor pin: e_in = e_ADC / k. Pick the smallest e_in. Example: LM35 at 5 V → ATTEN1 with 6.8 kΩ / 16 kΩ, ±8.6 mV ≈ ±0.85 °C at the sensor, versus ±7.0 °C on the widest range (ATTEN3).
3. **Fault protection (design choice, on by default).** If the sensor output ever reaches its own rail, k_max · V_rail ≤ 3.6 V (pin abs-max, Table 5-1).
4. **Load limits from the sensor.** TMP36 may source 50 µA, so R1 + R2 ≥ 2.0 V / 50 µA = 40 kΩ; AD8232 swing is specified into 50 kΩ.
5. **Pin capacitor.** C = 1/(2π·R_th·f_c), f_c a labelled choice per sensor; checked against the signal band, the 100 nF the datasheet measured the error table with, pin leakage × R_th, and mains attenuation.
6. **Resistive sensors.** Search every E24 fixed resistor, both orientations, every ADC range: worst-case error over the range = e_ADC / min|dV/dT| + self-heating (NTC, δ from the datasheet), or e_ADC / swing (FSR, whose curve is graph-only). Divider current ≤ 1 mA (choice).
7. **I²C.** Level compatibility from both V_IH figures; DLPF_CFG from the register-map table as the narrowest setting that passes the chosen band; SMPLRT_DIV for ≥ 4× that band.
8. **Simulation.** Each stage alone, combined, the best of a sweep (min MSE against the clean synthetic signal), and the non-causal Wiener reference. Run lazily when the plot is shown.

## 11. Roadmap
1. ✅ Engine core, sensor schema with enforced sourcing, Expo shell with Sensors and Filter Lab screens.
2. Read ADXL335 and MAX30102 datasheets, then re-check TMP36, AD8232 and MPU-6050 against the current revisions.
3. ✅ MCU table (ESP32-S3, sourced) → `design(sensor, mcu)` in `packages/designer` for the 8 readable sensors.
4. ✅ Wiring diagram rendered from the design chain; tap a part for its reason, formula and source.
5. Filter Lab controls (sliders, constraints, spectrum view, CSV import).
6. Review workflow for adding sensors; OTA database updates.
