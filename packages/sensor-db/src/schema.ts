/**
 * Sensor database schema. Rule zero: every number has a source.
 *
 * A `Spec` without a `ref` (document + page + location) fails validation.
 * A sensor whose datasheet has not been read yet has status "pending" and
 * must not carry any numeric spec: an empty sensor is better than an invented one.
 */
import { z } from 'zod';

export const SourceRef = z.object({
  /** Key into `sources`. */
  doc: z.string().min(1),
  /** Page number as printed in the PDF viewer (1-based). */
  page: z.number().int().positive(),
  /** Table / figure / section, e.g. "Table 1", "§6.3 Recommended Operating Conditions". */
  where: z.string().min(1),
});

export const Spec = z
  .object({
    min: z.number().optional(),
    typ: z.number().optional(),
    max: z.number().optional(),
    /** SI base unit (V, A, Ω, F, Hz, s, K or °C, g, N, m, W, W/K) or a ratio unit such as "V/°C". */
    unit: z.string().min(1),
    /** Test conditions exactly as the datasheet states them. */
    conditions: z.string().optional(),
    note: z.string().optional(),
    ref: SourceRef,
  })
  .refine((s) => s.min !== undefined || s.typ !== undefined || s.max !== undefined, {
    message: 'A spec needs at least one of min / typ / max',
  });

export const Source = z.object({
  title: z.string(),
  publisher: z.string(),
  docNumber: z.string().optional(),
  revision: z.string(),
  /** Canonical manufacturer URL. Omitted only when the document prints none (then `localFile` names the copy read). */
  url: z.string().url().optional(),
  /** File name of the copy that was read, when there is no canonical URL (e.g. a vendor tutorial print). */
  localFile: z.string().optional(),
  /** If the copy actually read came from elsewhere (mirror), where. */
  readFrom: z.string().url().optional(),
  readOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Known newer revision exists that has not been checked yet. */
  supersededCheck: z.string().optional(),
}).refine((s) => s.url !== undefined || s.localFile !== undefined, { message: 'A source needs a url or a localFile' });

export const Component = z.object({
  ref: z.string(),
  value: z.number(),
  unit: z.enum(['Ω', 'F', 'V', 'H']),
});

export const ReferenceCircuit = z.object({
  name: z.string(),
  description: z.string(),
  components: z.array(Component).default([]),
  ref: SourceRef,
});

export const Output = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('analog-voltage'), ratiometric: z.boolean() }),
  z.object({ kind: z.literal('resistive') }),
  z.object({ kind: z.literal('analog-biopotential'), referencedTo: z.string() }),
  z.object({ kind: z.literal('digital-i2c'), addresses7bit: z.array(z.number().int()) }),
  /** Maxim/Analog Devices 1-Wire: one open-drain data line with a pull-up. */
  z.object({ kind: z.literal('digital-1wire') }),
  /** Trigger in, echo pulse out (pulse width encodes the measurement). Echo high level equals the module supply. */
  z.object({ kind: z.literal('digital-pulse') }),
]);

export const Sensor = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string(),
    manufacturer: z.string(),
    category: z.enum(['temperature', 'force', 'distance', 'motion', 'biopotential', 'optical-bio', 'environment', 'gas', 'water', 'light']),
    measurand: z.string(),
    /** IC vs. module: a breakout board adds regulators, pull-ups and filters that change the advice. */
    level: z.enum(['component', 'ic', 'module']),
    output: Output,
    verification: z.object({
      status: z.enum(['verified', 'partial', 'pending']),
      checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      notes: z.string().optional(),
    }),
    sources: z.record(z.string(), Source),
    specs: z.record(z.string(), Spec),
    referenceCircuits: z.array(ReferenceCircuit).default([]),
    /** Facts that are not single numbers (tables, graph-only data, formulas). Sourced when they come from a document. */
    notes: z.array(z.object({ text: z.string(), ref: SourceRef.optional() })).default([]),
    /** Datasheet tables copied cell for cell (e.g. a filter-configuration table). */
    tables: z
      .record(z.string(), z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.number().nullable())), ref: SourceRef }))
      .default({}),
  })
  .superRefine((s, ctx) => {
    for (const [k, t] of Object.entries(s.tables)) {
      if (!(t.ref.doc in s.sources)) ctx.addIssue({ code: 'custom', path: ['tables', k, 'ref'], message: `Unknown source "${t.ref.doc}"` });
      for (const r of t.rows)
        if (r.length !== t.columns.length) ctx.addIssue({ code: 'custom', path: ['tables', k], message: 'Row length differs from columns' });
    }
    const docs = new Set(Object.keys(s.sources));
    for (const [k, spec] of Object.entries(s.specs))
      if (!docs.has(spec.ref.doc))
        ctx.addIssue({ code: 'custom', path: ['specs', k, 'ref', 'doc'], message: `Unknown source "${spec.ref.doc}"` });
    for (const [i, c] of s.referenceCircuits.entries())
      if (!docs.has(c.ref.doc))
        ctx.addIssue({ code: 'custom', path: ['referenceCircuits', i, 'ref'], message: `Unknown source "${c.ref.doc}"` });
    for (const [i, n] of s.notes.entries())
      if (n.ref && !docs.has(n.ref.doc))
        ctx.addIssue({ code: 'custom', path: ['notes', i, 'ref'], message: `Unknown source "${n.ref.doc}"` });
    if (s.verification.status === 'pending' && Object.keys(s.specs).length > 0)
      ctx.addIssue({ code: 'custom', path: ['specs'], message: 'Pending sensors must not carry numeric specs' });
    if (s.verification.status !== 'pending' && Object.keys(s.sources).length === 0)
      ctx.addIssue({ code: 'custom', path: ['sources'], message: 'Verified sensors need at least one source' });
  });

export type Sensor = z.infer<typeof Sensor>;
export type Spec = z.infer<typeof Spec>;

/**
 * Microcontroller ADC / IO facts the design engine depends on. Same sourcing
 * rule as sensors: every number carries {doc, page, where}.
 */
export const AdcRange = z.object({
  /** Name used by the vendor API, e.g. "ATTEN3" / "ADC_ATTEN_DB_12". */
  setting: z.string(),
  vMin: z.number(),
  vMax: z.number(),
  /** ± total error after calibration (V). */
  totalError: z.number().nonnegative(),
  /** True when the range tracks the analog supply (e.g. STM32 0…VDDA): a sensor on the same rail cancels supply drift. */
  ratiometric: z.boolean().default(false),
  ref: SourceRef,
});

export const Mcu = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string(),
    manufacturer: z.string(),
    verification: z.object({
      status: z.enum(['verified', 'partial', 'pending']),
      checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      notes: z.string().optional(),
    }),
    /** Words the UI uses for this family, e.g. what an ADC range setting is called. */
    family: z.object({ adcSettingName: z.string(), supplyNote: z.string().optional() }),
    sources: z.record(z.string(), Source),
    /** Required keys are checked below. Ratios of VDD use unit "×VDD". */
    specs: z.record(z.string(), Spec),
    adcRanges: z.array(AdcRange).min(1),
    /** Pins usable as ADC inputs (vendor names: GPIO1, PA0…), with any restriction. */
    adcPins: z.array(z.object({ pin: z.string(), channel: z.string(), restriction: z.string().optional(), ref: SourceRef })).min(1),
    /** One sourced sentence on choosing an ADC pin on this MCU. */
    adcPinAdvice: z.object({ text: z.string(), ref: SourceRef }).optional(),
    /** Named digital pins for buses and timers, when the MCU's pin matters (e.g. only some pins are 5 V tolerant). */
    digitalPins: z
      .object({
        i2c: z.object({ sda: z.string(), scl: z.string(), fiveVoltTolerant: z.boolean(), ref: SourceRef }).optional(),
        /** A timer input-capture pin, for measuring pulse widths. */
        timerCapture: z.object({ pin: z.string(), fn: z.string(), fiveVoltTolerant: z.boolean(), ref: SourceRef }).optional(),
      })
      .default({}),
    notes: z.array(z.object({ text: z.string(), ref: SourceRef.optional() })).default([]),
  })
  .superRefine((m, ctx) => {
    const docs = new Set(Object.keys(m.sources));
    const refs = [
      ...Object.entries(m.specs).map(([k, s]) => [['specs', k], s.ref] as const),
      ...m.adcRanges.map((r, i) => [['adcRanges', i], r.ref] as const),
      ...m.adcPins.map((p, i) => [['adcPins', i], p.ref] as const),
      ...(m.adcPinAdvice ? [[['adcPinAdvice'], m.adcPinAdvice.ref] as const] : []),
      ...(m.digitalPins.i2c ? [[['digitalPins', 'i2c'], m.digitalPins.i2c.ref] as const] : []),
      ...(m.digitalPins.timerCapture ? [[['digitalPins', 'timerCapture'], m.digitalPins.timerCapture.ref] as const] : []),
    ];
    for (const [path, ref] of refs)
      if (!docs.has(ref.doc)) ctx.addIssue({ code: 'custom', path: [...path], message: `Unknown source "${ref.doc}"` });
    for (const k of ['supplyVoltage', 'pinVoltageAbsMax', 'vihFraction', 'vilFraction', 'adcBits'])
      if (!m.specs[k]) ctx.addIssue({ code: 'custom', path: ['specs', k], message: `Missing required MCU spec ${k}` });
  });

export type Mcu = z.infer<typeof Mcu>;
