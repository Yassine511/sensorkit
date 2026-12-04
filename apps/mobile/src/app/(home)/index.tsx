import { sensors, type Sensor } from '@sensorkit/sensor-db';
import { router } from 'expo-router';
import Head from 'expo-router/head';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Badge, categoryOf, Chip, ChipRow, Icon, Icons, IconTile, PressableScale, VERIFICATION } from '@/components/ui';
import { BottomTabInset, MaxContentWidth, Radius, Shadow, Spacing, WebTopInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const OUTPUT_LABEL: Record<Sensor['output']['kind'], string> = {
  'analog-voltage': 'Analog',
  resistive: 'Resistive',
  'analog-biopotential': 'Biopotential',
  'digital-i2c': 'I²C',
};

const trim = (x: number) => String(Number(x.toPrecision(3)));
function supplyRange(s: Sensor) {
  const v = s.specs.supplyVoltage;
  if (!v) return null;
  if (v.min !== undefined && v.max !== undefined) return `${trim(v.min)}–${trim(v.max)} ${v.unit}`;
  const one = v.typ ?? v.min ?? v.max;
  return one === undefined ? null : `${trim(one)} ${v.unit}`;
}

function SensorRow({ s }: { s: Sensor }) {
  const theme = useTheme();
  const cat = categoryOf(s.category);
  const status = VERIFICATION[s.verification.status];
  const supply = supplyRange(s);
  const specs = Object.keys(s.specs).length;
  return (
    <PressableScale
      onPress={() => router.push(`/sensor/${s.id}`)}
      accessibilityRole="link"
      accessibilityLabel={`${s.name}, ${s.manufacturer}. ${cat.label}, ${OUTPUT_LABEL[s.output.kind]} output. ${status.long}.`}
      scaleTo={0.98}
      style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border, boxShadow: Shadow.card }]}>
      <IconTile icon={cat.icon} />
      <View style={styles.rowBody}>
        <View style={styles.rowTitle}>
          <ThemedText type="headline" numberOfLines={2} style={{ flexShrink: 1 }}>
            {s.name}
          </ThemedText>
        </View>
        <ThemedText type="footnote" themeColor="textSecondary" numberOfLines={1}>
          {s.manufacturer} · {OUTPUT_LABEL[s.output.kind]}
          {supply ? ` · ${supply}` : ''}
        </ThemedText>
        <View style={styles.rowMeta}>
          <Badge label={status.label} tone={status.tone} icon={status.icon} />
          {specs > 0 && <Badge label={`${specs} sourced specs`} icon={Icons.doc} />}
        </View>
      </View>
      <Icon name={Icons.chevron} size={14} color={theme.textTertiary} />
    </PressableScale>
  );
}

export default function SensorsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const categories = useMemo(() => [...new Set(sensors.map((s) => s.category))], []);

  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return sensors.filter((s) => {
      if (cat && s.category !== cat) return false;
      const hay = `${s.name} ${s.manufacturer} ${s.category} ${s.measurand} ${OUTPUT_LABEL[s.output.kind]} ${s.id}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [q, cat]);

  const top = process.env.EXPO_OS === 'web' ? WebTopInset : process.env.EXPO_OS === 'ios' ? Spacing.two : insets.top + Spacing.three;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={[styles.scroll, { paddingTop: top }]}>
      <Head>
        <title>Sensors · SensorKit</title>
      </Head>
      <View style={styles.header}>
        <ThemedText type="largeTitle" accessibilityRole="header">
          Sensors
        </ThemedText>
        <ThemedText type="callout" themeColor="textSecondary">
          Wiring, dividers and filters for the ESP32-S3. Every number links to a datasheet page.
        </ThemedText>
      </View>

      <View
        style={[
          styles.search,
          { backgroundColor: theme.surface, borderColor: focused ? theme.accent : theme.border },
          focused && { boxShadow: `0 0 0 1px ${theme.accent}` },
        ]}>
        <Icon name={Icons.search} size={18} color={theme.textTertiary} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search name, maker, ECG, I²C…"
          placeholderTextColor={theme.textTertiary}
          style={[styles.searchInput, { color: theme.text }, { outlineStyle: 'none' } as object]}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="never"
          accessibilityLabel="Search sensors"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {q.length > 0 && (
          <Pressable onPress={() => setQ('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={12} style={styles.clear}>
            <Icon name={Icons.clear} size={18} color={theme.textTertiary} />
          </Pressable>
        )}
      </View>

      <ChipRow>
        <Chip label="All" selected={cat === null} onPress={() => setCat(null)} trailing={String(sensors.length)} />
        {categories.map((c) => (
          <Chip
            key={c}
            label={categoryOf(c).label}
            selected={cat === c}
            onPress={() => setCat(cat === c ? null : c)}
            trailing={String(sensors.filter((s) => s.category === c).length)}
          />
        ))}
      </ChipRow>

      <ThemedText type="footnote" themeColor="textSecondary" accessibilityLiveRegion="polite" style={styles.count}>
        {list.length === sensors.length ? `${list.length} sensors` : `${list.length} of ${sensors.length} sensors`}
      </ThemedText>

      <View style={styles.list}>
        {list.map((s) => (
          <SensorRow key={s.id} s={s} />
        ))}
        {list.length === 0 && (
          <View style={[styles.empty, { borderColor: theme.border }]}>
            <Icon name={Icons.search} size={28} color={theme.textTertiary} />
            <ThemedText type="headline">No matching sensor</ThemedText>
            <ThemedText type="footnote" themeColor="textSecondary" style={{ textAlign: 'center' }}>
              Nothing matches {q ? `“${q}”` : 'this filter'}
              {cat ? ` in ${categoryOf(cat).label}` : ''}. Try a part number, a maker or a measurand.
            </ThemedText>
            <Chip
              label="Clear filters"
              selected={false}
              onPress={() => {
                setQ('');
                setCat(null);
              }}
            />
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  header: { gap: Spacing.one, paddingTop: Spacing.two },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 48,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: Radius.tile,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 12 },
  clear: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  count: { marginBottom: -Spacing.two, paddingHorizontal: Spacing.one },
  list: { gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: Radius.card,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowBody: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rowMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});
