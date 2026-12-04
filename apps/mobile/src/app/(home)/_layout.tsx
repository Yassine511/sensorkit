import { Stack } from 'expo-router';

import { useTheme } from '@/hooks/use-theme';

export default function HomeStack() {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: theme.background },
        headerStyle: { backgroundColor: theme.background },
        headerTintColor: theme.accent,
        headerTitleStyle: { color: theme.text },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
      }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* On web the floating top bar replaces the header; the page shows its own back button. */}
      <Stack.Screen name="sensor/[id]" options={{ title: 'Sensor', headerShown: process.env.EXPO_OS !== 'web' }} />
    </Stack>
  );
}
