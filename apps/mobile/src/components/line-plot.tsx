/**
 * Line chart for sampled signals and Bode plots.
 *
 * - Traces are straight segments between samples (no smoothing: a spline would invent
 *   values and ring around R peaks). Min/max decimation keeps peaks.
 * - Recessive grid and axes with "nice" ticks; log-x gets decade ticks.
 * - The emphasised series gets a faint area fill; muted series sit underneath.
 * - Hover (web) or drag (touch) shows a crosshair with every series' value.
 */
import { formatEng } from '@sensorkit/engine';
import { useMemo, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadow, SvgFonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface Series {
  name: string;
  y: ArrayLike<number>;
  /** Optional x values (monotonic); defaults to sample index. */
  x?: ArrayLike<number>;
  color: string;
  /** primary: thicker, area fill. muted: thin, under everything. */
  emphasis?: 'primary' | 'normal' | 'muted';
}

interface Props {
  series: Series[];
  height?: number;
  /** Max points drawn per series (min/max decimation keeps peaks such as R waves). */
  maxPoints?: number;
  logX?: boolean;
  /** Unit of y, e.g. "mV" or "dB". */
  yLabel?: string;
  /** Unit of x, e.g. "s" or "Hz". */
  xLabel?: string;
  /** Horizontal reference lines, e.g. −3 dB. */
  refLines?: { y: number; label: string }[];
  /** Accessible summary; a default is built from the series names. */
  accessibilityLabel?: string;
}

const PAD = { l: 44, r: 12, t: 24, b: 26 };

function decimate(x: ArrayLike<number>, y: ArrayLike<number>, maxPoints: number): [number, number][] {
  const n = y.length;
  if (n <= maxPoints) return Array.from({ length: n }, (_, i) => [x[i], y[i]]);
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
    out.push([x[a], y[a]], [x[b], y[b]]);
  }
  return out;
}

/** 1-2-5 "nice" ticks covering [lo, hi]. */
function niceTicks(lo: number, hi: number, count = 4) {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? 10 * mag;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) ticks.push(Number(v.toPrecision(12)));
  return { ticks, lo: start, hi: end, step };
}

function fmtTick(v: number, step: number) {
  return fmtTickRaw(v, step).replace('-', '−');
}

function fmtTickRaw(v: number, step: number) {
  if (v === 0) return '0';
  const digits = Math.max(0, -Math.floor(Math.log10(step)));
  return Math.abs(v) >= 1000 ? formatEng(v, '').trim() : v.toFixed(Math.min(digits, 3));
}

function fmtValue(v: number) {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a !== 0 && (a < 0.01 || a >= 10000)) return v.toExponential(2);
  return Number(v.toPrecision(3)).toString();
}

function fmtX(v: number, unit?: string) {
  if (unit === 'Hz') return formatEng(v, 'Hz');
  if (unit === 's') return `${v.toFixed(2)} s`;
  return fmtValue(v);
}

function nearest(pts: [number, number][], xv: number) {
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid][0] < xv) lo = mid;
    else hi = mid;
  }
  return Math.abs(pts[lo][0] - xv) <= Math.abs(pts[hi][0] - xv) ? lo : hi;
}

export function LinePlot({ series, height = 180, maxPoints = 600, logX = false, yLabel, xLabel, refLines, accessibilityLabel }: Props) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const w = Math.max(1, width);
  const plotW = Math.max(1, w - PAD.l - PAD.r);
  const plotH = height - PAD.t - PAD.b;

  const geo = useMemo(() => {
    const pts = series.map((s) => {
      const x = s.x ?? Float64Array.from({ length: s.y.length }, (_, i) => i);
      return decimate(logX ? Array.from(x, (v) => Math.log10(v)) : x, s.y, maxPoints);
    });
    const all = pts.flat();
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]).filter(Number.isFinite);
    for (const r of refLines ?? []) ys.push(r.y);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const yt = niceTicks(Math.min(...ys), Math.max(...ys));
    const sx = (v: number) => PAD.l + ((v - x0) / (x1 - x0 || 1)) * plotW;
    const sy = (v: number) => PAD.t + (1 - (v - yt.lo) / (yt.hi - yt.lo || 1)) * plotH;
    const paths = pts.map((p) =>
      p
        .filter(([, b]) => Number.isFinite(b))
        .map(([a, b], i) => `${i ? 'L' : 'M'}${sx(a).toFixed(1)} ${sy(b).toFixed(1)}`)
        .join(''),
    );
    let xTicks: { v: number; label: string }[];
    if (logX) {
      xTicks = [];
      for (let d = Math.ceil(x0); d <= Math.floor(x1); d++) xTicks.push({ v: d, label: formatEng(10 ** d, xLabel ?? '').trim() });
    } else {
      const t = niceTicks(x0, x1, Math.max(2, Math.round(plotW / 90)));
      xTicks = t.ticks.filter((v) => v >= x0 && v <= x1).map((v) => ({ v, label: fmtTick(v, t.step) }));
    }
    return { pts, paths, sx, sy, x0, x1, yt, xTicks };
  }, [series, plotW, plotH, maxPoints, logX, refLines, xLabel]);

  const primary = series.findIndex((s) => s.emphasis === 'primary');
  const order = series.map((_, i) => i).sort((a, b) => rank(series[a].emphasis) - rank(series[b].emphasis));
  const gradId = `area-${series.map((s) => s.name).join('-').replace(/[^a-z0-9-]/gi, '')}`;
  const baseY = geo.sy(Math.max(geo.yt.lo, Math.min(geo.yt.hi, 0)));

  // crosshair
  const hover = useMemo(() => {
    if (hoverX === null || width === 0) return null;
    const px = Math.max(PAD.l, Math.min(PAD.l + plotW, hoverX));
    const xv = geo.x0 + ((px - PAD.l) / plotW) * (geo.x1 - geo.x0);
    const ref = geo.pts[primary >= 0 ? primary : 0];
    const i = nearest(ref, xv);
    const xd = ref[i][0];
    return {
      px: geo.sx(xd),
      xValue: logX ? 10 ** xd : xd,
      rows: series.map((s, k) => {
        const j = nearest(geo.pts[k], xd);
        const [, y] = geo.pts[k][j];
        return { name: s.name, color: s.color, y, py: geo.sy(y) };
      }),
    };
  }, [hoverX, width, plotW, geo, primary, series, logX]);

  // Only a sideways drag shows the crosshair; vertical drags scroll the page.
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: (e) => setHoverX(e.nativeEvent.locationX),
      onPanResponderMove: (e) => setHoverX(e.nativeEvent.locationX),
      onPanResponderRelease: () => setHoverX(null),
      onPanResponderTerminate: () => setHoverX(null),
      onPanResponderTerminationRequest: () => true,
    }),
  );
  const label =
    accessibilityLabel ??
    `Chart of ${series.map((s) => s.name).join(', ')}. Y from ${fmtValue(geo.yt.lo)} to ${fmtValue(geo.yt.hi)}${yLabel ? ' ' + yLabel : ''}.`;

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ alignSelf: 'stretch', height }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      {...pan.panHandlers}
      {...({
        onPointerMove: (e: { nativeEvent: { offsetX?: number; locationX?: number; pointerType?: string } }) => {
          if (e.nativeEvent.pointerType === 'mouse') setHoverX(e.nativeEvent.offsetX ?? e.nativeEvent.locationX ?? null);
        },
        onPointerLeave: () => setHoverX(null),
      } as object)}>
      {width > 0 && (
        <Svg width={w} height={height} pointerEvents="none">
          <Defs>
            {primary >= 0 && (
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={series[primary].color} stopOpacity={0.22} />
                <Stop offset="1" stopColor={series[primary].color} stopOpacity={0} />
              </LinearGradient>
            )}
          </Defs>

          {/* grid + y ticks */}
          {geo.yt.ticks.map((v) => (
            <G key={`y${v}`}>
              <Line x1={PAD.l} x2={PAD.l + plotW} y1={geo.sy(v)} y2={geo.sy(v)} stroke={v === 0 ? theme.axis : theme.grid} strokeWidth={1} />
              <SvgText x={PAD.l - 8} y={geo.sy(v) + 4} fontSize={10} fill={theme.textTertiary} textAnchor="end" fontFamily={SvgFonts.mono}>
                {fmtTick(v, geo.yt.step)}
              </SvgText>
            </G>
          ))}
          {/* x ticks */}
          {geo.xTicks.map((t) => (
            <G key={`x${t.v}`}>
              <Line x1={geo.sx(t.v)} x2={geo.sx(t.v)} y1={PAD.t} y2={PAD.t + plotH} stroke={theme.grid} strokeWidth={1} />
              <SvgText x={geo.sx(t.v)} y={height - 8} fontSize={10} fill={theme.textTertiary} textAnchor="middle" fontFamily={SvgFonts.mono}>
                {t.label}
              </SvgText>
            </G>
          ))}
          {yLabel && (
            <SvgText x={0} y={10} fontSize={10} fill={theme.textTertiary} textAnchor="start" fontWeight="600" fontFamily={SvgFonts.sans}>
              {yLabel}
            </SvgText>
          )}
          {!logX && xLabel && (
            <SvgText x={PAD.l + plotW} y={height - 8} fontSize={10} fill={theme.textTertiary} textAnchor="end" fontWeight="600" fontFamily={SvgFonts.sans}>
              {xLabel}
            </SvgText>
          )}

          {/* reference lines */}
          {refLines?.map((r) => (
            <G key={r.label}>
              <Line x1={PAD.l} x2={PAD.l + plotW} y1={geo.sy(r.y)} y2={geo.sy(r.y)} stroke={theme.textTertiary} strokeWidth={1} strokeDasharray="3 4" />
              <SvgText x={PAD.l + plotW - 2} y={geo.sy(r.y) - 5} fontSize={10} fill={theme.textSecondary} textAnchor="end" fontWeight="600" fontFamily={SvgFonts.sans}>
                {r.label}
              </SvgText>
            </G>
          ))}

          {/* area under the emphasised series */}
          {primary >= 0 && !logX && geo.paths[primary] && (
            <Path
              d={`${geo.paths[primary]}L${geo.sx(geo.pts[primary][geo.pts[primary].length - 1][0]).toFixed(1)} ${baseY}L${geo.sx(geo.pts[primary][0][0]).toFixed(1)} ${baseY}Z`}
              fill={`url(#${gradId})`}
            />
          )}

          {order.map((i) => {
            const e = series[i].emphasis ?? 'normal';
            return (
              <Path
                key={series[i].name}
                d={geo.paths[i]}
                fill="none"
                stroke={series[i].color}
                strokeWidth={e === 'primary' ? 2 : e === 'muted' ? 1 : 1.5}
                strokeOpacity={e === 'muted' ? 0.9 : 1}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            );
          })}

          {hover && (
            <G>
              <Line x1={hover.px} x2={hover.px} y1={PAD.t} y2={PAD.t + plotH} stroke={theme.textTertiary} strokeWidth={1} />
              {hover.rows.map((r) =>
                Number.isFinite(r.y) ? <Circle key={r.name} cx={hover.px} cy={r.py} r={4} fill={r.color} stroke={theme.surface} strokeWidth={2} /> : null,
              )}
            </G>
          )}
        </Svg>
      )}

      {hover && (
        <View
          pointerEvents="none"
          style={[
            styles.tip,
            { backgroundColor: theme.surface, borderColor: theme.border, boxShadow: Shadow.float },
            hover.px > w / 2 ? { right: w - hover.px + 10 } : { left: hover.px + 10 },
          ]}>
          <ThemedText type="caption" themeColor="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>
            {fmtX(hover.xValue, xLabel)}
          </ThemedText>
          {hover.rows.map((r) => (
            <View key={r.name} style={styles.tipRow}>
              <View style={[styles.swatch, { backgroundColor: r.color }]} />
              <ThemedText type="caption" style={{ flexShrink: 1 }} numberOfLines={1}>
                {r.name}
              </ThemedText>
              <ThemedText type="monoSmall" style={{ marginLeft: 'auto' }}>
                {fmtValue(r.y).replace('-', '−')}
                {yLabel ? ` ${yLabel.split(' (')[0]}` : ''}
              </ThemedText>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const rank = (e: Series['emphasis']) => (e === 'muted' ? 0 : e === 'primary' ? 2 : 1);

/** Legend: names every colour on the chart, so identity never rests on colour alone. */
export function Legend({ items }: { items: { label: string; color: string; muted?: boolean }[] }) {
  return (
    <View style={styles.legend}>
      {items.map((it) => (
        <View key={it.label} style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: it.color, height: it.muted ? 2 : 3 }]} />
          <ThemedText type="caption" themeColor="textSecondary">
            {it.label}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tip: {
    position: 'absolute',
    top: 8,
    minWidth: 180,
    maxWidth: 240,
    padding: 10,
    gap: 4,
    borderRadius: Radius.tile,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendLine: { width: 14, borderRadius: 2 },
});
