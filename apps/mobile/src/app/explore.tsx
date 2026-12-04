/**
 * Filter Lab: AD8232-style ECG chain on a SYNTHETIC signal.
 * Shows each hardware stage alone, the combined chain, the MSE-optimal chain
 * from a parameter sweep, and the non-causal Wiener reference.
 */
import {
  bode,
  butterworth,
  butterworthChain,
  ecgScenario,
  evaluate,
  formatEng,
  inputSnrDb,
  logspace,
  notch2,
  sectionsOf,
  sweep,
  twinTNotch,
  wienerReference,
  type SSection,
} from '@sensorkit/engine';
import Head from 'expo-router/head';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Legend, LinePlot } from '@/components/line-plot';
import { ThemedText } from '@/components/themed-text';
import { Badge, Card, CardHeader, Divider, Icons, Segmented, SettingRow, Stat, SyntheticNotice } from '@/components/ui';
import { BottomTabInset, MaxContentWidth, Radius, Spacing, WebTopInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function FilterLab() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [mains, setMains] = useState<50 | 60>(50);

  const r = useMemo(() => {
    const sc = ecgScenario({ mainsHz: mains, fs: 1000, duration: 6 });
    // Corners and pole counts from the AD8232 cardiac monitor (Rev. A p. 25): 2-pole HP 0.5 Hz, 2-pole LP 40 Hz.
    // The datasheet does not give the Q; Butterworth (Q = 0.707) is assumed here.
    const hpStages = butterworthChain('highpass', 2, 0.5);
    const lpStages = butterworthChain('lowpass', 2, 40);
    const notchStage = twinTNotch(mains);
    const stages = { hp: sectionsOf(hpStages), lp: sectionsOf(lpStages), notch: notchStage.sections };
    const all: SSection[] = [...stages.hp, ...stages.lp, ...stages.notch];

    const cands = [];
    for (const nl of [2, 4])
      for (const hp of [0.3, 0.5, 1])
        for (const lp of [25, 40])
          for (const n of [false, true])
            cands.push({
              params: { nl, hp, lp, notch: n },
              sections: [...butterworth('highpass', 2, hp), ...butterworth('lowpass', nl, lp), ...(n ? [notch2(mains, 0.25)] : [])],
            });
    const best = sweep(cands, sc);

    const freqs = logspace(0.05, 500, 200);
    return {
      sc,
      snrIn: inputSnrDb(sc),
      hp: evaluate(stages.hp, sc),
      lp: evaluate(stages.lp, sc),
      notch: evaluate(stages.notch, sc),
      all: evaluate(all, sc),
      opt: best.best,
      wiener: wienerReference(sc),
      parts: [...hpStages, ...lpStages, notchStage],
      bodeAll: bode(all, freqs),
      freqs,
    };
  }, [mains]);

  const db = (x: number) => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)} dB`;
  const delta = (x: number) => `${x - r.snrIn >= 0 ? '+' : '−'}${Math.abs(x - r.snrIn).toFixed(1)} dB`;
  const view = (y: Float64Array) => y.subarray(r.sc.fs * 2, r.sc.fs * 5); // skip start-up transient
  const t = useMemo(() => Float64Array.from({ length: r.sc.fs * 3 }, (_, i) => 2 + i / r.sc.fs), [r]);
  const p = r.opt.params as { nl: number; hp: number; lp: number; notch: boolean };

  const stages = [
    { key: 'hp', title: 'High-pass 0.5 Hz', note: 'Removes baseline wander.', ev: r.hp },
    { key: 'lp', title: 'Low-pass 40 Hz', note: 'Removes muscle and high-frequency noise.', ev: r.lp },
    { key: 'notch', title: `Twin-T notch ${mains} Hz`, note: 'Removes mains hum.', ev: r.notch },
    { key: 'all', title: 'Combined chain', note: 'All three stages in series, as built.', ev: r.all },
    {
      key: 'opt',
      title: 'Optimal (sweep)',
      note: `HP ${p.hp} Hz · LP ${p.lp} Hz, ${p.nl}-pole · ${p.notch ? `${mains} Hz notch` : 'no notch'}`,
      ev: r.opt,
    },
    { key: 'wiener', title: 'Wiener reference', note: 'Uses future samples: not buildable, a ceiling to compare against.', ev: r.wiener },
  ];
  const bestKey = stages.filter((s) => s.key !== 'wiener').reduce((a, b) => (b.ev.snrDb > a.ev.snrDb ? b : a)).key;

  const top = process.env.EXPO_OS === 'web' ? WebTopInset : process.env.EXPO_OS === 'ios' ? Spacing.two : insets.top + Spacing.three;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.scroll, { paddingTop: top }]}>
      <Head>
        <title>Filter Lab · SensorKit</title>
      </Head>
      <View style={styles.header}>
        <ThemedText type="largeTitle" accessibilityRole="header">
          Filter Lab
        </ThemedText>
        <ThemedText type="callout" themeColor="textSecondary">
          An AD8232-style ECG chain, one stage at a time.
        </ThemedText>
      </View>

      <SyntheticNotice text="Illustrative ECG model: not a recording, not datasheet data." />

      <Card>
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
      </Card>

      <Card>
        <CardHeader title="Input" subtitle="What reaches the electrodes" icon={Icons.wave} trailing={<Badge label={`SNR ${db(r.snrIn)}`} />} />
        <Legend
          items={[
            { label: 'Noisy input', color: theme.seriesNoisy, muted: true },
            { label: 'Clean reference', color: theme.seriesClean },
          ]}
        />
        <LinePlot
          xLabel="s"
          yLabel="mV"
          series={[
            { name: 'Noisy input', x: t, y: view(r.sc.noisy), color: theme.seriesNoisy, emphasis: 'muted' },
            { name: 'Clean reference', x: t, y: view(r.sc.clean), color: theme.seriesClean, emphasis: 'primary' },
          ]}
        />
      </Card>

      <ThemedText type="overline" themeColor="textSecondary" style={styles.section} accessibilityRole="header">
        Stages
      </ThemedText>
      <Legend
        items={[
          { label: 'Clean reference', color: theme.seriesClean },
          { label: 'Filtered output', color: theme.seriesOutput },
        ]}
      />

      {stages.map((s) => (
        <Card key={s.key}>
          <View style={styles.stageHead}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.titleRow}>
                <ThemedText type="headline" accessibilityRole="header">
                  {s.title}
                </ThemedText>
                {s.key === bestKey && <Badge label="Best buildable" tone="success" icon={Icons.ok} />}
              </View>
              <ThemedText type="footnote" themeColor="textSecondary">
                {s.note}
              </ThemedText>
            </View>
          </View>
          <View style={styles.stats}>
            <Stat label="Output SNR" value={db(s.ev.snrDb)} />
            <Stat label="vs input" value={delta(s.ev.snrDb)} />
          </View>
          <LinePlot
            height={150}
            xLabel="s"
            yLabel="mV"
            series={[
              { name: 'Clean reference', x: t, y: view(r.sc.clean), color: theme.seriesClean, emphasis: 'muted' },
              { name: 'Filtered output', x: t, y: view(s.ev.output), color: theme.seriesOutput, emphasis: 'primary' },
            ]}
          />
        </Card>
      ))}

      <Card>
        <CardHeader title="Combined frequency response" subtitle="Magnitude vs log frequency, 0.05 – 500 Hz" icon={Icons.tune} />
        <LinePlot
          logX
          xLabel="Hz"
          yLabel="dB"
          height={180}
          refLines={[{ y: -3, label: '−3 dB' }]}
          series={[{ name: 'Magnitude', x: r.freqs, y: r.bodeAll.map((b) => b.magDb), color: theme.seriesOutput, emphasis: 'primary' }]}
        />
      </Card>

      <Card>
        <CardHeader title="Parts" subtitle="Snapped to E-series values" icon={Icons.chip} />
        <View style={{ gap: Spacing.three }}>
          {r.parts.map((pt, i) => (
            <View key={pt.id} style={{ gap: Spacing.two }}>
              {i > 0 && <Divider />}
              <ThemedText type="subhead" style={{ fontWeight: '600' }}>
                {pt.label}
              </ThemedText>
              <View style={styles.values}>
                {pt.components.map((c) => (
                  <View key={c.ref} style={[styles.value, { backgroundColor: theme.surfaceMuted }]}>
                    <ThemedText type="caption" themeColor="textSecondary">
                      {c.ref}
                    </ThemedText>
                    <ThemedText type="mono" selectable>
                      {formatEng(c.value, c.unit)}
                    </ThemedText>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  header: { gap: Spacing.one, paddingTop: Spacing.two },
  section: { marginTop: Spacing.two, marginBottom: -Spacing.two, paddingHorizontal: Spacing.one },
  stageHead: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  values: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  value: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radius.tag, borderCurve: 'continuous', minWidth: 72 },
});
