/**
 * Oscilloscope view of a sampled signal.
 *
 * Looks and reads like a bench scope: a dark screen, a 10 × 8 graticule with
 * the centre axes ticked, a V/div and s/div readout, and traces that glow.
 * A beam sweeps left to right and draws the traces as it goes, then holds and
 * starts again; the previous sweep stays faintly visible, like phosphor.
 *
 * Performance: the traces are drawn once per data change (decimated, memoised).
 * The sweep moves two plain Views with a transform on the UI thread, so it
 * costs no React renders. It stops when the screen is not focused, when the
 * user turns animation off in Settings, or under the system's reduced motion.
 *
 * Touch: a horizontal drag shows a cursor with every trace's value. Vertical
 * drags are left to the page scroll.
 */
import { formatEng } from '@sensorkit/engine';
import { useIsFocused } from 'expo-router';
import { memo, useEffect, useMemo, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { G, Line, Path } from 'react-native-svg';

import { Radius, SvgFonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSettings } from '@/state/settings';

/** Scope colours: the same in light and dark themes (a scope screen is always dark). */
export const SCOPE = {
  screen: '#070B0A',
  bezel: '#1B2120',
  grid: 'rgba(170, 200, 190, 0.13)',
  axis: 'rgba(170, 200, 190, 0.32)',
  label: '#9DB2AA',
  /** Channel colours, picked for separation on black and for colour-blind viewers. */
  ch1: '#8B9590', // noisy input: dim, sits underneath
  ch2: '#3CC8F0', // clean reference: cyan
  ch3: '#F5D33A', // filtered output: yellow
};

export interface ScopeSeries {
  name: string;
  y: ArrayLike<number>;
  color: string;
  /** primary: bright and glowing. muted: thin, under everything. */
  emphasis?: 'primary' | 'normal' | 'muted';
}

interface Props {
  series: ScopeSeries[];
  /** Seconds per sample. */
  dt: number;
  /** Time of the first sample, s. */
  t0?: number;
  height?: number;
  unit: string;
  /** One sweep across the screen, ms. */
  sweepMs?: number;
  accessibilityLabel?: string;
}

const DIV_X = 10;
const DIV_Y = 8;
const MAX_POINTS = 420;

function decimate(y: ArrayLike<number>, maxPoints: number): [number, number][] {
  const n = y.length;
  if (n <= maxPoints) return Array.from({ length: n }, (_, i) => [i, y[i]]);
  const bucket = Math.ceil(n / (maxPoints / 2));
  const out: [number, number][] = [];
  for (let i = 0; i < n; i += bucket) {
    let lo = i;
    let hi = i;
    for (let j = i; j < Math.min(n, i + bucket); j++) {
      if (y[j] < y[lo]) lo = j;
      if (y[j] > y[hi]) hi = j;
    }
    const [a, b] = lo < hi ? [lo, hi] : [hi, lo];
    out.push([a, y[a]], [b, y[b]]);
  }
  return out;
}

/** Smallest 1-2-5 step with `div` divisions covering [lo, hi], and the bottom gridline. */
function voltsPerDiv(lo: number, hi: number) {
  const span = Math.max(hi - lo, Math.abs(hi) * 1e-3, 1e-12);
  let mag = 10 ** Math.floor(Math.log10(span / DIV_Y));
  for (let guard = 0; guard < 6; guard++) {
    for (const m of [1, 2, 5]) {
      const step = m * mag;
      const bottom = Math.floor(lo / step) * step;
      if (bottom + DIV_Y * step >= hi) {
        // centre the trace vertically when there is spare room
        const spare = Math.floor((bottom + DIV_Y * step - hi - (lo - bottom)) / step / 2);
        return { step, bottom: bottom - Math.max(0, spare) * step };
      }
    }
    mag *= 10;
  }
  return { step: span / DIV_Y, bottom: lo };
}

const fmtDiv = (v: number, unit: string) => formatEng(v, unit).replace(/\.0+(?=\D)/, '');

const TraceLayer = memo(function TraceLayer({ paths, w, h }: { paths: { d: string; color: string; e: ScopeSeries['emphasis'] }[]; w: number; h: number }) {
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
      {paths.map((p, i) => {
        const e = p.e ?? 'normal';
        return (
          <G key={i}>
            {e !== 'muted' && <Path d={p.d} fill="none" stroke={p.color} strokeOpacity={e === 'primary' ? 0.28 : 0.18} strokeWidth={e === 'primary' ? 7 : 5} strokeLinejoin="round" strokeLinecap="round" />}
            <Path d={p.d} fill="none" stroke={p.color} strokeOpacity={e === 'muted' ? 0.75 : 1} strokeWidth={e === 'primary' ? 1.8 : e === 'muted' ? 1 : 1.4} strokeLinejoin="round" strokeLinecap="round" />
          </G>
        );
      })}
    </Svg>
  );
});

const Graticule = memo(function Graticule({ w, h }: { w: number; h: number }) {
  const lines = [];
  for (let i = 1; i < DIV_X; i++) {
    const x = (i * w) / DIV_X;
    lines.push(<Line key={`x${i}`} x1={x} x2={x} y1={0} y2={h} stroke={i === DIV_X / 2 ? SCOPE.axis : SCOPE.grid} strokeWidth={1} strokeDasharray={i === DIV_X / 2 ? undefined : '1 3'} />);
  }
  for (let i = 1; i < DIV_Y; i++) {
    const y = (i * h) / DIV_Y;
    lines.push(<Line key={`y${i}`} x1={0} x2={w} y1={y} y2={y} stroke={i === DIV_Y / 2 ? SCOPE.axis : SCOPE.grid} strokeWidth={1} strokeDasharray={i === DIV_Y / 2 ? undefined : '1 3'} />);
  }
  // minor ticks on the centre axes: 5 per division
  const ticks = [];
  for (let i = 0; i <= DIV_X * 5; i++) {
    const x = (i * w) / (DIV_X * 5);
    ticks.push(<Line key={`tx${i}`} x1={x} x2={x} y1={h / 2 - 3} y2={h / 2 + 3} stroke={SCOPE.axis} strokeWidth={1} />);
  }
  for (let i = 0; i <= DIV_Y * 5; i++) {
    const y = (i * h) / (DIV_Y * 5);
    ticks.push(<Line key={`ty${i}`} x1={w / 2 - 3} x2={w / 2 + 3} y1={y} y2={y} stroke={SCOPE.axis} strokeWidth={1} />);
  }
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
      {lines}
      {ticks}
    </Svg>
  );
});

export function ScopePlot({ series, dt, t0 = 0, height = 220, unit, sweepMs = 2600, accessibilityLabel }: Props) {
  const [w, setW] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const focused = useIsFocused();
  const reduce = useReducedMotion();
  const { animate } = useSettings().settings;
  const live = animate && !reduce && focused && w > 0;

  const n = series[0]?.y.length ?? 0;
  const geo = useMemo(() => {
    if (!w || !n) return null;
    let lo = Infinity;
    let hi = -Infinity;
    const pts = series.map((s) => decimate(s.y, MAX_POINTS));
    for (const p of pts)
      for (const [, v] of p)
        if (Number.isFinite(v)) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
    const vd = voltsPerDiv(lo, hi);
    const sx = (i: number) => (i / Math.max(1, n - 1)) * w;
    const sy = (v: number) => height - ((v - vd.bottom) / (vd.step * DIV_Y)) * height;
    const paths = pts.map((p, k) => ({
      d: p
        .filter(([, v]) => Number.isFinite(v))
        .map(([i, v], j) => `${j ? 'L' : 'M'}${sx(i).toFixed(1)} ${sy(v).toFixed(1)}`)
        .join(''),
      color: series[k].color,
      e: series[k].emphasis,
    }));
    // draw muted first, primary last
    const rank = (e: ScopeSeries['emphasis']) => (e === 'muted' ? 0 : e === 'primary' ? 2 : 1);
    paths.sort((a, b) => rank(a.e) - rank(b.e));
    return { paths, vd, sy };
  }, [series, w, n, height]);

  // sweep: 0 → 1 across the screen, hold, restart
  const p = useSharedValue(1);
  useEffect(() => {
    if (!live) {
      cancelAnimation(p);
      p.set(1);
      return;
    }
    p.set(0);
    p.set(
      withRepeat(
        withSequence(withTiming(1, { duration: sweepMs, easing: Easing.linear }), withTiming(1, { duration: 700 }), withTiming(0, { duration: 0 })),
        -1,
      ),
    );
    return () => cancelAnimation(p);
  }, [live, sweepMs, p, series]);
  const coverStyle = useAnimatedStyle(() => ({ transform: [{ translateX: p.get() * w }] }));
  const beamStyle = useAnimatedStyle(() => ({ transform: [{ translateX: p.get() * w - 1 }], opacity: p.get() >= 1 ? 0 : 1 }));

  // horizontal drags only: vertical movement stays with the page scroll
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: (e) => setCursor(e.nativeEvent.locationX),
      onPanResponderMove: (e) => setCursor(e.nativeEvent.locationX),
      onPanResponderRelease: () => setCursor(null),
      onPanResponderTerminate: () => setCursor(null),
      onPanResponderTerminationRequest: () => true,
    }),
  );

  const span = n * dt;
  const readout =
    cursor !== null && n > 0
      ? (() => {
          const x = Math.max(0, Math.min(w, cursor));
          const i = Math.round((x / Math.max(1, w)) * (n - 1));
          return { x, t: t0 + i * dt, rows: series.map((s) => ({ name: s.name, color: s.color, v: s.y[i] })) };
        })()
      : null;

  const label =
    accessibilityLabel ??
    `Oscilloscope: ${series.map((s) => s.name).join(', ')}. ${geo ? `${fmtDiv(geo.vd.step, unit)} per division, ` : ''}${fmtDiv(span / DIV_X, 's')} per division.`;

  return (
    <View style={[styles.bezel, { backgroundColor: SCOPE.bezel }]}>
      <View
        style={[styles.screen, { height, backgroundColor: SCOPE.screen }]}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        {...pan.panHandlers}
        {...({
          onPointerMove: (e: { nativeEvent: { offsetX?: number; pointerType?: string } }) => {
            if (e.nativeEvent.pointerType === 'mouse' && e.nativeEvent.offsetX !== undefined) setCursor(e.nativeEvent.offsetX);
          },
          onPointerLeave: () => setCursor(null),
        } as object)}>
        {geo && <TraceLayer paths={geo.paths} w={w} h={height} />}
        {/* phosphor: the part not yet swept shows the last sweep, dimmed */}
        {w > 0 && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.cover, coverStyle]} />}
        {w > 0 && <Animated.View pointerEvents="none" style={[styles.beam, beamStyle]} />}
        {w > 0 && <Graticule w={w} h={height} />}
        {readout && (
          <>
            <View pointerEvents="none" style={[styles.cursor, { left: readout.x }]} />
            <View pointerEvents="none" style={[styles.tip, readout.x > w / 2 ? { right: w - readout.x + 8 } : { left: readout.x + 8 }]}>
              <Text style={styles.tipT}>t = {readout.t.toFixed(3)} s</Text>
              {readout.rows.map((r) => (
                <Text key={r.name} style={[styles.tipV, { color: r.color }]} numberOfLines={1}>
                  {r.name}: {Number.isFinite(r.v) ? formatEng(r.v, unit.split(' ')[0]) : '—'}
                </Text>
              ))}
            </View>
          </>
        )}
      </View>
      <View style={styles.readouts}>
        {geo && (
          <Text style={styles.readout}>
            {fmtDiv(geo.vd.step, unit.split(' ')[0])}/div
          </Text>
        )}
        <Text style={styles.readout}>{fmtDiv(span / DIV_X, 's')}/div</Text>
        <View style={{ flex: 1 }} />
        <Text style={[styles.readout, { color: live ? '#5BE38A' : SCOPE.label }]}>{live ? '● RUN' : '■ HOLD'}</Text>
      </View>
    </View>
  );
}

/** Legend in scope colours: names every trace so colour is never the only cue. */
export function ScopeLegend({ items }: { items: { label: string; color: string }[] }) {
  const theme = useTheme();
  return (
    <View style={styles.legend}>
      {items.map((it, i) => (
        <View key={it.label} style={styles.legendItem}>
          <View style={[styles.legendChip, { borderColor: it.color }]}>
            <Text style={[styles.legendCh, { color: it.color }]}>CH{i + 1}</Text>
          </View>
          <Text style={[styles.legendText, { color: theme.textSecondary }]}>{it.label}</Text>
        </View>
      ))}
    </View>
  );
}

const mono = { fontFamily: SvgFonts.mono, fontVariant: ['tabular-nums' as const] };

const styles = StyleSheet.create({
  bezel: { borderRadius: Radius.tile, borderCurve: 'continuous', padding: 6, gap: 6 },
  screen: { borderRadius: 8, overflow: 'hidden' },
  cover: { backgroundColor: SCOPE.screen, opacity: 0.84 },
  beam: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 2, backgroundColor: '#E8FFF4', boxShadow: '0 0 10px 3px rgba(120, 255, 200, 0.55)' },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.7)' },
  tip: { position: 'absolute', top: 6, padding: 8, gap: 2, borderRadius: 8, backgroundColor: 'rgba(12,18,17,0.92)', borderWidth: StyleSheet.hairlineWidth, borderColor: SCOPE.axis, maxWidth: 220 },
  tipT: { ...mono, fontSize: 11, color: SCOPE.label },
  tipV: { ...mono, fontSize: 11, fontWeight: '600' },
  readouts: { flexDirection: 'row', gap: 12, paddingHorizontal: 6, paddingBottom: 2 },
  readout: { ...mono, fontSize: 11, color: SCOPE.label, fontWeight: '600' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendChip: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, backgroundColor: SCOPE.screen },
  legendCh: { ...mono, fontSize: 10, fontWeight: '700' },
  legendText: { fontSize: 12, fontWeight: '500' },
});
