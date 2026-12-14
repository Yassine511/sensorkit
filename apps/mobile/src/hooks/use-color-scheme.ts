import { useColorScheme as useRNColorScheme } from 'react-native';

import { useSettings } from '@/state/settings';

/** The app's colour scheme: the user's choice in Settings, else the system's. */
export function useColorScheme(): 'light' | 'dark' {
  const system = useRNColorScheme();
  const { theme } = useSettings().settings;
  if (theme !== 'system') return theme;
  return system === 'dark' ? 'dark' : 'light';
}
