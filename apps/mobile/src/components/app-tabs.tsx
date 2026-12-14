import { NativeTabs } from 'expo-router/native-tabs';

import { useTheme } from '@/hooks/use-theme';

/** Native tab bar (iOS liquid glass / Material 3). Tabs are peers: no custom transition. */
export default function AppTabs() {
  const theme = useTheme();
  return (
    <NativeTabs
      tintColor={theme.accent}
      iconColor={{ default: theme.textSecondary, selected: theme.accent }}
      indicatorColor={theme.accentMuted}
      labelStyle={{ default: { color: theme.textSecondary }, selected: { color: theme.accent } }}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Label>Sensors</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'sensor', selected: 'sensor.fill' }} md="sensors" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
