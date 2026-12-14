import { useSyncExternalStore } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

import { useSettings } from '@/state/settings';

const noop = () => () => {};

/**
 * Static rendering: the server snapshot is "not hydrated" (light), the client
 * snapshot is the real scheme. The Settings choice overrides the system.
 */
export function useColorScheme(): 'light' | 'dark' {
  const hasHydrated = useSyncExternalStore(noop, () => true, () => false);
  const system = useRNColorScheme();
  const { theme } = useSettings().settings;
  if (!hasHydrated) return 'light';
  if (theme !== 'system') return theme;
  return system === 'dark' ? 'dark' : 'light';
}
