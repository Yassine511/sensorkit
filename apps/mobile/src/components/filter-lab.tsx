/**
 * Filter Lab: a step-by-step lesson on one sensor's own signal chain.
 *
 *   1. The raw signal: what the ADC would read with no filtering.
 *   2..n. Each filter stage in turn: what it does, why it is there, its formula,
 *         its frequency response, and the signal after it (on the scope).
 *   n+1. The best filter found by searching candidates.
 *   n+2. The Wiener limit: the best any linear filter could do with hindsight.
 *
 * The simulation runs off the render path (useSimulation); the scope animates
 * on the UI thread.
 */
import type { Simulation, SimResult, Teach } from '@sensorkit/designer';
import { formatEng, logspace, stepsMagDb } from '@sensorkit/engine';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { LinePlot } from '@/components/line-plot';
import { MathText } from '@/components/math-text';
import { SCOPE, ScopeLegend, ScopePlot } from '@/components/scope-plot';
import { ThemedText } from '@/components/themed-text';
import { Badge, Icon, Icons, PressableScale, Stat, SyntheticNotice, type IconName, type Tone } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useSimulation } from '@/hooks/use-simulation';
import { useTheme } from '@/hooks/use-theme';

type LessonStep = {
  id: string;
  title: string;
  where?: { label: string; tone: Tone; icon: IconName };
  teach: Teach;
  output: Float64Array | null;
  snrDb: number;
  prevSnrDb: number;
  stageIndex?: number;
};

const dbs = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;

function buildSteps(sim: Simulation, r: SimResult): LessonStep[] {
  const steps: LessonStep[] = [
    {
      id: 'raw',
      title: 'The raw signal',
      teach: {
        what: sim.scenario,
        why: 'Cyan is the true signal, grey is what the ADC would read with no filtering at all. Every step after this one removes part of the difference.',
        formula: 'SNR = 10·log_{10}\\frac{P_{signal}}{P_{noise}}',
      },
      output: null,
      snrDb: r.inputSnrDb,
      prevSnrDb: r.inputSnrDb,
    },
  ];
  let prev = r.inputSnrDb;
  sim.stages.forEach((s, i) => {
    const tr = r.stages[i];
    steps.push({
      id: s.id,
      title: s.label,
      where: s.onboard
        ? { label: 'Inside the sensor', tone: 'neutral', icon: Icons.chip }
        : s.firmware
          ? { label: 'In firmware', tone: 'accent', icon: Icons.chip }
          : { label: 'Parts on your board', tone: 'success', icon: Icons.cable },
      teach: s.teach,
      output: tr.output,
      snrDb: tr.snrDb,
      prevSnrDb: prev,
      stageIndex: i,
    });
    prev = tr.snrDb;
  });
  steps.push({
    id: 'optimal',
    title: 'The best filter found',
    teach: {
      what: `Of ${sim.sweep.length} candidate filters, “${r.optimal.label.replace('Optimal: ', '')}” comes closest to the true signal.`,
      why: 'Each candidate runs on the same noisy signal and is scored by its mean squared error against the clean one, after allowing for a small delay. Compare its SNR with your chain: if they are close, your chain is already near the best this family can do.',
      formula: 'MSE = \\frac{1}{N}\\sum_{n} (y[n] − s[n])^{2}',
    },
    output: r.optimal.output,
    snrDb: r.optimal.snrDb,
    prevSnrDb: r.combined.snrDb,
  });
  steps.push({
    id: 'wiener',
    title: 'The Wiener limit',
    teach: {
      what: 'The Wiener filter is the best any linear filter can do when it knows the signal and noise spectra and may use future samples.',
      why: 'It cannot be built in real time, because it looks ahead. It is a yardstick: no causal linear filter on this signal can beat it.',
      formula: 'H(f) = \\frac{S_{s}(f)}{S_{s}(f) + S_{n}(f)}',
    },
    output: r.wiener.output,
    snrDb: r.wiener.snrDb,
    prevSnrDb: r.combined.snrDb,
  });
  return steps;
}

function Bode({ sim, stageIndex, fs }: { sim: Simulation; stageIndex: number; fs: number }) {
  const theme = useTheme();
  const steps = sim.stages[stageIndex].steps;
  const pts = useMemo(() => {
    // a stage that runs at its own sample rate has a response only up to half that rate
    const own = steps.flatMap((st) => (st.kind === 'bosch-iir' || st.kind === 'hold' ? [st.rateHz / 2] : []));
    const f = logspace(Math.max(0.01, sim.bandHz / 100), Math.min(fs / 2, ...own), 120);
    const mag = f.map((x) => stepsMagDb(steps, x));
    if (mag.some((m) => m === null)) return null;
    return { f: Float64Array.from(f), mag: Float64Array.from(mag as number[]) };
  }, [steps, sim.bandHz, fs]);
  if (!pts)
    return (
      <View style={[styles.note, { backgroundColor: theme.surfaceMuted }]}>
        <Icon name={Icons.info} size={14} color={theme.textSecondary} />
        <ThemedText type="footnote" themeColor="textSecondary" style={{ flex: 1 }}>
          This stage is nonlinear (it sorts or rounds samples), so it has no frequency response. Judge it on the scope instead.
        </ThemedText>
      </View>
    );
  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedText type="subhead" style={{ fontWeight: '600' }}>
        Frequency response of this stage
      </ThemedText>
      <LinePlot
        logX
        xLabel="Hz"
        yLabel="dB"
        height={150}
        refLines={[{ y: -3, label: '−3 dB' }]}
        series={[{ name: 'Magnitude', x: pts.f, y: pts.mag, color: theme.seriesOutput, emphasis: 'primary' }]}
      />
    </View>
  );
}

function Stepper({ steps, at, onPick }: { steps: LessonStep[]; at: number; onPick: (i: number) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.dots} accessibilityRole="tablist">
      {steps.map((s, i) => {
        const on = i === at;
        const done = i < at;
        return (
          <Pressable
            key={s.id}
            onPress={() => onPick(i)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`Step ${i + 1}: ${s.title}`}
            hitSlop={{ top: 12, bottom: 12, left: 2, right: 2 }}
            style={[styles.dotHit, { flex: on ? 2.4 : 1 }]}>
            <View style={[styles.dot, { backgroundColor: on ? theme.accentSolid : done ? theme.accent : theme.surfacePressed, opacity: done && !on ? 0.45 : 1 }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

export function FilterLab({ sim, simKey }: { sim: Simulation; simKey: string }) {
  const theme = useTheme();
  const { result, stale } = useSimulation(sim, simKey);
  const any = result ?? stale;
  // a stale result from another option set is shown only if it has the same stages
  const r = any && any.stages.length === sim.stages.length ? any : null;
  const [at, setAt] = useState(0);
  const steps = useMemo(() => (r ? buildSteps(sim, r) : []), [sim, r]);
  const i = Math.min(at, Math.max(0, steps.length - 1));
  const step = steps[i];

  const skip = r ? Math.min(Math.round(r.fs), Math.floor(r.noisy.length / 5)) : 0;
  const series = useMemo(() => {
    if (!r || !step) return [];
    const v = (y: Float64Array) => y.subarray(skip);
    return [
      { name: 'Noisy input', y: v(r.noisy), color: SCOPE.ch1, emphasis: 'muted' as const },
      { name: 'True signal', y: v(r.clean), color: SCOPE.ch2, emphasis: step.output ? ('normal' as const) : ('primary' as const) },
      ...(step.output ? [{ name: 'After this step', y: v(step.output), color: SCOPE.ch3, emphasis: 'primary' as const }] : []),
    ];
  }, [r, step, skip]);

  if (!r || !step)
    return (
      <View style={{ gap: Spacing.three }}>
        <SyntheticNotice text={sim.description} />
        <View style={[styles.loading, { backgroundColor: SCOPE.screen }]}>
          <ActivityIndicator color={SCOPE.ch2} />
          <ThemedText type="footnote" style={{ color: SCOPE.label }}>
            Running {sim.sweep.length + sim.stages.length + 2} filters on the signal…
          </ThemedText>
        </View>
      </View>
    );

  const gain = step.snrDb - step.prevSnrDb;
  const span = (r.noisy.length - skip) / r.fs;
  const last = i === steps.length - 1;

  return (
    <View style={{ gap: Spacing.three, opacity: result ? 1 : 0.6 }}>
      <SyntheticNotice text={r.description} />

      <Stepper steps={steps} at={i} onPick={setAt} />

      <Animated.View key={step.id} entering={FadeIn.duration(160)} style={{ gap: Spacing.three }}>
        <View style={{ gap: 6 }}>
          <ThemedText type="overline" themeColor="textSecondary">
            Step {i + 1} of {steps.length}
          </ThemedText>
          <ThemedText type="title" accessibilityRole="header" style={{ fontSize: 20, lineHeight: 26 }}>
            {step.title}
          </ThemedText>
          {step.where && <Badge label={step.where.label} tone={step.where.tone} icon={step.where.icon} />}
        </View>

        <ThemedText type="callout" rich>
          {step.teach.what}
        </ThemedText>

        <View style={{ gap: Spacing.two }}>
          <ScopeLegend items={series.map((s) => ({ label: s.name, color: s.color }))} />
          <ScopePlot series={series} dt={1 / r.fs} t0={skip / r.fs} unit={r.unit} height={210} sweepMs={Math.round(Math.min(4200, Math.max(1800, span * 300)))} />
        </View>

        <View style={styles.stats}>
          <Stat label={i === 0 ? 'Input SNR' : 'SNR before'} value={dbs(step.prevSnrDb)} />
          {i > 0 && <Stat label="SNR after" value={dbs(step.snrDb)} />}
          {i > 0 && <Stat label="Change" value={`${gain >= 0 ? '+' : '−'}${Math.abs(gain).toFixed(1)} dB`} />}
        </View>

        <View style={[styles.why, { borderColor: theme.border }]}>
          <View style={styles.whyHead}>
            <Icon name={Icons.school} size={15} color={theme.accent} />
            <ThemedText type="subhead" style={{ fontWeight: '600', color: theme.accent }}>
              Why
            </ThemedText>
          </View>
          <ThemedText type="callout" themeColor="textSecondary" rich>
            {step.teach.why}
          </ThemedText>
          {step.teach.formula && (
            <View style={[styles.formula, { backgroundColor: theme.surfaceMuted }]}>
              <MathText>{step.teach.formula}</MathText>
            </View>
          )}
        </View>

        {step.stageIndex !== undefined && <Bode sim={sim} stageIndex={step.stageIndex} fs={r.fs} />}

        {step.id === 'optimal' && (
          <View style={{ gap: 6 }}>
            <ThemedText type="subhead" style={{ fontWeight: '600' }}>
              Top candidates
            </ThemedText>
            {r.ranked.slice(0, 5).map((c, k) => {
              const best = r.ranked[0].snrDb;
              const worst = Math.min(...r.ranked.map((x) => x.snrDb), r.inputSnrDb);
              const frac = Math.max(0.04, (c.snrDb - worst) / Math.max(1e-6, best - worst));
              return (
                <View key={c.label} style={styles.rankRow}>
                  <ThemedText type="footnote" style={{ flex: 1 }} numberOfLines={2}>
                    {k + 1}. {c.label}
                  </ThemedText>
                  <View style={[styles.barTrack, { backgroundColor: theme.surfaceMuted }]}>
                    <View style={[styles.bar, { width: `${frac * 100}%`, backgroundColor: k === 0 ? theme.accentSolid : theme.axis }]} />
                  </View>
                  <ThemedText type="monoSmall" style={{ width: 64, textAlign: 'right' }}>
                    {dbs(c.snrDb)}
                  </ThemedText>
                </View>
              );
            })}
          </View>
        )}
      </Animated.View>

      <View style={styles.nav}>
        <PressableScale
          onPress={() => setAt(i - 1)}
          disabled={i === 0}
          accessibilityRole="button"
          accessibilityLabel="Previous step"
          style={[styles.navBtn, { backgroundColor: theme.surfaceMuted, opacity: i === 0 ? 0.4 : 1 }]}>
          <Icon name={Icons.prev} size={16} color={theme.text} />
          <ThemedText type="subhead" style={{ fontWeight: '600' }}>
            Back
          </ThemedText>
        </PressableScale>
        <View style={{ flex: 1 }}>
        <PressableScale
          onPress={() => setAt(last ? 0 : i + 1)}
          accessibilityRole="button"
          accessibilityLabel={last ? 'Start the lesson again' : `Next step: ${steps[i + 1].title}`}
          style={[styles.navBtn, styles.navNext, { backgroundColor: theme.accentSolid }]}>
          <ThemedText type="subhead" style={{ fontWeight: '600', color: theme.onAccent }} numberOfLines={1}>
            {last ? 'Start again' : `Next: ${steps[i + 1].title.split(',')[0]}`}
          </ThemedText>
          <Icon name={last ? Icons.reset : Icons.next} size={16} color={theme.onAccent} />
        </PressableScale>
        </View>
      </View>

      <ThemedText type="footnote" themeColor="textTertiary">
        Drag sideways on the scope to read values. Sample rate {formatEng(r.fs, 'Hz')}; the first {(skip / r.fs).toFixed(1)} s, while filters settle, is not shown.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { height: 222, borderRadius: Radius.tile, alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  dots: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dotHit: { height: 20, justifyContent: 'center' },
  dot: { height: 6, borderRadius: 3 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  why: { gap: Spacing.two, padding: 14, borderRadius: Radius.tile, borderCurve: 'continuous', borderWidth: 1 },
  whyHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  formula: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: Radius.tag, borderCurve: 'continuous' },
  note: { flexDirection: 'row', gap: 8, padding: 12, borderRadius: Radius.tile, alignItems: 'flex-start' },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  barTrack: { width: 80, height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
  nav: { flexDirection: 'row', gap: Spacing.two },
  navBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: Radius.pill },
  navNext: { alignSelf: 'stretch' },
});
