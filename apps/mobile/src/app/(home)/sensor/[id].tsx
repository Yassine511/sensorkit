/**
 * Sensor detail: the full design for one sensor on the ESP32-S3.
 * 1. Options  2. Design summary  3. Interactive wiring + parts  4. Filters and
 * pre/post curves (each stage, combined, optimal, Wiener)  5. Firmware, checks,
 * design choices, sources.
 */
import { design, runSimulation, type Check, type Design, type Part, type SourceLink } from '@sensorkit/designer';
import { bode, formatEng, logspace } from '@sensorkit/engine';
import { mcuById, sensorById, type Mcu, type Sensor } from '@sensorkit/sensor-db';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Legend, LinePlot } from '@/components/line-plot';
import { ThemedText } from '@/components/themed-text';
import {
  Badge,
  Card,
  CardHeader,
  categoryOf,
  Chip,
  ChipRow,
  Divider,
  Icon,
  Icons,
  IconTile,
  PressableScale,
  Segmented,
  SettingRow,
  Stat,
  SyntheticNotice,
  ToggleRow,
  toneColors,
  VERIFICATION,
  type IconName,
  type Tone,
} from '@/components/ui';
import { WiringDiagram } from '@/components/wiring-diagram';
import { BottomTabInset, MaxContentWidth, Radius, Spacing, WebTopInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const LEVEL: Record<Check['level'], { tone: Tone; icon: IconName; label: string }> = {
  ok: { tone: 'success', icon: Icons.ok, label: 'Pass' },
  info: { tone: 'neutral', icon: Icons.info, label: 'Note' },
  warn: { tone: 'warning', icon: Icons.warn, label: 'Warning' },
  error: { tone: 'danger', icon: Icons.error, label: 'Error' },
};

const STATUS: Record<Design['status'], { title: string; tone: Tone; icon: IconName }> = {
  ok: { title: 'Design ready', tone: 'success', icon: Icons.ok },
  warnings: { title: 'Ready, with warnings', tone: 'warning', icon: Icons.warn },
  blocked: { title: 'Cannot design yet', tone: 'neutral', icon: Icons.pending },
};

function refText(r: SourceLink | undefined, sensor: Sensor, mcu: Mcu) {
  if (!r) return null;
  const src = r.of === 'mcu' ? mcu.sources[r.doc] : sensor.sources[r.doc];
  return `${src?.title ?? r.doc}, p. ${r.page}, ${r.where}`;
}

/* ------------------------------------------------------------------ parts */

function PartGlyph({ kind, on }: { kind: Part['kind']; on: boolean }) {
  const theme = useTheme();
  const g = { R: 'R', C: 'C', opamp: 'IC', module: 'M' }[kind];
  return (
    <View style={[styles.glyph, { backgroundColor: on ? theme.accentSolid : theme.surfaceMuted }]}>
      <ThemedText type="monoSmall" style={{ color: on ? theme.onAccent : theme.textSecondary, fontWeight: '700' }}>
        {g}
      </ThemedText>
    </View>
  );
}

function PartDetail({ part, sensor, mcu }: { part: Part; sensor: Sensor; mcu: Mcu }) {
  const theme = useTheme();
  const src = refText(part.ref, sensor, mcu);
  return (
    <View style={styles.partDetail}>
      <ThemedText type="callout">{part.why}</ThemedText>
      {part.formula && (
        <View style={[styles.formula, { backgroundColor: theme.surfaceMuted }]}>
          <ThemedText type="monoSmall" selectable>
            {part.formula}
          </ThemedText>
        </View>
      )}
      {src && (
        <View style={styles.sourceLine}>
          <Icon name={Icons.doc} size={13} color={theme.textTertiary} />
          <ThemedText type="footnote" themeColor="textSecondary" style={{ flex: 1 }} selectable>
            {src}
          </ThemedText>
        </View>
      )}
    </View>
  );
}

function Inspector({ part, sensor, mcu }: { part: Part | null; sensor: Sensor; mcu: Mcu }) {
  const theme = useTheme();
  if (!part)
    return (
      <View style={[styles.inspectorEmpty, { borderColor: theme.border }]}>
        <Icon name={Icons.info} size={16} color={theme.textTertiary} />
        <ThemedText type="footnote" themeColor="textSecondary" style={{ flex: 1 }}>
          Tap a part in the schematic or the list to see why it is there and how it was sized.
        </ThemedText>
      </View>
    );
  return (
    <Animated.View key={part.id} entering={FadeIn.duration(180)} style={[styles.inspector, { backgroundColor: theme.accentMuted }]} accessibilityLiveRegion="polite">
      <View style={styles.inspectorHead}>
        <ThemedText type="headline" style={{ color: theme.accent }}>
          {part.id}
        </ThemedText>
        {part.value !== undefined && (
          <ThemedText type="mono" style={{ color: theme.accent }} selectable>
            {formatEng(part.value, part.unit)}
          </ThemedText>
        )}
      </View>
      <ThemedText type="subhead" themeColor="textSecondary">
        {part.role}
      </ThemedText>
      <PartDetail part={part} sensor={sensor} mcu={mcu} />
    </Animated.View>
  );
}

function PartsList({ parts, selected, onSelect }: { parts: Part[]; selected: string | null; onSelect: (id: string | null) => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.listBox, { borderColor: theme.border }]}>
      {parts.map((p, i) => {
        const on = p.id === selected;
        return (
          <View key={p.id}>
            {i > 0 && <Divider inset={56} />}
            <Pressable
              onPress={() => onSelect(on ? null : p.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${p.id}, ${p.value !== undefined ? formatEng(p.value, p.unit) : 'no value'}, ${p.role}`}
              style={({ pressed }) => [styles.partRow, on && { backgroundColor: theme.accentMuted }, !on && pressed && { backgroundColor: theme.surfacePressed }]}>
              <PartGlyph kind={p.kind} on={on} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText type="subhead" style={{ fontWeight: '600', color: on ? theme.accent : theme.text }}>
                  {p.id}
                </ThemedText>
                <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={1}>
                  {p.role}
                </ThemedText>
              </View>
              <ThemedText type="mono" style={{ color: on ? theme.accent : theme.text }}>
                {p.value !== undefined ? formatEng(p.value, p.unit) : '—'}
              </ThemedText>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ simulation */

function SimulationView({ d }: { d: Design }) {
  const theme = useTheme();
  const sim = d.simulation!;
  const r = useMemo(() => runSimulation(sim), [sim]);
  const traces = [...r.stages, r.combined, r.optimal, r.wiener];
  const [pick, setPick] = useState<string>('combined');
  const tr = traces.find((t) => t.id === pick) ?? r.combined;
  const skip = Math.round(r.fs * 1);
  const view = (y: Float64Array) => y.subarray(skip);
  const t = Float64Array.from({ length: r.noisy.length - skip }, (_, i) => (i + skip) / r.fs);
  const bodePts = useMemo(() => {
    const all = sim.stages.flatMap((s) => s.sections);
    const f = logspace(0.05, r.fs / 2, 160);
    return { f, mag: bode(all, f).map((p) => p.magDb) };
  }, [sim, r.fs]);
  const gain = tr.snrDb - r.inputSnrDb;
  const dbs = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;
  const short = (x: (typeof traces)[number]) => (x.id === 'optimal' ? 'Optimal' : x.label.split(' (')[0]);

  return (
    <>
      <SyntheticNotice text={r.description} />

      <ChipRow>
        {traces.map((x) => (
          <Chip
            key={x.id}
            label={`${short(x)}${x.onboard ? ' · on board' : ''}`}
            trailing={dbs(x.snrDb)}
            selected={x.id === pick}
            onPress={() => setPick(x.id)}
            accessibilityLabel={`${short(x)}, SNR ${x.snrDb.toFixed(1)} dB`}
          />
        ))}
      </ChipRow>

      <View style={styles.stats}>
        <Stat label="Input SNR" value={dbs(r.inputSnrDb)} />
        <Stat label="Output SNR" value={dbs(tr.snrDb)} />
        <Stat label="Improvement" value={`${gain >= 0 ? '+' : '−'}${Math.abs(gain).toFixed(1)} dB`} />
      </View>

      <View style={{ gap: Spacing.two }}>
        <ThemedText type="subhead" style={{ fontWeight: '600' }}>
          {tr.label}
        </ThemedText>
        <Legend
          items={[
            { label: 'Noisy input', color: theme.seriesNoisy, muted: true },
            { label: 'Clean reference', color: theme.seriesClean },
            { label: 'Filtered output', color: theme.seriesOutput },
          ]}
        />
        <LinePlot
          height={220}
          xLabel="s"
          yLabel={r.unit}
          series={[
            { name: 'Noisy input', x: t, y: view(r.noisy), color: theme.seriesNoisy, emphasis: 'muted' },
            { name: 'Clean reference', x: t, y: view(r.clean), color: theme.seriesClean },
            { name: 'Filtered output', x: t, y: view(tr.output), color: theme.seriesOutput, emphasis: 'primary' },
          ]}
        />
      </View>
      <ThemedText type="footnote" themeColor="textSecondary">
        “Optimal” has the lowest error against the clean signal over {sim.sweep.length} candidate filters. The Wiener curve uses future samples, so it cannot be built: it is a
        reference.
      </ThemedText>

      <Divider />

      <View style={{ gap: Spacing.two }}>
        <ThemedText type="subhead" style={{ fontWeight: '600' }}>
          Frequency response, all stages
        </ThemedText>
        <ThemedText type="footnote" themeColor="textSecondary">
          Magnitude vs log frequency, 0.05 Hz – {formatEng(r.fs / 2, 'Hz')}
        </ThemedText>
        <LinePlot
          logX
          xLabel="Hz"
          yLabel="dB"
          height={170}
          refLines={[{ y: -3, label: '−3 dB' }]}
          series={[{ name: 'Magnitude', x: bodePts.f, y: bodePts.mag, color: theme.seriesOutput, emphasis: 'primary' }]}
        />
      </View>
    </>
  );
}

/* ------------------------------------------------------------------ screen */

export default function SensorDetail() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sensor = sensorById(id);
  const mcu = mcuById('esp32-s3')!;
  const [mains, setMains] = useState<50 | 60>(50);
  const [protect, setProtect] = useState(true);
  const [rails, setRails] = useState<'both' | '3v3'>('both');
  const [selected, setSelected] = useState<string | null>(null);
  const d = useMemo(
    () => (sensor ? design(sensor, mcu, { mainsHz: mains, protectAgainstSupplyFault: protect, rails: rails === 'both' ? [3.3, 5] : [3.3] }) : null),
    [sensor, mcu, mains, protect, rails],
  );
  const isWeb = process.env.EXPO_OS === 'web';

  if (!sensor || !d)
    return (
      <View style={[styles.missing, { backgroundColor: theme.background }]}>
        <Icon name={Icons.search} size={28} color={theme.textTertiary} />
        <ThemedText type="headline">Unknown sensor</ThemedText>
        <Chip label="All sensors" selected={false} onPress={() => router.replace('/')} />
      </View>
    );

  const part = d.parts.find((p) => p.id === selected) ?? null;
  const usedDocs = new Set([...d.checks.map((c) => c.ref), ...d.parts.map((p) => p.ref)].filter(Boolean).map((r) => `${r!.of}:${r!.doc}`));
  const cat = categoryOf(sensor.category);
  const ver = VERIFICATION[sensor.verification.status];
  const st = STATUS[d.status];
  const stc = toneColors(theme, st.tone);
  const counts = d.checks.reduce<Record<string, number>>((a, c) => ((a[c.level] = (a[c.level] ?? 0) + 1), a), {});
  const sources = [
    ...Object.entries(sensor.sources).map(([k, s]) => ({ key: `sensor:${k}`, s })),
    ...Object.entries(mcu.sources).map(([k, s]) => ({ key: `mcu:${k}`, s })),
  ].filter((x) => usedDocs.has(x.key) || x.key.startsWith('sensor:'));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.scroll, isWeb && { paddingTop: WebTopInset }]}>
      <Stack.Screen options={{ title: sensor.name.split(' ')[0] }} />
      <Head>
        <title>{`${sensor.name.split(' ')[0]} · SensorKit`}</title>
      </Head>

      {isWeb && (
        <PressableScale
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityRole="link"
          accessibilityLabel="Back to all sensors"
          style={[styles.back, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Icon name={Icons.back} size={14} color={theme.accent} />
          <ThemedText type="subhead" style={{ color: theme.accent, fontWeight: '600' }}>
            All sensors
          </ThemedText>
        </PressableScale>
      )}

      {/* hero */}
      <View style={styles.hero}>
        <IconTile icon={cat.icon} size={56} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <ThemedText type="largeTitle" accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34 }}>
            {sensor.name}
          </ThemedText>
          <ThemedText type="callout" themeColor="textSecondary">
            {sensor.manufacturer} · {sensor.measurand}
          </ThemedText>
        </View>
      </View>
      <View style={styles.badges}>
        <Badge label={ver.label} tone={ver.tone} icon={ver.icon} />
        <Badge label={cat.label} icon={cat.icon} />
        <Badge label={`with ${mcu.name}`} icon={Icons.chip} />
      </View>

      {/* options (nothing to configure until the datasheet is read) */}
      {d.status !== 'blocked' && (
      <Card>
        <CardHeader title="Board setup" subtitle="The design updates as you change these." icon={Icons.tune} />
        <SettingRow label="Supply rails">
          <Segmented
            label="Supply rails"
            value={rails}
            onChange={setRails}
            options={[
              { value: 'both', label: '3.3 V + 5 V' },
              { value: '3v3', label: '3.3 V only' },
            ]}
          />
        </SettingRow>
        <SettingRow label="Mains frequency">
          <Segmented
            label="Mains frequency"
            value={mains}
            onChange={setMains}
            options={[
              { value: 50, label: '50 Hz' },
              { value: 60, label: '60 Hz' },
            ]}
          />
        </SettingRow>
        <Divider />
        <ToggleRow label="Fault protection" detail="Size dividers so even the sensor's own rail can't exceed the pin's abs-max." value={protect} onChange={setProtect} />
      </Card>
      )}

      {/* design summary */}
      <Card>
        <View style={styles.statusHead}>
          <View style={[styles.statusIcon, { backgroundColor: stc.bg }]}>
            <Icon name={st.icon} size={18} color={stc.fg} />
          </View>
          <ThemedText type="headline" accessibilityRole="header" style={{ flex: 1 }}>
            {st.title}
          </ThemedText>
        </View>
        <ThemedText type="callout">{d.summary}</ThemedText>
        {(d.rail !== undefined || d.adc) && (
          <View style={styles.stats}>
            {d.rail !== undefined && <Stat label="Sensor rail" value={`${d.rail} V`} />}
            {d.adc && <Stat label="ADC range" value={d.adc.setting} detail={d.adc.pinHint} />}
            {d.adc && <Stat label="Error at sensor" value={`±${formatEng(d.adc.inputReferredError, 'V')}`} detail={`ADC ±${formatEng(d.adc.totalError, 'V')}`} />}
          </View>
        )}
      </Card>

      {/* wiring */}
      {d.chain.length > 0 && (
        <Card>
          <CardHeader title="Wiring" subtitle="Tap a part to see why it is there." icon={Icons.cable} />
          <WiringDiagram chain={d.chain} parts={d.parts} selected={selected} onSelect={(pid) => setSelected(pid === selected ? null : pid)} />
          <Inspector part={part} sensor={sensor} mcu={mcu} />
        </Card>
      )}

      {d.parts.length > 0 && (
        <Card>
          <CardHeader title="Parts" subtitle={`${d.parts.length} parts, snapped to E-series values`} icon={Icons.chip} />
          <PartsList parts={d.parts} selected={selected} onSelect={setSelected} />
        </Card>
      )}

      {d.simulation && (
        <Card>
          <CardHeader title="Filters: before and after" subtitle="Pick a stage to compare it with the input." icon={Icons.wave} />
          <SimulationView d={d} />
        </Card>
      )}

      {d.firmware.length > 0 && (
        <Card>
          <CardHeader title="Firmware settings" icon={Icons.chip} />
          <View style={{ gap: Spacing.three }}>
            {d.firmware.map((f, i) => (
              <View key={i} style={styles.step}>
                <View style={[styles.stepNum, { backgroundColor: theme.surfaceMuted }]}>
                  <ThemedText type="monoSmall" themeColor="textSecondary" style={{ fontWeight: '700' }}>
                    {i + 1}
                  </ThemedText>
                </View>
                <ThemedText type="callout" style={{ flex: 1 }} selectable>
                  {f}
                </ThemedText>
              </View>
            ))}
          </View>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Checks"
          icon={Icons.ok}
          trailing={
            <View style={styles.countBadges}>
              {(['error', 'warn', 'ok'] as const).map((l) =>
                counts[l] ? <Badge key={l} label={String(counts[l])} tone={LEVEL[l].tone} icon={LEVEL[l].icon} /> : null,
              )}
            </View>
          }
        />
        <View style={{ gap: Spacing.three }}>
          {d.checks.map((c, i) => {
            const lv = LEVEL[c.level];
            const col = toneColors(theme, lv.tone);
            const src = refText(c.ref, sensor, mcu);
            return (
              <View key={i} style={styles.check} accessible accessibilityLabel={`${lv.label}: ${c.text}`}>
                <View style={[styles.checkIcon, { backgroundColor: col.bg }]}>
                  <Icon name={lv.icon} size={14} color={col.fg} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <ThemedText type="callout">{c.text}</ThemedText>
                  {src && (
                    <ThemedText type="footnote" themeColor="textSecondary">
                      {src}
                    </ThemedText>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </Card>

      {d.assumptions.length > 0 && (
        <Card>
          <CardHeader title="Design choices" subtitle="Not datasheet facts. Change them if your build differs." icon={Icons.tune} />
          <View style={{ gap: Spacing.two }}>
            {d.assumptions.map((a, i) => (
              <View key={i} style={styles.bullet}>
                <View style={[styles.bulletDot, { backgroundColor: theme.textTertiary }]} />
                <ThemedText type="callout" themeColor="textSecondary" style={{ flex: 1 }}>
                  {a}
                </ThemedText>
              </View>
            ))}
          </View>
        </Card>
      )}

      <Card>
        <CardHeader title="Sources" icon={Icons.doc} />
        {sources.length > 0 && (
        <View style={[styles.listBox, { borderColor: theme.border }]}>
          {sources.map(({ key, s }, i) => (
            <View key={key}>
              {i > 0 && <Divider inset={52} />}
              <Pressable
                onPress={() => Linking.openURL(s.url)}
                accessibilityRole="link"
                accessibilityLabel={`${s.title}, ${s.publisher}, revision ${s.revision}. Opens in browser.`}
                style={({ pressed }) => [styles.sourceRow, pressed && { backgroundColor: theme.surfacePressed }]}>
                <View style={[styles.glyph, { backgroundColor: theme.surfaceMuted }]}>
                  <Icon name={Icons.doc} size={15} color={theme.textSecondary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText type="subhead" style={{ color: theme.accent, fontWeight: '600' }}>
                    {s.title}
                  </ThemedText>
                  <ThemedText type="footnote" themeColor="textSecondary">
                    {s.publisher} · rev. {s.revision}
                  </ThemedText>
                </View>
                <Icon name={Icons.external} size={14} color={theme.textTertiary} />
              </Pressable>
            </View>
          ))}
        </View>
        )}
        <View style={[styles.verification, { backgroundColor: toneColors(theme, ver.tone).bg }]}>
          <Icon name={ver.icon} size={16} color={toneColors(theme, ver.tone).fg} />
          <View style={{ flex: 1 }}>
            <ThemedText type="subhead" style={{ color: toneColors(theme, ver.tone).fg, fontWeight: '600' }}>
              {ver.long}
            </ThemedText>
            {sensor.verification.notes ? (
              <ThemedText type="footnote" themeColor="text">
                {sensor.verification.notes}
              </ThemedText>
            ) : null}
          </View>
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    minHeight: 36,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: Spacing.two },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -Spacing.one },
  statusHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusIcon: { width: 32, height: 32, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  inspector: { padding: 14, gap: 6, borderRadius: Radius.tile, borderCurve: 'continuous' },
  inspectorHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: Spacing.two },
  inspectorEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: Radius.tile,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  partDetail: { gap: Spacing.two, marginTop: 4 },
  formula: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: Radius.tag, borderCurve: 'continuous' },
  sourceLine: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  listBox: { borderRadius: Radius.tile, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 8 },
  glyph: { width: 32, height: 32, borderRadius: 9, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepNum: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: -1 },
  countBadges: { flexDirection: 'row', gap: 4 },
  check: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  checkIcon: { width: 26, height: 26, borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', marginTop: -2 },
  bullet: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  bulletDot: { width: 5, height: 5, borderRadius: 3, marginTop: 9 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 10 },
  verification: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: Radius.tile, borderCurve: 'continuous', alignItems: 'flex-start' },
});
