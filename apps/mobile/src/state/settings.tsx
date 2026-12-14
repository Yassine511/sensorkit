/**
 * App settings: theme, default MCU and board defaults, saved on the device.
 * Each sensor page starts from these and can override the MCU for that sensor;
 * the override is saved too, so the board setup is remembered per sensor.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { mcus } from '@sensorkit/sensor-db';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { Appearance } from 'react-native';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface Settings {
  theme: ThemeMode;
  mcuId: string;
  mains: 50 | 60;
  rails: 'both' | '3v3';
  protect: boolean;
  /** Oscilloscope sweep on plots. Off = static traces (also off under system reduced motion). */
  animate: boolean;
  /** Per-sensor MCU choice, set from the sensor page's board setup. */
  mcuBySensor: Record<string, string>;
}

export const DEFAULTS: Settings = {
  theme: 'system',
  mcuId: 'esp32-s3',
  mains: 50,
  rails: 'both',
  protect: true,
  animate: true,
  mcuBySensor: {},
};

const KEY = 'sensorkit.settings.v1';

interface Ctx {
  loaded: boolean;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  setSensorMcu: (sensorId: string, mcuId: string) => void;
  reset: () => void;
}

const SettingsContext = createContext<Ctx>({
  loaded: false,
  settings: DEFAULTS,
  update: () => {},
  setSensorMcu: () => {},
  reset: () => {},
});

function sanitize(raw: unknown): Settings {
  const s = { ...DEFAULTS, ...(typeof raw === 'object' && raw ? raw : {}) } as Settings;
  const ids = new Set(mcus.map((m) => m.id));
  if (!ids.has(s.mcuId)) s.mcuId = DEFAULTS.mcuId;
  s.mcuBySensor = Object.fromEntries(Object.entries(s.mcuBySensor ?? {}).filter(([, v]) => ids.has(v)));
  if (!['system', 'light', 'dark'].includes(s.theme)) s.theme = 'system';
  return s;
}

function applyTheme(mode: ThemeMode) {
  // Native: lets the tab bar, switches and status bar follow the choice too.
  if (process.env.EXPO_OS !== 'web') Appearance.setColorScheme(mode === 'system' ? 'auto' : mode);
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (!live || !v) return;
        const s = sanitize(JSON.parse(v));
        applyTheme(s.theme);
        setSettings(s);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const save = (next: Settings) => {
    setSettings(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  };

  const value: Ctx = {
    loaded,
    settings,
    update: (patch) => {
      const next = { ...settings, ...patch };
      if (patch.theme) applyTheme(patch.theme);
      // A new default board applies to every sensor that was following the default.
      save(next);
    },
    setSensorMcu: (sensorId, mcuId) => {
      const map = { ...settings.mcuBySensor };
      if (mcuId === settings.mcuId) delete map[sensorId];
      else map[sensorId] = mcuId;
      save({ ...settings, mcuBySensor: map });
    },
    reset: () => {
      applyTheme(DEFAULTS.theme);
      save(DEFAULTS);
    },
  };

  return <SettingsContext value={value}>{children}</SettingsContext>;
}

export const useSettings = () => use(SettingsContext);
