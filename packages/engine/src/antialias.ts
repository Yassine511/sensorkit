/**
 * Anti-aliasing requirements (docs/DESIGN.md §5.4).
 *
 * An input component at f folds to |f − k·fs|. The lowest frequency that folds
 * back into the band of interest [0, f_band] is  f_a = fs − f_band.
 * For an interferer of amplitude A to land below ½ LSB of an N-bit ADC with
 * full scale V_FS (LSB = V_FS / 2^N):
 *
 *   |H(f_a)| · A ≤ LSB/2   ⇒   Att(f_a) ≥ 20 log10( A / (V_FS / 2^{N+1}) )  dB
 *
 * For a full-scale sine (A = V_FS/2) this is 20·log10(2^N) ≈ 6.02·N dB.
 *
 * An Nth-order Butterworth gives |H(f)|² = 1 / (1 + (f/fc)^{2N}), so
 *   N ≥ log10(10^{Att/10} − 1) / (2 · log10(f_a / fc))
 */

export function requiredAttenuationDb(p: { interfererAmplitude: number; fullScale: number; bits: number }): number {
  const halfLsb = p.fullScale / 2 ** (p.bits + 1);
  return Math.max(0, 20 * Math.log10(p.interfererAmplitude / halfLsb));
}

export function butterworthAttenuationDb(order: number, f: number, fc: number): number {
  return 10 * Math.log10(1 + (f / fc) ** (2 * order));
}

export function minButterworthOrder(attDb: number, fStop: number, fc: number): number {
  if (fStop <= fc) return Infinity;
  return Math.max(1, Math.ceil(Math.log10(10 ** (attDb / 10) - 1) / (2 * Math.log10(fStop / fc))));
}

export function antiAliasPlan(p: {
  fs: number;
  bandHz: number;
  bits: number;
  fullScale: number;
  interfererAmplitude?: number;
  /** Corner as a multiple of the band edge (keeps passband droop small). Default 1.5. */
  cornerFactor?: number;
}) {
  const fAlias = p.fs - p.bandHz;
  const fc = Math.min(p.bandHz * (p.cornerFactor ?? 1.5), fAlias * 0.999);
  const att = requiredAttenuationDb({
    interfererAmplitude: p.interfererAmplitude ?? p.fullScale / 2,
    fullScale: p.fullScale,
    bits: p.bits,
  });
  const order = minButterworthOrder(att, fAlias, fc);
  const passbandDroopDb = butterworthAttenuationDb(Number.isFinite(order) ? order : 1, p.bandHz, fc);
  return { fAlias, fc, requiredDb: att, order, passbandDroopDb, nyquist: p.fs / 2 };
}
