/**
 * SensorKit design tokens.
 *
 * Rules (do not break them in components):
 * - One accent (blue). It marks the selected state, the primary action and links. Nothing else.
 * - One grey family (cool). Every neutral below is from it.
 * - Shape: cards 20, tiles/inputs 12, tags 8, controls (chips, segments, buttons) are pills.
 * - Status colours always come with an icon and a label.
 * - Chart series colours are data colours (validated for colour-blind separation), never UI accents.
 *
 * Contrast (measured, WCAG 2.x): text 18.9 / 16.3, textSecondary 6.2 / 7.6,
 * textTertiary 5.4 / 5.7, accent text 6.0 / 6.7, white on accentSolid 6.0 / 5.0 (light / dark).
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    // surfaces
    background: '#fafaf8',
    surface: '#FFFFFF',
    surfaceMuted: '#fafaf8',
    surfacePressed: '#E9EBF0',
    // lines
    border: '#E3E5EB',
    separator: '#ECEEF2',
    // text
    text: '#0E1116',
    textSecondary: '#5A6170',
    textTertiary: '#646A78',
    // accent
    accent: '#2559D8',
    accentSolid: '#2559D8',
    accentMuted: '#E9EFFD',
    onAccent: '#FFFFFF',
    // status
    success: '#1B7F3B',
    successMuted: '#E6F4EA',
    warning: '#B25E00',
    warningMuted: '#FDF1E2',
    danger: '#C9302C',
    dangerMuted: '#FCEAE9',
    // schematic
    wire: '#3A404C',
    rail: '#C2410C',
    ground: '#8A91A0',
    canvasDot: '#CFD3DB',
    // chart (data colours, validated)
    seriesOutput: '#257DE0',
    seriesClean: '#008A17',
    seriesNoisy: '#B4B9C4',
    grid: '#ECEEF2',
    axis: '#C6CAD3',
    // legacy aliases kept for older components
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E9EFFD',
  },
  dark: {
    background: '#131516',
    surface: '#15171C',
    surfaceMuted: '#1D2027',
    surfacePressed: '#252932',
    border: '#272B33',
    separator: '#22252D',
    text: '#F2F4F7',
    textSecondary: '#A2A9B6',
    textTertiary: '#8A91A0',
    accent: '#6E9BFF',
    accentSolid: '#3466E6',
    accentMuted: '#1A2547',
    onAccent: '#FFFFFF',
    success: '#4CC46F',
    successMuted: '#14271B',
    warning: '#F0A43A',
    warningMuted: '#2B2114',
    danger: '#FF6B63',
    dangerMuted: '#2D1716',
    wire: '#B9BFCB',
    rail: '#F59E3B',
    ground: '#6B7280',
    canvasDot: '#343946',
    seriesOutput: '#338CED',
    seriesClean: '#0AAC23',
    seriesNoisy: '#4A505C',
    grid: '#22252D',
    axis: '#3A3F4A',
    backgroundElement: '#15171C',
    backgroundSelected: '#1A2547',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type Theme = { [K in ThemeColor]: string };

export const Radius = { card: 20, tile: 12, tag: 8, pill: 999 } as const;

export const Fonts = Platform.select({
  ios: { sans: 'system-ui', serif: 'ui-serif', rounded: 'ui-rounded', mono: 'ui-monospace' },
  default: { sans: 'normal', serif: 'serif', rounded: 'normal', mono: 'monospace' },
  web: { sans: 'var(--font-display)', serif: 'var(--font-serif)', rounded: 'var(--font-rounded)', mono: 'var(--font-mono)' },
});

/** SVG text cannot read CSS variables, so charts and schematics use literal stacks on web. */
export const SvgFonts = Platform.select({
  web: {
    sans: "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
    mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
  ios: { sans: undefined, mono: 'Menlo' },
  default: { sans: undefined, mono: 'monospace' },
});

export const Spacing = { half: 2, one: 4, two: 8, three: 16, four: 24, five: 32, six: 64 } as const;

/** One elevation for floating chrome, one for raised cards. */
export const Shadow = {
  card: '0 1px 2px rgba(14, 17, 22, 0.04), 0 1px 1px rgba(14, 17, 22, 0.03)',
  float: '0 8px 24px rgba(14, 17, 22, 0.10), 0 2px 6px rgba(14, 17, 22, 0.06)',
} as const;

/** Android needs the tab-bar inset by hand; iOS gets it from contentInsetAdjustmentBehavior="automatic". */
export const BottomTabInset = Platform.select({ android: 80 }) ?? 0;
/** Space under the floating web nav bar. */
export const WebTopInset = 88;
export const MaxContentWidth = 760;
/** Grids and two-column pages on tablets. */
export const MaxWideWidth = 1240;
