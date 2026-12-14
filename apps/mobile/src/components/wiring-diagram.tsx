/**
 * Interactive schematic drawn from a design's ordered chain (sensor on the left,
 * MCU pin on the right). Tap a part to select it; the parent shows why it is
 * there and the formula that sized it.
 *
 * Visual language: a dotted canvas, round-capped 2 px wires, coloured nets
 * (supply rail, ground, signal), IEC box resistors, chips as rounded cards with
 * pin stubs, and every part labelled with a two-line tag (reference + value).
 * The selected part and its tag turn accent.
 */
import type { ChainElement, Part } from '@sensorkit/designer';
import { formatEng } from '@sensorkit/engine';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Pattern, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { SvgFonts, type Theme } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const Y_RAIL = 44;
const Y_SIG = 166;
const Y_GND = 292;
const H = 328;
const LEFT = 64; // room for the rail / GND tags
const RIGHT = 20;
const WIRE = 2;

const WIDTH: Record<ChainElement['kind'], number> = {
  rail: 0,
  sensor: 136,
  bypass: 148,
  'resistive-divider': 132,
  divider: 156,
  'series-r': 124,
  'shunt-c': 112,
  'onboard-filter': 132,
  'filter-block': 156,
  'mcu-pin': 148,
  'i2c-bus': 164,
  'onewire-bus': 132,
  'pulse-io': 168,
};

interface Props {
  chain: ChainElement[];
  parts: Part[];
  selected: string | null;
  onSelect: (id: string) => void;
  /** Label on the MCU chip. */
  mcuName: string;
}

export function WiringDiagram({ chain, parts, selected, onSelect, mcuName }: Props) {
  const theme = useTheme();
  const [viewW, setViewW] = useState(0);
  const [fades, setFades] = useState({ l: false, r: true });

  const byId = new Map(parts.map((p) => [p.id, p]));
  const valueOf = (id: string) => {
    const p = byId.get(id);
    return p?.value !== undefined ? formatEng(p.value, p.unit) : undefined;
  };

  const cols = chain.filter((c) => c.kind !== 'rail');
  const rail = chain.find((c): c is Extract<ChainElement, { kind: 'rail' }> => c.kind === 'rail');
  const xs: number[] = [];
  let acc = LEFT;
  for (const c of cols) {
    xs.push(acc);
    acc += WIDTH[c.kind];
  }
  const width = acc + RIGHT;
  const mcuIdx = cols.findIndex((c) => c.kind === 'mcu-pin');
  // The rail ends at its last connection (sensor, bypass, divider top, pull-ups).
  const railTaps = cols.flatMap((c, i) => {
    const xm = xs[i] + WIDTH[c.kind] / 2;
    if (c.kind === 'sensor' || c.kind === 'bypass' || (c.kind === 'resistive-divider')) return [xm];
    if (c.kind === 'i2c-bus') return [xs[i] + 112];
    if (c.kind === 'onewire-bus') return [xm];
    return [];
  });
  const railEnd = railTaps.length ? Math.max(...railTaps) : mcuIdx >= 0 ? xs[mcuIdx] + 8 : width - RIGHT;
  const gndEnd = mcuIdx >= 0 ? xs[mcuIdx] + WIDTH['mcu-pin'] / 2 : width - RIGHT;

  const k = new Kit(theme, selected, onSelect, valueOf);
  const els: ReactNode[] = [];

  cols.forEach((c, i) => {
    const x0 = xs[i];
    const w = WIDTH[c.kind];
    const xm = x0 + w / 2;
    const x1 = x0 + w;
    switch (c.kind) {
      case 'sensor': {
        const bus = cols.some((e) => e.kind === 'i2c-bus');
        const pulse = cols.some((e) => e.kind === 'pulse-io');
        const pins = bus
          ? [
              { side: 'right' as const, label: 'SDA', dy: -14 },
              { side: 'right' as const, label: 'SCL', dy: 14 },
            ]
          : pulse
            ? [
                { side: 'right' as const, label: 'TRIG', dy: -14 },
                { side: 'right' as const, label: 'ECHO', dy: 14 },
              ]
            : [{ side: 'right' as const, label: c.pin, dy: 0 }];
        els.push(
          k.wire(`s${i}r`, [[xm, Y_RAIL], [xm, Y_SIG - 44]], 'rail'),
          k.wire(`s${i}g`, [[xm, Y_SIG + 44], [xm, Y_GND]], 'gnd'),
          ...pins.map((p, j) => k.wire(`s${i}o${j}`, [[x1 - 14, Y_SIG + (p.dy ?? 0)], [x1, Y_SIG + (p.dy ?? 0)]])),
          k.dot(`s${i}a`, xm, Y_RAIL, 'rail'),
          k.dot(`s${i}b`, xm, Y_GND, 'gnd'),
          k.chip(`s${i}`, x0 + 14, Y_SIG - 44, w - 28, 88, c.label.split(' ')[0], 'SENSOR', pins),
        );
        break;
      }
      case 'bypass':
        // Supply decoupling: rail to GND, plates below the signal line (the crossing has no junction).
        els.push(
          k.wire(`b${i}s`, [[x0, Y_SIG], [x1, Y_SIG]]),
          k.capV(c.partId, xm, Y_RAIL, Y_GND, 'rail', (Y_SIG + Y_GND) / 2 + 6),
          k.dot(`b${i}a`, xm, Y_RAIL, 'rail'),
          k.dot(`b${i}b`, xm, Y_GND, 'gnd'),
        );
        break;
      case 'resistive-divider': {
        const top = c.sensorOnTop;
        els.push(
          top ? k.sensorR(`rs${i}`, c.sensorLabel, xm, Y_RAIL, Y_SIG, 'rail') : k.resV(c.fixedPartId, xm, Y_RAIL, Y_SIG, 'rail'),
          top ? k.resV(c.fixedPartId, xm, Y_SIG, Y_GND, 'gnd') : k.sensorR(`rs${i}`, c.sensorLabel, xm, Y_SIG, Y_GND, 'gnd'),
          k.wire(`l${i}`, [[i === 0 ? xm : x0, Y_SIG], [x1, Y_SIG]]),
          k.dot(`d${i}`, xm, Y_SIG),
          k.dot(`d${i}a`, xm, Y_RAIL, 'rail'),
          k.dot(`d${i}b`, xm, Y_GND, 'gnd'),
        );
        break;
      }
      case 'divider':
        els.push(
          k.resH(c.r1PartId, x0, xm, Y_SIG),
          k.wire(`l${i}`, [[xm, Y_SIG], [x1, Y_SIG]]),
          k.resV(c.r2PartId, xm, Y_SIG, Y_GND, 'gnd'),
          k.dot(`d${i}`, xm, Y_SIG),
          k.dot(`d${i}b`, xm, Y_GND, 'gnd'),
        );
        break;
      case 'series-r':
        els.push(k.resH(c.partId, x0, x1, Y_SIG));
        break;
      case 'shunt-c':
        els.push(k.wire(`l${i}`, [[x0, Y_SIG], [x1, Y_SIG]]), k.capV(c.partId, xm, Y_SIG, Y_GND, 'gnd'), k.dot(`d${i}`, xm, Y_SIG), k.dot(`d${i}b`, xm, Y_GND, 'gnd'));
        break;
      case 'onboard-filter':
        els.push(
          k.wire(`o${i}a`, [[x0, Y_SIG], [x0 + 12, Y_SIG]]),
          k.wire(`o${i}b`, [[x1 - 12, Y_SIG], [x1, Y_SIG]]),
          k.module(`o${i}`, x0 + 12, Y_SIG - 34, w - 24, 68, 'On board', c.label),
        );
        break;
      case 'filter-block':
        els.push(
          k.wire(`f${i}a`, [[x0, Y_SIG], [x0 + 8, Y_SIG]]),
          k.wire(`f${i}b`, [[x1 - 8, Y_SIG], [x1, Y_SIG]]),
          k.filterBlock(`f${i}`, x0 + 8, w - 16, c.label, c.partIds),
        );
        break;
      case 'i2c-bus': {
        const ySda = Y_SIG - 14;
        const yScl = Y_SIG + 14;
        const xa = x0 + 52;
        const xb = x0 + 112;
        els.push(
          k.wire(`i${i}a`, [[x0, ySda], [x1, ySda]]),
          k.wire(`i${i}b`, [[x0, yScl], [x1, yScl]]),
          k.netTag(`i${i}ta`, x0 + 6, ySda - 6, 'SDA'),
          k.netTag(`i${i}tb`, x0 + 6, yScl + 18, 'SCL'),
          k.resV(c.pullUpPartId, xa, Y_RAIL, ySda, 'rail', `${c.pullUpPartId}-sda`, true),
          k.resV(c.pullUpPartId, xb, Y_RAIL, yScl, 'rail', `${c.pullUpPartId}-scl`),
          k.dot(`i${i}da`, xa, ySda),
          k.dot(`i${i}db`, xb, yScl),
          k.dot(`i${i}ra`, xa, Y_RAIL, 'rail'),
          k.dot(`i${i}rb`, xb, Y_RAIL, 'rail'),
        );
        break;
      }
      case 'onewire-bus': {
        els.push(
          k.wire(`w${i}`, [[x0, Y_SIG], [x1, Y_SIG]]),
          k.netTag(`w${i}t`, x0 + 6, Y_SIG - 6, 'DQ'),
          k.resV(c.pullUpPartId, xm, Y_RAIL, Y_SIG, 'rail'),
          k.dot(`w${i}d`, xm, Y_SIG),
          k.dot(`w${i}r`, xm, Y_RAIL, 'rail'),
        );
        break;
      }
      case 'pulse-io': {
        const yT = Y_SIG - 14;
        const yE = Y_SIG + 14;
        els.push(k.wire(`p${i}t`, [[x0, yT], [x1, yT]]), k.netTag(`p${i}tt`, x0 + 6, yT - 6, 'TRIG'));
        if (c.echoR1PartId && c.echoR2PartId)
          els.push(
            k.resH(c.echoR1PartId, x0, xm + 24, yE),
            k.wire(`p${i}e`, [[xm + 24, yE], [x1, yE]]),
            k.resV(c.echoR2PartId, xm + 24, yE, Y_GND, 'gnd'),
            k.dot(`p${i}d`, xm + 24, yE),
            k.dot(`p${i}g`, xm + 24, Y_GND, 'gnd'),
          );
        else els.push(k.wire(`p${i}e`, [[x0, yE], [x1, yE]]), k.netTag(`p${i}te`, x0 + 6, yE + 18, 'ECHO'));
        break;
      }
      case 'mcu-pin': {
        const pins =
          c.fn === 'i2c'
            ? [
                { side: 'left' as const, label: 'SDA', dy: -14 },
                { side: 'left' as const, label: 'SCL', dy: 14 },
              ]
            : c.fn === 'gpio'
              ? [
                  { side: 'left' as const, label: 'TRIG', dy: -14 },
                  { side: 'left' as const, label: 'ECHO', dy: 14 },
                ]
              : c.fn === 'onewire'
                ? [{ side: 'left' as const, label: 'GPIO', dy: 0 }]
                : [{ side: 'left' as const, label: c.label.split(' (')[0].split(' ').slice(0, 2).join(' '), dy: 0 }];
        els.push(
          k.wire(`m${i}g`, [[xm, Y_SIG + 50], [xm, Y_GND]], 'gnd'),
          ...pins.map((p, j) => k.wire(`m${i}i${j}`, [[x0, Y_SIG + (p.dy ?? 0)], [x0 + 14, Y_SIG + (p.dy ?? 0)]])),
          k.chip(`m${i}`, x0 + 14, Y_SIG - 50, w - 28, 100, mcuName.replace(/^STM32/, 'STM32').split(' ')[0], 'MCU', pins),
        );
        break;
      }
    }
  });

  const railColor = theme.rail;
  const fadeL = fades.l;
  const fadeR = viewW > 0 && width > viewW + 4 && fades.r;

  return (
    <View
      style={[styles.canvas, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
      onLayout={(e) => setViewW(e.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        onScroll={(e) => {
          // Only re-render when a fade flips, not on every scroll frame.
          const x = e.nativeEvent.contentOffset.x;
          const l = x > 4;
          const r = x + viewW < width - 4;
          if (l !== fades.l || r !== fades.r) setFades({ l, r });
        }}
        scrollEventThrottle={32}>
        <Svg
          width={Math.max(width, viewW)}
          height={H}
          accessibilityLabel={`Schematic: ${cols.map((c) => c.kind.replace('-', ' ')).join(', then ')}. Use the parts list below to select parts.`}>
          <Defs>
            <Pattern id="dots" width={16} height={16} patternUnits="userSpaceOnUse">
              <Circle cx={1} cy={1} r={1} fill={theme.canvasDot} />
            </Pattern>
          </Defs>
          <Rect x={0} y={0} width={Math.max(width, viewW)} height={H} fill="url(#dots)" />

          {/* nets */}
          {rail && (
            <G>
              <Line x1={LEFT - 18} y1={Y_RAIL} x2={railEnd} y2={Y_RAIL} stroke={railColor} strokeWidth={WIRE} strokeLinecap="round" />
              <Rect x={8} y={Y_RAIL - 11} width={LEFT - 22} height={22} rx={11} fill={railColor} />
              <SvgText x={8 + (LEFT - 22) / 2} y={Y_RAIL + 4} fontSize={11} fontWeight="700" fill={theme.surface} textAnchor="middle" fontFamily={SvgFonts.sans}>
                {rail.label}
              </SvgText>
            </G>
          )}
          <G>
            <Line x1={LEFT - 18} y1={Y_GND} x2={gndEnd} y2={Y_GND} stroke={theme.ground} strokeWidth={WIRE} strokeLinecap="round" />
            <Rect x={8} y={Y_GND - 11} width={LEFT - 22} height={22} rx={11} fill="none" stroke={theme.ground} strokeWidth={1.5} />
            <SvgText x={8 + (LEFT - 22) / 2} y={Y_GND + 4} fontSize={11} fontWeight="700" fill={theme.textSecondary} textAnchor="middle" fontFamily={SvgFonts.sans}>
              GND
            </SvgText>
          </G>

          {els}
        </Svg>
      </ScrollView>
      {/* edge fades: say "there is more this way" */}
      {fadeL && <EdgeFade side="left" color={theme.surfaceMuted} />}
      {fadeR && <EdgeFade side="right" color={theme.surfaceMuted} />}
    </View>
  );
}

function EdgeFade({ side, color }: { side: 'left' | 'right'; color: string }) {
  return (
    <View pointerEvents="none" style={[styles.fade, side === 'left' ? { left: 0 } : { right: 0 }]}>
      <Svg width={28} height={H}>
        <Defs>
          <LinearGradient id={`fade-${side}`} x1={side === 'left' ? '0' : '1'} y1="0" x2={side === 'left' ? '1' : '0'} y2="0">
            <Stop offset="0" stopColor={color} stopOpacity={1} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={28} height={H} fill={`url(#fade-${side})`} />
      </Svg>
    </View>
  );
}

type Net = 'sig' | 'rail' | 'gnd';

/**
 * react-native-svg on web turns onPress into responder props that React DOM rejects.
 * There, pass a plain click handler (onPress must be null to skip that path).
 */
const tap = (fn: () => void) =>
  (process.env.EXPO_OS === 'web' ? { onPress: null, onClick: fn, style: { cursor: 'pointer' } } : { onPress: fn }) as object;
type Pt = [number, number];

/** Drawing kit bound to the theme and the selection. */
class Kit {
  constructor(
    private t: Theme,
    private selected: string | null,
    private onSelect: (id: string) => void,
    private valueOf: (id: string) => string | undefined,
  ) {}

  private net(n: Net = 'sig') {
    return n === 'rail' ? this.t.rail : n === 'gnd' ? this.t.ground : this.t.wire;
  }

  wire(key: string, pts: Pt[], n: Net = 'sig') {
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
    return <Path key={key} d={d} stroke={this.net(n)} strokeWidth={WIRE} strokeLinecap="round" strokeLinejoin="round" fill="none" />;
  }

  dot(key: string, x: number, y: number, n: Net = 'sig') {
    return <Circle key={key} cx={x} cy={y} r={4} fill={this.net(n)} stroke={this.t.surfaceMuted} strokeWidth={2} />;
  }

  /** Two-line label: reference on top, value below. */
  tag(x: number, y: number, id: string, value: string | undefined, on: boolean, anchor: 'start' | 'middle' = 'start') {
    const w = Math.max(id.length, value?.length ?? 0) * 6.6 + 14;
    const h = value ? 34 : 20;
    const rx = anchor === 'middle' ? x - w / 2 : x;
    return (
      <G>
        <Rect x={rx} y={y - h / 2} width={w} height={h} rx={8} fill={on ? this.t.accentMuted : this.t.surface} stroke={on ? this.t.accent : this.t.border} strokeWidth={1} />
        <SvgText x={rx + w / 2} y={value ? y - 3 : y + 4} fontSize={10} fontWeight="700" fill={on ? this.t.accent : this.t.textSecondary} textAnchor="middle" fontFamily={SvgFonts.sans}>
          {id}
        </SvgText>
        {value && (
          <SvgText x={rx + w / 2} y={y + 11} fontSize={11} fontWeight="600" fill={on ? this.t.accent : this.t.text} textAnchor="middle" fontFamily={SvgFonts.mono}>
            {value}
          </SvgText>
        )}
      </G>
    );
  }

  netTag(key: string, x: number, y: number, label: string) {
    return (
      <SvgText key={key} x={x} y={y} fontSize={10} fontWeight="700" fill={this.t.textSecondary} fontFamily={SvgFonts.sans}>
        {label}
      </SvgText>
    );
  }

  private halo(on: boolean, x: number, y: number, w: number, h: number) {
    return on ? <Rect x={x} y={y} width={w} height={h} rx={10} fill={this.t.accent} fillOpacity={0.14} /> : null;
  }

  resV(id: string, x: number, y0: number, y1: number, n: Net, key = id, tagLeft = false) {
    const on = this.selected === id;
    const mid = (y0 + y1) / 2;
    const bodyH = Math.min(40, (y1 - y0) * 0.5);
    return (
      <G key={key} {...tap(() => this.onSelect(id))}>
        <Rect x={x - 24} y={y0} width={48} height={y1 - y0} fill="transparent" />
        {this.wire(`${key}a`, [[x, y0], [x, mid - bodyH / 2]], n === 'rail' ? 'rail' : 'sig')}
        {this.wire(`${key}b`, [[x, mid + bodyH / 2], [x, y1]], n === 'gnd' ? 'gnd' : 'sig')}
        {this.halo(on, x - 14, mid - bodyH / 2 - 6, 28, bodyH + 12)}
        <Rect x={x - 8} y={mid - bodyH / 2} width={16} height={bodyH} rx={4} fill={on ? this.t.accentMuted : this.t.surface} stroke={on ? this.t.accent : this.t.wire} strokeWidth={WIRE} />
        {tagLeft ? this.tagLeftOf(x - 16, mid, id, on) : this.tag(x + 16, mid, id, this.valueOf(id), on)}
      </G>
    );
  }

  private tagLeftOf(xr: number, y: number, id: string, on: boolean) {
    const v = this.valueOf(id);
    const w = Math.max(id.length, v?.length ?? 0) * 6.6 + 14;
    return this.tag(xr - w, y, id, v, on);
  }

  resH(id: string, x0: number, x1: number, y: number) {
    const on = this.selected === id;
    const mid = (x0 + x1) / 2;
    return (
      <G key={id} {...tap(() => this.onSelect(id))}>
        <Rect x={x0} y={y - 52} width={x1 - x0} height={72} fill="transparent" />
        {this.wire(`${id}a`, [[x0, y], [mid - 20, y]])}
        {this.wire(`${id}b`, [[mid + 20, y], [x1, y]])}
        {this.halo(on, mid - 26, y - 14, 52, 28)}
        <Rect x={mid - 20} y={y - 8} width={40} height={16} rx={4} fill={on ? this.t.accentMuted : this.t.surface} stroke={on ? this.t.accent : this.t.wire} strokeWidth={WIRE} />
        {this.tag(mid, y - 36, id, this.valueOf(id), on, 'middle')}
      </G>
    );
  }

  capV(id: string, x: number, y0: number, y1: number, n: Net, plateY?: number) {
    const on = this.selected === id;
    const mid = plateY ?? (y0 + y1) / 2;
    const c = on ? this.t.accent : this.t.wire;
    return (
      <G key={id} {...tap(() => this.onSelect(id))}>
        <Rect x={x - 24} y={y0} width={48} height={y1 - y0} fill="transparent" />
        {this.wire(`${id}a`, [[x, y0], [x, mid - 5]], n === 'rail' ? 'rail' : 'sig')}
        {this.wire(`${id}b`, [[x, mid + 5], [x, y1]], 'gnd')}
        {this.halo(on, x - 20, mid - 14, 40, 28)}
        <Line x1={x - 14} y1={mid - 5} x2={x + 14} y2={mid - 5} stroke={c} strokeWidth={3} strokeLinecap="round" />
        <Line x1={x - 14} y1={mid + 5} x2={x + 14} y2={mid + 5} stroke={c} strokeWidth={3} strokeLinecap="round" />
        {this.tag(x + 22, mid, id, this.valueOf(id), on)}
      </G>
    );
  }

  /** The sensing resistor (NTC, FSR): box with the variable-arrow. */
  sensorR(key: string, label: string, x: number, y0: number, y1: number, n: Net) {
    const mid = (y0 + y1) / 2;
    return (
      <G key={key}>
        {this.wire(`${key}a`, [[x, y0], [x, mid - 20]], n === 'rail' ? 'rail' : 'sig')}
        {this.wire(`${key}b`, [[x, mid + 20], [x, y1]], n === 'gnd' ? 'gnd' : 'sig')}
        <Rect x={x - 8} y={mid - 20} width={16} height={40} rx={4} fill={this.t.surface} stroke={this.t.wire} strokeWidth={WIRE} />
        <Path d={`M${x - 15} ${mid + 15}L${x + 13} ${mid - 13}M${x + 13} ${mid - 13}l-7 1M${x + 13} ${mid - 13}l-1 7`} stroke={this.t.wire} strokeWidth={1.5} strokeLinecap="round" fill="none" />
        <SvgText x={x - 18} y={mid + 4} fontSize={11} fontWeight="700" fill={this.t.text} textAnchor="end" fontFamily={SvgFonts.sans}>
          {label}
        </SvgText>
      </G>
    );
  }

  /** IC as a rounded card with an overline, a name and labelled pin stubs. */
  chip(key: string, x: number, y: number, w: number, h: number, name: string, overline: string, pins: { side: 'left' | 'right'; label: string; dy?: number }[]) {
    return (
      <G key={key}>
        <Rect x={x} y={y + 2} width={w} height={h} rx={12} fill={this.t.wire} fillOpacity={0.06} />
        <Rect x={x} y={y} width={w} height={h} rx={12} fill={this.t.surface} stroke={this.t.border} strokeWidth={1.5} />
        <Rect x={x + 10} y={y + 10} width={6} height={6} rx={3} fill={this.t.textTertiary} />
        <SvgText x={x + 22} y={y + 16} fontSize={9} fontWeight="700" fill={this.t.textTertiary} letterSpacing={0.8} fontFamily={SvgFonts.sans}>
          {overline}
        </SvgText>
        <SvgText x={pins.length > 1 ? (pins[0].side === 'left' ? x + w - 12 : x + 12) : x + w / 2} y={pins.length > 1 ? y + h - 12 : y + h / 2 + 2} fontSize={13} fontWeight="700" fill={this.t.text} textAnchor={pins.length > 1 ? (pins[0].side === 'left' ? 'end' : 'start') : 'middle'} fontFamily={SvgFonts.sans}>
          {name}
        </SvgText>
        {pins.map((p, i) => {
          const py = Y_SIG + (p.dy ?? 0);
          const px = p.side === 'left' ? x : x + w;
          return (
            <G key={i}>
              <Rect x={px - 3} y={py - 3} width={6} height={6} rx={1.5} fill={this.t.wire} />
              <SvgText
                x={pins.length > 1 ? (p.side === 'left' ? px + 8 : px - 8) : x + w / 2}
                y={pins.length > 1 ? py + 4 : y + h - 14}
                fontSize={10}
                fontWeight="600"
                fill={this.t.textSecondary}
                textAnchor={pins.length > 1 ? (p.side === 'left' ? 'start' : 'end') : 'middle'}
                fontFamily={SvgFonts.mono}>
                {p.label}
              </SvgText>
            </G>
          );
        })}
      </G>
    );
  }

  /** Filtering that lives inside the module (not user hardware): dashed. */
  module(key: string, x: number, y: number, w: number, h: number, overline: string, label: string) {
    const words = label.split(' ');
    const half = Math.ceil(words.length / 2);
    const lines = words.length > 3 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [label];
    return (
      <G key={key}>
        <Rect x={x} y={y} width={w} height={h} rx={12} fill={this.t.surface} fillOpacity={0.6} stroke={this.t.textTertiary} strokeWidth={1.25} strokeDasharray="4 4" />
        <SvgText x={x + w / 2} y={y + 20} fontSize={9} fontWeight="700" fill={this.t.textTertiary} letterSpacing={0.8} textAnchor="middle" fontFamily={SvgFonts.sans}>
          {overline.toUpperCase()}
        </SvgText>
        {lines.map((l, i) => (
          <SvgText key={i} x={x + w / 2} y={y + 38 + i * 14} fontSize={10.5} fontWeight="600" fill={this.t.textSecondary} textAnchor="middle" fontFamily={SvgFonts.sans}>
            {l.length > 20 ? l.slice(0, 19) + '…' : l}
          </SvgText>
        ))}
      </G>
    );
  }

  /** A filter built from listed parts: a card of tappable part rows. */
  filterBlock(key: string, x: number, w: number, label: string, ids: string[]) {
    const ROW = 24;
    const h = 36 + ids.length * ROW + 6;
    const y = Y_SIG - h / 2;
    return (
      <G key={key}>
        <Rect x={x} y={y + 2} width={w} height={h} rx={14} fill={this.t.wire} fillOpacity={0.06} />
        <Rect x={x} y={y} width={w} height={h} rx={14} fill={this.t.surface} stroke={this.t.border} strokeWidth={1.5} />
        <SvgText x={x + 12} y={y + 22} fontSize={10} fontWeight="700" fill={this.t.textSecondary} letterSpacing={0.4} fontFamily={SvgFonts.sans}>
          {label.split(' ').filter((w) => !/^[\d.]+$/.test(w)).slice(0, 2).join(' ').toUpperCase()}
        </SvgText>
        {ids.map((id, i) => {
          const on = this.selected === id;
          const ry = y + 32 + i * ROW;
          const v = this.valueOf(id);
          return (
            <G key={id} {...tap(() => this.onSelect(id))}>
              <Rect x={x + 6} y={ry} width={w - 12} height={ROW - 3} rx={7} fill={on ? this.t.accentSolid : i % 2 ? 'transparent' : this.t.surfaceMuted} />
              <SvgText x={x + 14} y={ry + 15} fontSize={10.5} fontWeight="700" fill={on ? this.t.onAccent : this.t.textSecondary} fontFamily={SvgFonts.sans}>
                {id}
              </SvgText>
              {v && (
                <SvgText x={x + w - 14} y={ry + 15} fontSize={10.5} fontWeight="600" fill={on ? this.t.onAccent : this.t.text} textAnchor="end" fontFamily={SvgFonts.mono}>
                  {v}
                </SvgText>
              )}
            </G>
          );
        })}
      </G>
    );
  }
}

const styles = StyleSheet.create({
  canvas: { borderRadius: 12, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  fade: { position: 'absolute', top: 0, bottom: 0, width: 28 },
});
