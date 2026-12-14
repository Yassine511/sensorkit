import { Platform, StyleSheet, Text, type TextProps } from 'react-native';

import { richParts } from '@/components/math-text';
import { Fonts, ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** iOS-style type ramp. One display size (largeTitle) per screen. */
export type TextType =
  | 'largeTitle'
  | 'title'
  | 'headline'
  | 'body'
  | 'callout'
  | 'subhead'
  | 'footnote'
  | 'caption'
  | 'overline'
  | 'mono'
  | 'monoSmall'
  // legacy names
  | 'default'
  | 'small'
  | 'smallBold'
  | 'subtitle'
  | 'link'
  | 'linkPrimary'
  | 'code';

export type ThemedTextProps = TextProps & {
  type?: TextType;
  themeColor?: ThemeColor;
  /** Render notation in a string child: V_IH → V with subscript IH, " / " → "÷", § → Section. */
  rich?: boolean;
};

export function ThemedText({ style, type = 'body', themeColor, rich, children, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  const color = theme[themeColor ?? (type === 'linkPrimary' ? 'accent' : 'text')];
  const base = styles[type];
  if (rich && typeof children === 'string') {
    const size = ((StyleSheet.flatten(style)?.fontSize ?? base.fontSize) as number) * 0.74;
    return (
      <Text style={[{ color }, base, style]} {...rest}>
        {richParts(children).map((p, i) =>
          p.sub ? (
            <Text key={i} style={{ fontSize: size, ...({ verticalAlign: 'sub' } as object) }}>
              {p.t}
            </Text>
          ) : (
            p.t
          ),
        )}
      </Text>
    );
  }
  return (
    <Text style={[{ color }, base, style]} {...rest}>
      {children}
    </Text>
  );
}

const mono = { fontFamily: Fonts.mono, fontVariant: ['tabular-nums' as const] };

const styles = StyleSheet.create({
  largeTitle: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.6 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  callout: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  subhead: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  overline: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  mono: { ...mono, fontSize: 14, lineHeight: 20, fontWeight: Platform.select({ android: '700', default: '500' }) },
  monoSmall: { ...mono, fontSize: 12, lineHeight: 17, fontWeight: '500' },
  default: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  small: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  smallBold: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  subtitle: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  link: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  linkPrimary: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  code: { ...mono, fontSize: 12, lineHeight: 17 },
});
