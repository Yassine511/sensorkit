/**
 * Plain-language lessons for each kind of filtering stage. Every Filter Lab
 * step on a sensor page reads one of these: what the stage does, what it
 * costs, and the formula behind it (mini-TeX, formatted for display).
 */
import { formatEng } from '@sensorkit/engine';
import type { Teach } from './types';

const hz = (f: number) => formatEng(f, 'Hz');

export const teach = {
  pinRc: (rLabel: string, r: number, c: number, fc: number): Teach => ({
    what: `A resistor and a capacitor at the ADC pin form a first-order low-pass: everything above ${hz(fc)} is rolled off at 20 dB per decade.`,
    why: 'It stops noise above half the sample rate from folding back (aliasing) into the readings, and the capacitor holds the pin steady while the ADC samples.',
    formula: `f_{c} = \\frac{1}{2π·${rLabel}·C} = \\frac{1}{2π·${formatEng(r, 'Ω')}·${formatEng(c, 'F')}} = ${hz(fc)}`,
  }),
  lowpass: (fc: number, order: number, where: 'firmware' | 'hardware', purpose: string): Teach => ({
    what: `A ${order === 1 ? 'first' : order === 2 ? 'second' : `${order}th`}-order Butterworth low-pass at ${hz(fc)}: flat below the corner, falling ${20 * order} dB per decade above it.`,
    why: `${purpose} ${where === 'firmware' ? 'It runs on the MCU, so it costs no parts and can be retuned in code.' : 'It is built from parts on the board.'} A lower corner removes more noise but makes the output lag real changes.`,
    formula: `|H(f)| = \\frac{1}{\\sqrt{1 + (f / f_{c})^{${2 * order}}}}`,
  }),
  highpass: (fc: number, purpose: string): Teach => ({
    what: `A high-pass at ${hz(fc)} blocks DC and slow drift while passing the faster signal.`,
    why: purpose,
    formula: `|H(f)| = \\frac{(f / f_{c})^{2}}{\\sqrt{1 + (f / f_{c})^{4}}}`,
  }),
  notch: (f0: number, q: number, where: 'firmware' | 'hardware'): Teach => ({
    what: `A notch removes a narrow band around ${hz(f0)}: the mains hum picked up by wires and the body.`,
    why: `Mains interference sits at one known frequency, so a notch removes it without touching the rest. Q = ${q} sets the width: bandwidth = f0 / Q = ${hz(f0 / q)}. ${where === 'firmware' ? 'Done in firmware here.' : ''}`,
    formula: `H(s) = \\frac{s^{2} + ω_{0}^{2}}{s^{2} + (\\frac{ω_{0}}{Q})·s + ω_{0}^{2}}`,
  }),
  sallenKey: (fc: number, q: number, gain: number): Teach => ({
    what: `A Sallen-Key active low-pass at ${hz(fc)} with gain ${gain}: two poles from one op amp.`,
    why: 'Removes muscle noise and high-frequency interference while amplifying the ECG so it uses more of the ADC range.',
    formula: `f_{c} = \\frac{1}{2π·\\sqrt{R_{1}·C_{1}·R_{2}·C_{2}}},  Q = ${q.toFixed(2)},  G = 1 + \\frac{R_{3}}{R_{4}} = ${gain}`,
  }),
  boschIir: (c: number, rate: number, samples75: number): Teach => ({
    what:
      c <= 1
        ? 'The on-chip IIR filter is off: each reading passes through unchanged.'
        : `The sensor's own IIR filter averages each new reading with the previous output, weight 1/${c}. At ${hz(rate)} it needs ${samples75} samples (${(samples75 / rate).toFixed(2)} s) to reach 75 % of a step.`,
    why: 'Removes short pressure spikes (doors, wind) inside the sensor, with no MCU work. A larger coefficient is smoother but slower to follow a real change.',
    formula: `y[k] = \\frac{y[k−1]·(c − 1) + x[k]}{c},  c = ${c}`,
  }),
  hold: (rate: number, what: string): Teach => ({
    what: `The sensor delivers a new value ${rate >= 1 ? `${rate} times per second` : `every ${(1 / rate).toFixed(2)} s`}; between updates the MCU keeps the last one (a staircase).`,
    why: what,
    formula: `T_{update} = \\frac{1}{f_{update}} = ${formatEng(1 / rate, 's')}`,
  }),
  median: (n: number, interval: string): Teach => ({
    what: `A running median of the last ${n} readings: sort them, keep the middle one.`,
    why: `Unlike an average, one wild reading (a false echo, a spike) cannot drag the result: it is simply outvoted. ${interval} It is nonlinear, so it has no Bode plot.`,
    formula: `y[k] = median(x[k−${n - 1}], …, x[k])`,
  }),
  trimmedMean: (n: number, drop: number): Teach => ({
    what: `Sort the last ${n} readings, drop the ${drop} lowest and ${drop} highest, average the remaining ${n - 2 * drop}.`,
    why: 'A compromise between a median (rejects outliers) and an average (reduces random noise). This is what the vendor sample code does.',
    formula: `y = \\frac{1}{${n - 2 * drop}} \\sum_{i=${drop + 1}}^{${n - drop}} x_{(i)}`,
  }),
  quantize: (step: number, unit: string, bits?: number): Teach => ({
    what: `Readings are rounded to steps of ${step} ${unit}${bits ? ` (${bits}-bit resolution)` : ''}: a smooth change becomes a staircase.`,
    why: 'Quantisation adds an error of up to half a step. More bits give finer steps but, on many sensors, a slower conversion.',
    formula: `e_{rms} = \\frac{Δ}{\\sqrt{12}} = \\frac{${step}}{\\sqrt{12}} = ${(step / Math.sqrt(12)).toPrecision(2)} ${unit}`,
  }),
  onboard: (label: string, why: string): Teach => ({ what: `${label}, inside the module.`, why }),
};
