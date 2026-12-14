/**
 * Web shell: a floating top bar with the product mark and a segmented tab switcher.
 * Tabs switch instantly (they are peers; no transition).
 */
import { Tabs, TabList, TabTrigger, TabSlot, type TabTriggerSlotProps, type TabListProps } from 'expo-router/ui';
import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { Icon, Icons, type IconName } from '@/components/ui';
import { MaxContentWidth, Radius, Shadow, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const noop = () => () => {};

export default function AppTabs() {
  return (
    <Tabs>
      <TabSlot style={{ height: '100%' }} />
      <TabList asChild>
        <TopBar>
          <TabTrigger name="home" href="/" asChild>
            <TabButton icon={Icons.cable}>Sensors</TabButton>
          </TabTrigger>
          <TabTrigger name="settings" href="/settings" asChild>
            <TabButton icon={Icons.settings}>Settings</TabButton>
          </TabTrigger>
        </TopBar>
      </TabList>
    </Tabs>
  );
}

export function TabButton({ children, isFocused, icon, ...props }: TabTriggerSlotProps & { icon: IconName }) {
  const theme = useTheme();
  return (
    <Pressable
      {...(props as object)}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      style={({ pressed, hovered }) => [
        styles.tab,
        isFocused && { backgroundColor: theme.surface, boxShadow: Shadow.card, borderColor: theme.border },
        !isFocused && hovered && { backgroundColor: theme.surfacePressed },
        pressed && { opacity: 0.8 },
      ]}>
      <Icon name={icon} size={16} color={isFocused ? theme.accent : theme.textSecondary} />
      <ThemedText type="subhead" style={{ color: isFocused ? theme.text : theme.textSecondary, fontWeight: isFocused ? '600' : '500' }}>
        {children}
      </ThemedText>
    </Pressable>
  );
}

export function BrandMark({ size = 28 }: { size?: number }) {
  const theme = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <Rect width={28} height={28} rx={8} fill={theme.accentSolid} />
      <Path d="M5 15h4l2.5-6 4 11 2.5-6.5 1.5 1.5H23" stroke={theme.onAccent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function TopBar(props: TabListProps) {
  const theme = useTheme();
  // On phone widths the mark alone carries the brand so both tabs fit.
  // Server HTML has no window width: render the full bar for hydration, then compact on the client.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const { width } = useWindowDimensions();
  const compact = hydrated && width < 440;
  return (
    <View {...props} style={styles.wrap}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.surface + 'D9',
            borderColor: theme.border,
            boxShadow: Shadow.float,
            backdropFilter: 'saturate(180%) blur(16px)',
          } as object,
        ]}>
        <View style={styles.brand} accessibilityLabel="SensorKit" accessible={compact}>
          <BrandMark />
          {compact ? null : <ThemedText type="headline">SensorKit</ThemedText>}
        </View>
        <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: theme.surfaceMuted }]}>
          {props.children}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    alignItems: 'center',
    zIndex: 10,
  },
  bar: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingVertical: 6,
    paddingLeft: 10,
    paddingRight: 6,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tabs: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: Radius.pill },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
});
