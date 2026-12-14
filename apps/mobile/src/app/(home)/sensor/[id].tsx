/**
 * Sensor detail: the full design for one sensor on the chosen microcontroller.
 * Hero picture, board setup (MCU, rails, mains, protection), design summary,
 * interactive wiring and parts, the Filter Lab lesson, firmware, checks,
 * design choices and sources. Two columns on tablets.
 */
import { design, type Check, type Design, type Part, type SourceLink } from '@sensorkit/designer';
import { formatEng } from '@sensorkit/engine';
import { mcuById, mcus, sensorById, type Mcu, type Sensor } from '@sensorkit/sensor-db';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { useMemo, useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { FilterLab } from '@/components/filter-lab';
import { MathText, prettify, richPlain } from '@/components/math-text';
import { SensorThumb } from '@/components/sensor-thumb';
import { ThemedText } from '@/components/themed-text';
import {
  Badge,
  Card,
  CardHeader,
  categoryOf,
  Chip,
  Divider,
  Icon,
  Icons,
  PressableScale,
  Segmented,
  SettingRow,
  Stat,
  ToggleRow,
  toneColors,
  VERIFICATION,
  type IconName,
  type Tone,
} from '@/components/ui';
import { WiringDiagram } from '@/components/wiring-diagram';
import { BottomTabInset, MaxWideWidth, Radius, Spacing, WebTopInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSettings } from '@/state/settings';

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
  return prettify(`${src?.title ?? r.doc}, p. ${r.page}, ${r.where}`);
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
  const src = refText(part.ref, sensor, mcu);
  return (
    <Animated.View key={part.id} entering={FadeIn.duration(160)} style={[styles.inspector, { backgroundColor: theme.accentMuted }]} accessibilityLiveRegion="polite">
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
      <ThemedText type="callout" rich>
        {part.why}
      </ThemedText>
      {part.formula && (
        <View style={[styles.formula, { backgroundColor: theme.surface }]}>
          <MathText size={14}>{part.formula}</MathText>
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

/* ------------------------------------------------------------------ screen */

export default function SensorDetail() {
  const theme = useTheme();
  const { width: winW } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sensor = sensorById(id);
  const { settings, setSensorMcu } = useSettings();
  const mcu = mcuById(settings.mcuBySensor[id] ?? settings.mcuId) ?? mcus[0];
  const [mains, setMains] = useState<50 | 60>(settings.mains);
  const [protect, setProtect] = useState(settings.protect);
  const [rails, setRails] = useState<'both' | '3v3'>(settings.rails);
  const [bmeIir, setBmeIir] = useState<1 | 2 | 4 | 8 | 16>(16);
  const [bits, setBits] = useState<9 | 10 | 11 | 12>(12);
  const [selected, setSelected] = useState<string | null>(null);
  const key = `${id}|${mcu.id}|${mains}|${protect}|${rails}|${bmeIir}|${bits}`;
  const d = useMemo(
    () =>
      sensor
        ? design(sensor, mcu, { mainsHz: mains, protectAgainstSupplyFault: protect, rails: rails === 'both' ? [3.3, 5] : [3.3], bmeIir, ds18b20Bits: bits })
        : null,
    [sensor, mcu, mains, protect, rails, bmeIir, bits],
  );
  const isWeb = process.env.EXPO_OS === 'web';
  const wide = Math.min(winW, MaxWideWidth) >= 960;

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

  const hero = (
    <View style={{ gap: Spacing.three }}>
      <SensorThumb sensor={sensor} rounded={Radius.card} />
      <View style={{ gap: 4 }}>
        <ThemedText type="largeTitle" accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34 }}>
          {sensor.name}
        </ThemedText>
        <ThemedText type="callout" themeColor="textSecondary">
          {sensor.manufacturer} · {sensor.measurand}
        </ThemedText>
      </View>
      <View style={styles.badges}>
        <Badge label={ver.label} tone={ver.tone} icon={ver.icon} />
        <Badge label={cat.label} icon={cat.icon} />
        <Badge label={`with ${mcu.name}`} icon={Icons.chip} />
      </View>
    </View>
  );

  const setup = (
    <Card>
      <CardHeader title="Board setup" subtitle="The design updates as you change these." icon={Icons.tune} />
      <SettingRow label="Microcontroller">
        <Segmented label="Microcontroller" value={mcu.id} onChange={(v) => setSensorMcu(sensor.id, v)} options={mcus.map((m) => ({ value: m.id, label: m.name }))} />
      </SettingRow>
      {d.status !== 'blocked' && (
        <>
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
          {sensor.id === 'bme280' && (
            <SettingRow label="On-chip IIR filter coefficient">
              <Segmented
                label="On-chip IIR filter coefficient"
                value={bmeIir}
                onChange={setBmeIir}
                options={([1, 2, 4, 8, 16] as const).map((c) => ({ value: c, label: c === 1 ? 'Off' : String(c) }))}
              />
            </SettingRow>
          )}
          {sensor.id === 'ds18b20' && (
            <SettingRow label="Resolution">
              <Segmented label="Resolution" value={bits} onChange={setBits} options={([9, 10, 11, 12] as const).map((b) => ({ value: b, label: `${b}-bit` }))} />
            </SettingRow>
          )}
          <Divider />
          <ToggleRow label="Fault protection" detail="Size dividers so even the sensor's own rail can't exceed the pin's absolute maximum." value={protect} onChange={setProtect} />
        </>
      )}
    </Card>
  );

  const summary = (
    <Card>
      <View style={styles.statusHead}>
        <View style={[styles.statusIcon, { backgroundColor: stc.bg }]}>
          <Icon name={st.icon} size={18} color={stc.fg} />
        </View>
        <ThemedText type="headline" accessibilityRole="header" style={{ flex: 1 }}>
          {st.title}
        </ThemedText>
      </View>
      <ThemedText type="callout" rich>
        {d.summary}
      </ThemedText>
      {(d.rail !== undefined || d.adc) && (
        <View style={styles.stats}>
          {d.rail !== undefined && <Stat label="Sensor rail" value={`${d.rail} V`} />}
          {d.adc && <Stat label="ADC range" value={d.adc.setting} detail={d.adc.pinHint} />}
          {d.adc && <Stat label="Error at sensor" value={`±${formatEng(d.adc.inputReferredError, 'V')}`} detail={`ADC ±${formatEng(d.adc.totalError, 'V')}`} />}
        </View>
      )}
    </Card>
  );

  const wiring = d.chain.length > 0 && (
    <Card>
      <CardHeader title="Wiring" subtitle="Tap a part to see why it is there." icon={Icons.cable} />
      <WiringDiagram chain={d.chain} parts={d.parts} selected={selected} onSelect={(pid) => setSelected(pid === selected ? null : pid)} mcuName={mcu.name} />
      <Inspector part={part} sensor={sensor} mcu={mcu} />
    </Card>
  );

  const partsCard = d.parts.length > 0 && (
    <Card>
      <CardHeader title="Parts" subtitle={`${d.parts.length} part${d.parts.length > 1 ? 's' : ''}, snapped to E-series values`} icon={Icons.chip} />
      <PartsList parts={d.parts} selected={selected} onSelect={setSelected} />
    </Card>
  );

  const lab = d.simulation && (
    <Card>
      <CardHeader title="Filter Lab" subtitle="Step through this sensor's filters, one stage at a time." icon={Icons.school} />
      <FilterLab sim={d.simulation} simKey={key} />
    </Card>
  );

  const firmware = d.firmware.length > 0 && (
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
            <ThemedText type="callout" style={{ flex: 1 }} selectable rich>
              {f}
            </ThemedText>
          </View>
        ))}
      </View>
    </Card>
  );

  const checks = (
    <Card>
      <CardHeader
        title="Checks"
        icon={Icons.ok}
        trailing={
          <View style={styles.countBadges}>
            {(['error', 'warn', 'ok'] as const).map((l) => (counts[l] ? <Badge key={l} label={String(counts[l])} tone={LEVEL[l].tone} icon={LEVEL[l].icon} /> : null))}
          </View>
        }
      />
      <View style={{ gap: Spacing.three }}>
        {d.checks.map((c, i) => {
          const lv = LEVEL[c.level];
          const col = toneColors(theme, lv.tone);
          const src = refText(c.ref, sensor, mcu);
          const text = richPlain(c.text);
          return (
            <View key={i} style={styles.check} accessible accessibilityLabel={`${lv.label}: ${text}`}>
              <View style={[styles.checkIcon, { backgroundColor: col.bg }]}>
                <Icon name={lv.icon} size={14} color={col.fg} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <ThemedText type="callout" rich>
                  {c.text}
                </ThemedText>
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
  );

  const choices = d.assumptions.length > 0 && (
    <Card>
      <CardHeader title="Design choices" subtitle="Not datasheet facts. Change them if your build differs." icon={Icons.tune} />
      <View style={{ gap: Spacing.two }}>
        {d.assumptions.map((a, i) => (
          <View key={i} style={styles.bullet}>
            <View style={[styles.bulletDot, { backgroundColor: theme.textTertiary }]} />
            <ThemedText type="callout" themeColor="textSecondary" style={{ flex: 1 }} rich>
              {a}
            </ThemedText>
          </View>
        ))}
      </View>
    </Card>
  );

  const sourcesCard = (
    <Card>
      <CardHeader title="Sources" icon={Icons.doc} />
      {sources.length > 0 && (
        <View style={[styles.listBox, { borderColor: theme.border }]}>
          {sources.map(({ key: k, s }, i) => {
            const url = s.url;
            const body = (
              <>
                <View style={[styles.glyph, { backgroundColor: theme.surfaceMuted }]}>
                  <Icon name={Icons.doc} size={15} color={theme.textSecondary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText type="subhead" style={{ color: url ? theme.accent : theme.text, fontWeight: '600' }}>
                    {s.title}
                  </ThemedText>
                  <ThemedText type="footnote" themeColor="textSecondary">
                    {s.publisher} · rev. {s.revision}
                    {!url && s.localFile ? ` · local copy: ${s.localFile}` : ''}
                  </ThemedText>
                </View>
                {url && <Icon name={Icons.external} size={14} color={theme.textTertiary} />}
              </>
            );
            return (
              <View key={k}>
                {i > 0 && <Divider inset={52} />}
                {url ? (
                  <Pressable
                    onPress={() => Linking.openURL(url)}
                    accessibilityRole="link"
                    accessibilityLabel={`${s.title}, ${s.publisher}, revision ${s.revision}. Opens in browser.`}
                    style={({ pressed }) => [styles.sourceRow, pressed && { backgroundColor: theme.surfacePressed }]}>
                    {body}
                  </Pressable>
                ) : (
                  <View style={styles.sourceRow}>{body}</View>
                )}
              </View>
            );
          })}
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
              {prettify(sensor.verification.notes)}
            </ThemedText>
          ) : null}
        </View>
      </View>
    </Card>
  );

  const left: ReactNode[] = [hero, setup, summary, wiring, partsCard];
  const right: ReactNode[] = [lab, firmware, checks, choices, sourcesCard];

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

      {wide ? (
        <View style={styles.columns}>
          <View style={[styles.col, { flex: 5 }]}>{left.map((n, i) => (n ? <View key={i}>{n}</View> : null))}</View>
          <View style={[styles.col, { flex: 6 }]}>{right.map((n, i) => (n ? <View key={i}>{n}</View> : null))}</View>
        </View>
      ) : (
        [...left, ...right].map((n, i) => (n ? <View key={i}>{n}</View> : null))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxWideWidth,
    alignSelf: 'center',
  },
  columns: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  col: { gap: Spacing.three, minWidth: 0 },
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
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  statusHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusIcon: { width: 32, height: 32, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  inspector: { padding: 14, gap: 8, borderRadius: Radius.tile, borderCurve: 'continuous' },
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
