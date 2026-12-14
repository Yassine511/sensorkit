/**
 * Settings: appearance, the default microcontroller, board defaults and plot
 * animation. Saved on the device. Each sensor page starts from these; the MCU
 * can also be changed per sensor from its board setup.
 */
import { mcuById, mcus, sensorById } from '@sensorkit/sensor-db';
import Constants from 'expo-constants';
import Head from 'expo-router/head';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Card, CardHeader, Chip, Divider, Icons, PressableScale, Segmented, SettingRow, Stat, ToggleRow } from '@/components/ui';
import { BottomTabInset, MaxWideWidth, Radius, Spacing, WebTopInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useSettings, type ThemeMode } from '@/state/settings';

function McuFacts({ id }: { id: string }) {
  const m = mcuById(id)!;
  const r = m.adcRanges;
  const bits = m.specs.adcBits?.typ ?? m.specs.adcBits?.max;
  const ft = m.specs.ftPinVoltageMax?.max;
  return (
    <View style={styles.stats}>
      <Stat label="ADC" value={`${bits ?? '?'}-bit`} detail={`${m.adcPins.length} analog pins`} />
      <Stat label="ADC range" value={r.length > 1 ? `${r.length} ranges` : `0–${r[0].vMax} V`} detail={r.length > 1 ? `set by ${m.family.adcSettingName}` : r[0].ratiometric ? 'ratiometric to VDDA' : undefined} />
      <Stat label="5 V tolerant pins" value={ft ? `Yes, ${ft} V` : 'No'} detail={ft ? 'FT digital pins' : 'divide 5 V signals'} />
    </View>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { settings, update, setSensorMcu, reset } = useSettings();
  const top = process.env.EXPO_OS === 'web' ? WebTopInset : process.env.EXPO_OS === 'ios' ? Spacing.two : insets.top + Spacing.three;
  const overrides = Object.entries(settings.mcuBySensor);
  const wide = Math.min(width, MaxWideWidth) >= 900;

  const appearance = (
    <Card>
      <CardHeader title="Appearance" subtitle="Light, dark, or follow the system." icon={settings.theme === 'dark' ? Icons.moon : settings.theme === 'light' ? Icons.sun : Icons.auto} />
      <Segmented<ThemeMode>
        label="Theme"
        value={settings.theme}
        onChange={(v) => update({ theme: v })}
        options={[
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
      />
      <Divider />
      <ToggleRow
        label="Oscilloscope sweep"
        detail="Animate plots like a scope beam. Turn off for static traces; the system's reduced-motion setting also stops it."
        value={settings.animate}
        onChange={(v) => update({ animate: v })}
      />
    </Card>
  );

  const board = (
    <Card>
      <CardHeader title="Microcontroller" subtitle="The default for every sensor. Change it for one sensor from its board setup." icon={Icons.chip} />
      <Segmented label="Default microcontroller" value={settings.mcuId} onChange={(v) => update({ mcuId: v })} options={mcus.map((m) => ({ value: m.id, label: m.name }))} />
      <McuFacts id={settings.mcuId} />
      {overrides.length > 0 && (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="subhead" themeColor="textSecondary">
            Sensors on another board
          </ThemedText>
          <View style={styles.chips}>
            {overrides.map(([sid, mid]) => (
              <Chip
                key={sid}
                label={`${sensorById(sid)?.name.split(' ')[0] ?? sid} · ${mcuById(mid)?.name ?? mid}`}
                trailing="✕"
                selected={false}
                onPress={() => setSensorMcu(sid, settings.mcuId)}
                accessibilityLabel={`${sensorById(sid)?.name ?? sid} uses ${mcuById(mid)?.name ?? mid}. Tap to use the default instead.`}
              />
            ))}
          </View>
        </View>
      )}
    </Card>
  );

  const defaults = (
    <Card>
      <CardHeader title="Board defaults" subtitle="Where each sensor page starts. Each page can still change them." icon={Icons.tune} />
      <SettingRow label="Supply rails">
        <Segmented
          label="Supply rails"
          value={settings.rails}
          onChange={(v) => update({ rails: v })}
          options={[
            { value: 'both', label: '3.3 V + 5 V' },
            { value: '3v3', label: '3.3 V only' },
          ]}
        />
      </SettingRow>
      <SettingRow label="Mains frequency">
        <Segmented
          label="Mains frequency"
          value={settings.mains}
          onChange={(v) => update({ mains: v })}
          options={[
            { value: 50, label: '50 Hz' },
            { value: 60, label: '60 Hz' },
          ]}
        />
      </SettingRow>
      <Divider />
      <ToggleRow label="Fault protection" detail="Size dividers so even the sensor's own rail can't exceed the pin's absolute maximum." value={settings.protect} onChange={(v) => update({ protect: v })} />
    </Card>
  );

  const about = (
    <Card>
      <CardHeader title="About" icon={Icons.info} />
      <ThemedText type="callout" themeColor="textSecondary">
        SensorKit {Constants.expoConfig?.version ?? ''}. Every number in a design comes from a datasheet page, shown under it. Signals in the Filter Lab are synthetic and labelled as such.
      </ThemedText>
      <PressableScale onPress={reset} accessibilityRole="button" accessibilityLabel="Reset all settings" style={[styles.reset, { borderColor: theme.border }]}>
        <ThemedText type="subhead" style={{ color: theme.danger, fontWeight: '600' }}>
          Reset all settings
        </ThemedText>
      </PressableScale>
    </Card>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.scroll, { paddingTop: top }]}>
      <Head>
        <title>Settings · SensorKit</title>
      </Head>
      <View style={styles.header}>
        <ThemedText type="largeTitle" accessibilityRole="header">
          Settings
        </ThemedText>
        <ThemedText type="callout" themeColor="textSecondary">
          Saved on this device.
        </ThemedText>
      </View>
      {wide ? (
        <View style={styles.columns}>
          <View style={styles.col}>
            {appearance}
            {defaults}
          </View>
          <View style={styles.col}>
            {board}
            {about}
          </View>
        </View>
      ) : (
        <>
          {appearance}
          {board}
          {defaults}
          {about}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: Spacing.three, paddingBottom: BottomTabInset + Spacing.five, gap: Spacing.three, width: '100%', maxWidth: MaxWideWidth, alignSelf: 'center' },
  header: { gap: Spacing.one, paddingTop: Spacing.two },
  columns: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  col: { flex: 1, gap: Spacing.three, minWidth: 0 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  reset: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: Radius.pill, borderWidth: 1 },
});
