import { router, useNavigation, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors } from '../constants/theme';
import { useColorScheme } from '../hooks/use-color-scheme';
import { useSettings } from '../state/settings';
import Display from './display';

// The splash must never outlive a display that failed to load.
const SPLASH_TIMEOUT_MS = 6000;
const hideSplash = () => SplashScreen.hideAsync().catch(() => {});

// Keep the Android bridge attached while Expo Router changes screens.
// Native-stack detachment can otherwise invalidate an in-flight action reply.
export function AndroidDisplay() {
  const path = usePathname();
  const sensor = path.startsWith('/sensor/') ? decodeURIComponent(path.slice('/sensor/'.length)) : '';
  const route = sensor ? 'sensor' : path === '/settings' ? 'settings' : 'library';
  return (
    <View style={StyleSheet.absoluteFill}>
      <Host route={route} sensor={sensor} />
    </View>
  );
}

type ScreenProps = { route: 'library' | 'sensor' | 'settings'; sensor?: string };

export default function Screen(props: ScreenProps) {
  return Platform.OS === 'android' ? null : <StackScreen {...props} />;
}

// iOS / web: one display per stack screen. While the display shows one of its
// own inner pages (setup, parts, sources…), the native swipe-back would skip
// them and pop the whole route, so it is paused until the display is back on
// a top-level page.
function StackScreen(props: ScreenProps) {
  const navigation = useNavigation();
  return (
    <Host
      {...props}
      onLocalBack={(enabled) => navigation.setOptions({ gestureEnabled: !enabled })}
    />
  );
}

function Host({
  route,
  sensor = '',
  onLocalBack,
}: ScreenProps & { onLocalBack?: (enabled: boolean) => void }) {
  const { settings, update, loaded } = useSettings();
  const dark = useColorScheme() === 'dark';

  const local = useRef(false);
  const [backRequest, back] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!local.current) return false;
      back((value) => value + 1);
      return true;
    });
    return () => handler.remove();
  }, []);
  useEffect(() => {
    const timer = setTimeout(hideSplash, SPLASH_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);
  const backgroundColor = Colors[dark ? 'dark' : 'light'].background;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor }}>
      {loaded && (
        <Display
          route={route}
          sensor={sensor}
          settings={settings}
          dark={dark}
          android={Platform.OS === 'android'}
          backRequest={backRequest}
          dom={{
            style: { flex: 1, backgroundColor },
            scrollEnabled: false,
            onError: ({ nativeEvent }: { nativeEvent: { description: string } }) => {
              console.error('SensorKit display failed', nativeEvent.description);
              hideSplash();
            },
          }}
          ready={async () => {
            if (__DEV__) console.info('[SensorKit] Display ready', route, sensor);
            await hideSplash();
          }}
          localBack={async (enabled) => {
            local.current = enabled;
            onLocalBack?.(enabled);
          }}
          save={async (value) => update(value)}
          external={async (url) => {
            if (/^https?:\/\//i.test(url)) await Linking.openURL(url);
          }}
          navigate={async (target, id) => {
            // Return the DOM action result before changing the native stack.
            requestAnimationFrame(() => {
              if (target === 'sensor' && id) router.push({ pathname: '/sensor/[id]', params: { id } });
              else if (target === 'settings') router.push('/settings');
              else if (router.canGoBack()) router.back();
              else router.replace('/');
            });
          }}
        />
      )}
    </SafeAreaView>
  );
}
