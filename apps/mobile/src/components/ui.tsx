/**
 * Shared UI primitives. Every screen is built from these so the shape, colour and
 * motion rules in constants/theme.ts hold everywhere.
 */
import type { Sensor } from '@sensorkit/sensor-db';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadow, Spacing, type Theme } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/* ------------------------------------------------------------------ icons */

type SymbolName = ComponentProps<typeof SymbolView>['name'];
type SfName = Extract<SymbolName, string>;
type MdName = NonNullable<Exclude<SymbolName, string>['android']>;

export interface IconName {
  ios: SfName;
  md: MdName;
}

export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color?: string }) {
  const theme = useTheme();
  return (
    <SymbolView
      name={{ ios: name.ios, android: name.md, web: name.md }}
      size={size}
      tintColor={color ?? theme.text}
      weight="medium"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

export const Icons = {
  search: { ios: 'magnifyingglass', md: 'search' },
  clear: { ios: 'xmark.circle.fill', md: 'cancel' },
  chevron: { ios: 'chevron.right', md: 'chevron_right' },
  back: { ios: 'chevron.left', md: 'arrow_back' },
  external: { ios: 'arrow.up.right', md: 'open_in_new' },
  doc: { ios: 'doc.text', md: 'description' },
  chip: { ios: 'cpu', md: 'memory' },
  bolt: { ios: 'bolt.fill', md: 'bolt' },
  ok: { ios: 'checkmark.circle.fill', md: 'check_circle' },
  info: { ios: 'info.circle.fill', md: 'info' },
  warn: { ios: 'exclamationmark.triangle.fill', md: 'warning' },
  error: { ios: 'xmark.octagon.fill', md: 'error' },
  verified: { ios: 'checkmark.seal.fill', md: 'verified' },
  partial: { ios: 'circle.lefthalf.filled', md: 'contrast' },
  pending: { ios: 'clock', md: 'schedule' },
  flask: { ios: 'flask', md: 'science' },
  tune: { ios: 'slider.horizontal.3', md: 'tune' },
  wave: { ios: 'waveform', md: 'vital_signs' },
  cable: { ios: 'cable.connector', md: 'cable' },
  settings: { ios: 'gearshape', md: 'settings' },
  sun: { ios: 'sun.max', md: 'light_mode' },
  moon: { ios: 'moon', md: 'dark_mode' },
  auto: { ios: 'circle.lefthalf.filled', md: 'contrast' },
  school: { ios: 'graduationcap', md: 'school' },
  next: { ios: 'arrow.right', md: 'arrow_forward' },
  prev: { ios: 'arrow.left', md: 'arrow_back' },
  play: { ios: 'play.fill', md: 'play_arrow' },
  pause: { ios: 'pause.fill', md: 'pause' },
  reset: { ios: 'arrow.counterclockwise', md: 'restart_alt' },
} as const satisfies Record<string, IconName>;

export const CATEGORY: Record<string, { label: string; icon: IconName }> = {
  temperature: { label: 'Temperature', icon: { ios: 'thermometer.medium', md: 'thermostat' } },
  biopotential: { label: 'Biopotential', icon: { ios: 'waveform.path.ecg', md: 'ecg_heart' } },
  motion: { label: 'Motion', icon: { ios: 'gyroscope', md: 'motion_sensor_active' } },
  force: { label: 'Force', icon: { ios: 'hand.tap', md: 'touch_app' } },
  distance: { label: 'Distance', icon: { ios: 'ruler', md: 'straighten' } },
  'optical-bio': { label: 'Optical', icon: { ios: 'heart', md: 'favorite' } },
  environment: { label: 'Environment', icon: { ios: 'cloud.sun', md: 'partly_cloudy_day' } },
  gas: { label: 'Air quality', icon: { ios: 'aqi.medium', md: 'air' } },
  water: { label: 'Water', icon: { ios: 'drop', md: 'water_drop' } },
  light: { label: 'Light', icon: { ios: 'sun.max', md: 'light_mode' } },
};
export const categoryOf = (c: string) => CATEGORY[c] ?? { label: c, icon: Icons.chip };

/* ------------------------------------------------------------------ press */

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** Pressable that scales to 0.97 on press-in (feedback, 120 ms). Rows use `highlight` instead. */
export function PressableScale({
  children,
  style,
  scaleTo = 0.97,
  ...rest
}: PressableProps & { style?: StyleProp<ViewStyle>; scaleTo?: number; children: ReactNode }) {
  const s = useSharedValue(1);
  const reduce = useReducedMotion();
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <Pressable
      {...rest}
      // the focus ring is drawn on this element: give it the child's corner radius
      style={{ borderRadius: StyleSheet.flatten(style)?.borderRadius }}
      onPressIn={(e) => {
        if (!reduce && !rest.disabled) s.set(withTiming(scaleTo, { duration: 120, easing: EASE_OUT }));
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.set(withTiming(1, { duration: 160, easing: EASE_OUT }));
        rest.onPressOut?.(e);
      }}>
      <Animated.View style={[style, anim]}>{children}</Animated.View>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ layout */

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.border, boxShadow: Shadow.card },
        padded && { padding: Spacing.three },
        style,
      ]}>
      {children}
    </View>
  );
}

/** Title row for a card: icon tile, title, optional trailing slot and subtitle. */
export function CardHeader({ title, subtitle, icon, trailing }: { title: string; subtitle?: string; icon?: IconName; trailing?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.cardHeader}>
      {icon && (
        <View style={[styles.headerIcon, { backgroundColor: theme.surfaceMuted }]}>
          <Icon name={icon} size={16} color={theme.textSecondary} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <ThemedText type="headline" accessibilityRole="header">
          {title}
        </ThemedText>
        {subtitle && (
          <ThemedText type="footnote" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        )}
      </View>
      {trailing}
    </View>
  );
}

export function SectionLabel({ children }: { children: string }) {
  return (
    <ThemedText type="overline" themeColor="textSecondary" style={styles.sectionLabel} accessibilityRole="header">
      {children}
    </ThemedText>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const theme = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginLeft: inset }} />;
}

/* ------------------------------------------------------------------ controls */

export function Chip({
  label,
  selected,
  onPress,
  trailing,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  trailing?: string;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={4}
      style={[
        styles.chip,
        selected
          ? { backgroundColor: theme.accentMuted, borderColor: theme.accent }
          : { backgroundColor: theme.surface, borderColor: theme.border },
      ]}>
      <ThemedText type="subhead" style={{ color: selected ? theme.accent : theme.text, fontWeight: selected ? '600' : '500' }} numberOfLines={1}>
        {label}
      </ThemedText>
      {trailing !== undefined && (
        <ThemedText type="monoSmall" style={{ color: selected ? theme.accent : theme.textSecondary }}>
          {trailing}
        </ThemedText>
      )}
    </PressableScale>
  );
}

/** Horizontally scrolling chip row that bleeds to the card edge so the overflow is visible. */
export function ChipRow({ children, bleed = Spacing.three }: { children: ReactNode; bleed?: number }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // vertical padding leaves room for focus rings, which overflow would clip
      style={{ marginHorizontal: -bleed, marginVertical: -6, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: bleed, paddingVertical: 6, gap: Spacing.two }}>
      {children}
    </ScrollView>
  );
}

/** Segmented control (single choice). Native-like: sliding-free, instant, one thumb. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const theme = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segmented, { backgroundColor: theme.surfaceMuted }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={({ pressed }) => [
              styles.segment,
              on && { backgroundColor: theme.surface, boxShadow: Shadow.card, borderColor: theme.border },
              !on && pressed && { opacity: 0.6 },
            ]}>
            <ThemedText type="subhead" style={{ color: on ? theme.text : theme.textSecondary, fontWeight: on ? '600' : '500' }} numberOfLines={1}>
              {o.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ToggleRow({ label, detail, value, onChange }: { label: string; detail?: string; value: boolean; onChange: (v: boolean) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.settingRow}>
      <View style={{ flex: 1 }}>
        <ThemedText type="callout">{label}</ThemedText>
        {detail && (
          <ThemedText type="footnote" themeColor="textSecondary">
            {detail}
          </ThemedText>
        )}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        accessibilityLabel={label}
        trackColor={{ true: theme.accentSolid, false: theme.surfacePressed }}
        thumbColor="#FFFFFF"
        {...({ activeThumbColor: '#FFFFFF' } as object)}
      />
    </View>
  );
}

export function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.settingRowStack}>
      <ThemedText type="subhead" themeColor="textSecondary">
        {label}
      </ThemedText>
      {children}
    </View>
  );
}

/* ------------------------------------------------------------------ status */

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export function toneColors(theme: Theme, tone: Tone) {
  switch (tone) {
    case 'success':
      return { fg: theme.success, bg: theme.successMuted };
    case 'warning':
      return { fg: theme.warning, bg: theme.warningMuted };
    case 'danger':
      return { fg: theme.danger, bg: theme.dangerMuted };
    case 'accent':
      return { fg: theme.accent, bg: theme.accentMuted };
    default:
      return { fg: theme.textSecondary, bg: theme.surfaceMuted };
  }
}

/** Small label with icon. Colour is never the only cue: the icon and the words carry it too. */
export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const theme = useTheme();
  const c = toneColors(theme, tone);
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]}>
      {icon && <Icon name={icon} size={12} color={c.fg} />}
      <ThemedText type="caption" style={{ color: c.fg }} numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

export const VERIFICATION: Record<Sensor['verification']['status'], { label: string; long: string; tone: Tone; icon: IconName }> = {
  verified: { label: 'Verified', long: 'Verified against datasheet', tone: 'success', icon: Icons.verified },
  partial: { label: 'Partially verified', long: 'Partially verified (see notes)', tone: 'warning', icon: Icons.partial },
  pending: { label: 'Datasheet pending', long: 'Datasheet not read yet', tone: 'neutral', icon: Icons.pending },
};

export function IconTile({ icon, size = 44, tone = 'neutral' }: { icon: IconName; size?: number; tone?: Tone }) {
  const theme = useTheme();
  const c = toneColors(theme, tone);
  return (
    <View style={[styles.iconTile, { width: size, height: size, backgroundColor: c.bg }, tone === 'neutral' && { borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
      <Icon name={icon} size={Math.round(size * 0.48)} color={tone === 'neutral' ? theme.text : c.fg} />
    </View>
  );
}

/** A measured value: small label over a mono number. */
export function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.surfaceMuted }]}>
      <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
      <ThemedText type="headline" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit selectable>
        {value}
      </ThemedText>
      {detail && (
        <ThemedText type="caption" themeColor="textTertiary" numberOfLines={2}>
          {detail}
        </ThemedText>
      )}
    </View>
  );
}

/** "Synthetic signal" disclosure. Always shown above simulated curves. */
export function SyntheticNotice({ text }: { text: string }) {
  const theme = useTheme();
  const c = toneColors(theme, 'warning');
  return (
    <View style={[styles.notice, { backgroundColor: c.bg }]} accessibilityRole="text">
      <Icon name={Icons.flask} size={16} color={c.fg} />
      <View style={{ flex: 1 }}>
        <ThemedText type="caption" style={{ color: c.fg, fontWeight: '700', letterSpacing: 0.4 }}>
          SYNTHETIC SIGNAL
        </ThemedText>
        <ThemedText type="footnote" themeColor="text">
          {text}
        </ThemedText>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ styles */

const styles = StyleSheet.create({
  card: { borderRadius: Radius.card, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, gap: Spacing.three },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two + 4 },
  headerIcon: { width: 32, height: 32, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  sectionLabel: { marginTop: Spacing.three, marginBottom: -Spacing.one, paddingHorizontal: Spacing.one },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  segmented: { flexDirection: 'row', borderRadius: Radius.pill, padding: 3, gap: 2 },
  segment: {
    flex: 1,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 44 },
  settingRowStack: { gap: Spacing.two },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.tag,
    borderCurve: 'continuous',
  },
  iconTile: { borderRadius: Radius.tile, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  stat: { flex: 1, minWidth: 120, padding: 12, borderRadius: Radius.tile, borderCurve: 'continuous', gap: 2 },
  notice: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: Radius.tile, borderCurve: 'continuous', alignItems: 'flex-start' },
});
