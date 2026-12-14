/**
 * 16:9 sensor thumbnail, like a video thumbnail: the sensor's picture, or,
 * when there is none yet, a drawn scope screen with the kind of signal the
 * sensor makes. A corner tag carries the supply range, like a video's length.
 */
import type { Sensor } from '@sensorkit/sensor-db';
import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import { SCOPE } from '@/components/scope-plot';
import { categoryOf, Icon } from '@/components/ui';
import { SvgFonts } from '@/constants/theme';
import { SENSOR_IMAGES } from '@/constants/sensor-images';

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h >>> 0) % 10000) / 10000;
  };
}

/** A typical waveform for the sensor's category, on 0..1 × 0..1. */
function wave(category: string, u: number, rnd: () => number) {
  const n = (rnd() - 0.5) * 0.06;
  switch (category) {
    case 'temperature':
      return 0.25 + 0.5 / (1 + Math.exp(-(u - 0.45) * 12)) + n;
    case 'biopotential': {
      const ph = (u * 3.2) % 1;
      const qrs = Math.exp(-(((ph - 0.4) / 0.018) ** 2)) * 0.55 - Math.exp(-(((ph - 0.43) / 0.02) ** 2)) * 0.12;
      const t = Math.exp(-(((ph - 0.68) / 0.06) ** 2)) * 0.12;
      return 0.4 + qrs + t + n * 0.6;
    }
    case 'optical-bio': {
      const ph = (u * 3) % 1;
      return 0.35 + 0.35 * Math.exp(-ph * 5) * (ph > 0.05 ? 1 : ph / 0.05) + 0.06 * Math.sin(ph * 12) + n * 0.4;
    }
    case 'motion':
      return 0.5 + 0.25 * Math.sin(u * 14) + 0.08 * Math.sin(u * 61) + n;
    case 'force':
      return 0.25 + 0.5 * (u > 0.3 && u < 0.72 ? 1 - Math.exp(-(u - 0.3) * 25) : u >= 0.72 ? Math.exp(-(u - 0.72) * 25) : 0) + n;
    case 'distance':
      return 0.3 + 0.12 * Math.round(3 + 2 * Math.sin(u * 7)) + n * 0.5;
    default:
      return 0.5 + 0.28 * Math.sin(u * 9) + n;
  }
}

const VW = 320;
const VH = 180;

/** Drawn in a fixed 16:9 viewBox that scales to the frame, so it needs no measuring. */
const Drawn = memo(function Drawn({ s }: { s: Sensor }) {
  const cat = categoryOf(s.category);
  const rnd = hash(s.id);
  const N = 90;
  let d = '';
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    d += `${i ? 'L' : 'M'}${(u * VW).toFixed(1)} ${((1 - wave(s.category, u, rnd)) * VH).toFixed(1)}`;
  }
  return (
    <View style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${VW} ${VH}`} style={StyleSheet.absoluteFill}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
          <Line key={`x${i}`} x1={(i * VW) / 10} x2={(i * VW) / 10} y1={0} y2={VH} stroke={i === 5 ? SCOPE.axis : SCOPE.grid} strokeWidth={1} />
        ))}
        {[1, 2, 3, 4, 5].map((i) => (
          <Line key={`y${i}`} x1={0} x2={VW} y1={(i * VH) / 6} y2={(i * VH) / 6} stroke={i === 3 ? SCOPE.axis : SCOPE.grid} strokeWidth={1} />
        ))}
        <Path d={d} stroke={SCOPE.ch3} strokeOpacity={0.25} strokeWidth={8} fill="none" strokeLinejoin="round" />
        <Path d={d} stroke={SCOPE.ch3} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
      </Svg>
      <View style={styles.drawnLabel}>
        <Icon name={cat.icon} size={14} color={SCOPE.label} />
        <Text style={styles.drawnName} numberOfLines={1}>
          {s.name.split(' ')[0]}
        </Text>
      </View>
    </View>
  );
});

export function SensorThumb({ sensor, tag, style, rounded = 14 }: { sensor: Sensor; tag?: string; style?: StyleProp<ViewStyle>; rounded?: number }) {
  const src = SENSOR_IMAGES[sensor.id];
  return (
    <View style={[styles.frame, { borderRadius: rounded }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {src ? <Image source={src} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} cachePolicy="memory-disk" recyclingKey={sensor.id} /> : <Drawn s={sensor} />}
      {tag ? (
        <View style={styles.tag}>
          <Text style={styles.tagText}>{tag}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { aspectRatio: 16 / 9, overflow: 'hidden', backgroundColor: SCOPE.screen, borderCurve: 'continuous' },
  drawnLabel: { position: 'absolute', left: 10, top: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  drawnName: { fontFamily: SvgFonts.mono, fontSize: 12, fontWeight: '700', color: SCOPE.label, letterSpacing: 0.4 },
  tag: { position: 'absolute', right: 8, bottom: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, backgroundColor: 'rgba(0,0,0,0.72)' },
  tagText: { fontFamily: SvgFonts.mono, fontSize: 11, fontWeight: '700', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
});
