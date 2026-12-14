/**
 * Renders the designer's mini-TeX as real maths: stacked fractions, subscripts,
 * superscripts, roots and sums. Plain words wrap like text.
 *
 *   \frac{a}{b}   x_{sub}  x^{sup}  \sqrt{x}  \sum_{i=1}^{n}
 *
 * Also exports `prettify`, which reads datasheet references aloud properly
 * ("§6.3" becomes "Section 6.3").
 */
import { memo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

type Atom =
  | { t: 'text'; s: string; sub?: Atom[]; sup?: Atom[] }
  | { t: 'frac'; num: Atom[]; den: Atom[] }
  | { t: 'sqrt'; body: Atom[] };

/** "§6.3" → "Section 6.3"; "§§" → "Sections". */
export const prettify = (s: string) => s.replace(/§§\s?/g, 'Sections ').replace(/§\s?/g, 'Section ');

function group(src: string, i: number): [string, number] {
  // src[i] is '{'; returns the inside and the index after the matching '}'
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return [src.slice(i + 1, j), j + 1];
  }
  return [src.slice(i + 1), src.length];
}

function arg(src: string, i: number): [string, number] {
  if (src[i] === '{') return group(src, i);
  return [src[i] ?? '', i + 1];
}

export function parse(src: string): Atom[] {
  const out: Atom[] = [];
  let buf = '';
  const flush = () => {
    // one atom per word so long formulas wrap at spaces
    for (const w of buf.match(/[^ ]+ *| +/g) ?? []) out.push({ t: 'text', s: w });
    buf = '';
  };
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('\\frac', i)) {
      flush();
      const [a, j] = arg(src, i + 5);
      const [b, k] = arg(src, j);
      out.push({ t: 'frac', num: parse(a), den: parse(b) });
      i = k;
    } else if (src.startsWith('\\sqrt', i)) {
      flush();
      const [a, j] = arg(src, i + 5);
      out.push({ t: 'sqrt', body: parse(a) });
      i = j;
    } else if (src.startsWith('\\sum', i)) {
      flush();
      out.push({ t: 'text', s: 'Σ' });
      i += 4;
    } else if (src[i] === '_' || src[i] === '^') {
      const which = src[i] === '_' ? 'sub' : 'sup';
      // attach to the last character of the current word
      if (buf && !buf.endsWith(' ')) {
        const m = buf.match(/(.*?)([^ ]+)$/)!;
        buf = m[1];
        flush();
        out.push({ t: 'text', s: m[2] });
      } else flush();
      const [a, j] = arg(src, i + 1);
      const last = out[out.length - 1];
      if (last && last.t === 'text') last[which] = parse(a);
      else out.push({ t: 'text', s: '', [which]: parse(a) });
      i = j;
    } else {
      buf += src[i];
      i++;
    }
  }
  flush();
  return out;
}

function Atoms({ atoms, size, color }: { atoms: Atom[]; size: number; color: string }) {
  return (
    <>
      {atoms.map((a, i) => (
        <AtomView key={i} a={a} size={size} color={color} />
      ))}
    </>
  );
}

function AtomView({ a, size, color }: { a: Atom; size: number; color: string }) {
  const txt: TextStyle = { fontSize: size, lineHeight: size * 1.3, color, fontVariant: ['tabular-nums'] };
  if (a.t === 'frac')
    return (
      <View style={styles.frac}>
        <View style={styles.row}>
          <Atoms atoms={a.num} size={size * 0.9} color={color} />
        </View>
        <View style={[styles.bar, { backgroundColor: color }]} />
        <View style={styles.row}>
          <Atoms atoms={a.den} size={size * 0.9} color={color} />
        </View>
      </View>
    );
  if (a.t === 'sqrt')
    return (
      <View style={styles.row}>
        <Text style={[txt, { fontSize: size * 1.1 }]}>√</Text>
        <View style={[styles.row, { borderTopWidth: 1, borderColor: color, paddingTop: 1 }]}>
          <Atoms atoms={a.body} size={size} color={color} />
        </View>
      </View>
    );
  const small = size * 0.72;
  return (
    <View style={styles.row}>
      {a.s ? <Text style={txt}>{a.s}</Text> : null}
      {(a.sub || a.sup) && (
        <View style={{ justifyContent: 'center' }}>
          {a.sup && (
            <View style={[styles.row, { transform: [{ translateY: a.sub ? 0 : -size * 0.35 }] }]}>
              <Atoms atoms={a.sup} size={small} color={color} />
            </View>
          )}
          {a.sub && (
            <View style={[styles.row, { transform: [{ translateY: a.sup ? 0 : size * 0.3 }] }]}>
              <Atoms atoms={a.sub} size={small} color={color} />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/** A formula, rendered as maths. Long formulas wrap between terms. */
export const MathText = memo(function MathText({ children, size = 15, style, color }: { children: string; size?: number; style?: StyleProp<TextStyle>; color?: string }) {
  const theme = useTheme();
  // Plain-text fallback for screen readers: drop the markup, read fractions as "over".
  const spoken = children
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1) over ($2)')
    .replace(/\\sqrt\{([^{}]*)\}/g, 'square root of ($1)')
    .replace(/\\sum/g, 'sum')
    .replace(/[_^]\{([^{}]*)\}/g, ' $1')
    .replace(/[{}\\]/g, '');
  return (
    <View style={[styles.wrap, style as object]} accessible accessibilityLabel={spoken} accessibilityRole="text">
      <Atoms atoms={parse(children)} size={size} color={color ?? theme.text} />
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  frac: { alignItems: 'center', marginHorizontal: 3, paddingVertical: 2 },
  bar: { height: StyleSheet.hairlineWidth * 2, alignSelf: 'stretch', marginVertical: 2 },
});

/**
 * Prose with light maths: "V_IH", "R_AIN", "f_0", "k_max" get real subscripts
 * (only a one-letter symbol before the underscore, so register names such as
 * DLPF_CFG or TIM1_CH3 stay as written), a spaced " / " becomes "÷", and
 * "§" reads "Section".
 */
const SUB = /(^|[^A-Za-z0-9_])([A-Za-zα-ωΩ])_\{?([A-Za-z0-9,]+)\}?/g;

export function richParts(text: string): { t: string; sub?: boolean }[] {
  const s = prettify(text).replace(/ \/ /g, ' ÷ ');
  const out: { t: string; sub?: boolean }[] = [];
  let last = 0;
  for (const m of s.matchAll(SUB)) {
    // m[1]: the character before the symbol, m[2]: the one-letter symbol, m[3]: its subscript
    out.push({ t: s.slice(last, m.index! + m[1].length + 1) }, { t: m[3], sub: true });
    last = m.index! + m[0].length;
  }
  out.push({ t: s.slice(last) });
  return out.filter((p) => p.t);
}

/** Plain string for accessibility labels: subscripts read inline. */
export const richPlain = (text: string) => richParts(text).map((p) => p.t).join('');
