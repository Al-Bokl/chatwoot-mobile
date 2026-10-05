import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Appearance,
  AppState,
  BackHandler,
  TurboModuleRegistry,
  View,
  type ColorSchemeName,
} from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
// initialWindowMetrics is read synchronously from the native module, so the
// provider starts with the real window insets instead of zeros. Without it the
// first frame after every cold start — and after DirectionGate's keyed remount
// on a theme flip, which remounts this provider too — renders screens with
// zero insets that visibly jump once the async native measure lands.
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import { store, persistor } from './store';
import { useAppSelector } from '@/hooks';
import { AppNavigator } from '@/navigation';
import { isAtRootScreen, navigateToRoot, navigationRef } from '@/utils/navigationUtils';
import { AppErrorBoundary } from '@/components-next/error-boundary';
import { selectIsLocaleSet, selectIsRTL } from '@/store/settings/settingsSelectors';
import { selectLoggedIn } from '@/store/auth/authSelectors';
import { setLocale } from '@/store/settings/settingsSlice';
import { getDeviceLocale, isRTLLocale, syncNativeDirection } from '@/utils/rtlUtils';
import { setArabicFontMode, setDarkMode } from '@/theme/tailwind';
import { selectTheme } from '@/store/settings/settingsSelectors';
import { flushPendingCacheWrites } from '@/utils/persistHybridStorage';

import i18n from '@/i18n';

// Direct native read: Appearance.getColorScheme() caches its first native read
// process-wide, and on cold start that first read can race activity setup and
// freeze a stale value (observed on-device: 'light' while the OS was in night
// mode). The turbo-module call always hits the live native configuration.
const readSystemColorScheme = (): ColorSchemeName => {
  try {
    const nativeAppearance = TurboModuleRegistry.get('Appearance') as {
      getColorScheme?: () => ColorSchemeName | null;
    } | null;
    return nativeAppearance?.getColorScheme?.() ?? 'light';
  } catch {
    return 'light';
  }
};

// One-shot AppCompat re-sync per JS process. setColorScheme('unspecified')
// re-applies MODE_NIGHT_FOLLOW_SYSTEM, which re-computes the activity's night
// configuration from the OS — on some devices (observed on this rooted OneUI
// unit) the resources never receive the night qualifier without it. Running it
// on every mount re-triggers an AppCompat re-apply and an infinite remount
// loop, hence the module-level guard.
let appearanceSyncedOnce = false;

const syncSystemColorSchemeOnce = () => {
  if (appearanceSyncedOnce) {
    return;
  }
  appearanceSyncedOnce = true;
  try {
    Appearance.setColorScheme('unspecified');
  } catch {
    // Appearance native module unavailable (tests): the direct read below
    // still works.
  }
};

// Re-applies FOLLOW_SYSTEM so the activity's night configuration is recomputed
// from the OS. Called again on foreground transitions (guard reset there): the
// change pipeline is unreliable on some devices, so a system theme change made
// while backgrounded is picked up when the user returns rather than at restart.
// Safe from remount loops — DirectionGate's mount effect uses the guarded sync,
// so an AppCompat-triggered remount never re-runs the re-apply.
const resyncSystemColorScheme = () => {
  appearanceSyncedOnce = false;
  syncSystemColorSchemeOnce();
};

// Hold the native splash until the navigator can paint real content: the
// splash is hidden by the navigator's root onLayout once fonts resolve. Hiding
// at rehydrate-complete instead blanked the window while expo-font was still
// loading — the same white-flash bug this guard originally fixed.
void SplashScreen.preventAutoHideAsync().catch(() => {});

// Development mode indicator — printed by Metro and visible via `adb logcat` so
// the active backend is never ambiguous during development.
if (__DEV__) {
  const backend = process.env.EXPO_PUBLIC_ALBOKL_BASE_URL;
  const mode = backend?.startsWith('http://')
    ? 'Local Dev'
    : backend?.includes('albokl.com')
      ? 'PRD'
      : 'manual';
  if (__DEV__) {
    // eslint-disable-next-line no-console
    console.log(
      `[Albokl Chat] Mode: ${mode} — backend: ${backend || 'not set (enter URL manually)'}`,
    );
  }
}

/**
 * First-launch language detection. Runs once after redux-persist rehydrates:
 * an explicit (or previously detected) selection always wins; only a store
 * where no language was ever chosen falls back to the device language.
 */
const detectInitialLocale = () => {
  if (selectIsLocaleSet(store.getState())) return;
  const detectedLocale = isRTLLocale(getDeviceLocale()) ? 'ar' : 'en';
  store.dispatch(setLocale(detectedLocale));
};

/**
 * The application language controls layout direction. The root `direction`
 * style mirrors the whole RN subtree immediately on locale change (no reload);
 * syncNativeDirection additionally aligns the native layer so the next launch
 * starts in the same direction (navigation transitions, system behaviors).
 */
const DirectionGate = ({ children }: { children: React.ReactNode }) => {
  const isRTL = useAppSelector(selectIsRTL);
  const themePreference = useAppSelector(selectTheme);

  // Read the live native scheme (see readSystemColorScheme) and follow change
  // events when the native pipeline delivers them. The one-shot AppCompat sync
  // above re-applies FOLLOW_SYSTEM so the first read sees the real OS mode. The
  // change event pipeline is unreliable on some devices, so the scheme is also
  // re-read whenever the app returns to the foreground (a system theme change
  // while backgrounded is picked up at that point instead of on next launch).
  const [systemScheme, setSystemScheme] = useState<ColorSchemeName | null | undefined>(() =>
    readSystemColorScheme(),
  );

  useEffect(() => {
    syncSystemColorSchemeOnce();
    setSystemScheme(readSystemColorScheme());
    const appearanceSubscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme);
    });
    const appStateSubscription = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active') {
        resyncSystemColorScheme();
        setSystemScheme(readSystemColorScheme());
      }
    });
    return () => {
      appearanceSubscription.remove();
      appStateSubscription.remove();
    };
  }, []);

  // The application language controls layout direction. The root `direction`
  // style mirrors the whole RN subtree immediately on locale change (no reload);
  // syncNativeDirection additionally aligns the native layer so the next launch
  // starts in the same direction (navigation transitions, system behaviors).
  useEffect(() => {
    syncNativeDirection(isRTL);
    // Swap the text font family to Noto Sans Arabic while the locale is Arabic.
    setArabicFontMode(isRTL);
  }, [isRTL]);

  // Resolve the stored preference ('system' | 'light' | 'dark') against the OS
  // scheme and drive the palette remap. The theme field and dark palette existed
  // but were never connected, so dark mode previously could not activate.
  const isDark =
    themePreference === 'dark' || (themePreference === 'system' && systemScheme === 'dark');

  // The swap runs in the render body ON PURPOSE: the keyed subtree below
  // remounts in this same commit and its styles must resolve against the
  // palette that is already active — swapping in an effect would mount
  // children (FlashList cells, memoized rows) one commit late, leaving
  // light-styled cells inside a dark screen.
  setDarkMode(isDark);

  // setDarkMode swaps the active twrnc instance by reference; components only
  // pick up the new palette when they re-render. Keying the subtree on the
  // effective scheme remounts the UI on every theme flip so no stale light/dark
  // styles can survive the transition (the same trade the web dashboard makes).
  return (
    <View key={isDark ? 'dark' : 'light'} style={{ flex: 1, direction: isRTL ? 'rtl' : 'ltr' }}>
      {children}
    </View>
  );
};

const AlboklChat = () => {
  // The offline-cache storage adapter throttles large writes; push any pending
  // write to disk when the app leaves the foreground so the throttle window can
  // never outlive the process with unflushed state.
  const appStateRef = useRef(AppState.currentState);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (appStateRef.current.match(/active/) && nextAppState.match(/inactive|background/)) {
        void flushPendingCacheWrites();
      }
      appStateRef.current = nextAppState;
    });
    return () => subscription.remove();
  }, []);

  // Hardware back has exactly two behaviors: anywhere outside the root screen
  // it goes straight back to the root (Conversations), and on the root it shows
  // the exit dialog. This handler is registered after every child (screens,
  // react-navigation) and RN fires back subscriptions in reverse registration
  // order, so it owns every press; handlers mounted later that consume the
  // event first (the bulk-selection handler, native sheets) still win.
  // Logged out there is no Conversations root, so the AuthStack keeps the
  // exit-dialog behavior.
  const handleBackButtonClick = useCallback(() => {
    if (selectLoggedIn(store.getState()) && navigationRef.current?.isReady() && !isAtRootScreen()) {
      navigateToRoot();
      return true;
    }
    Alert.alert(
      i18n.t('EXIT.TITLE'),
      i18n.t('EXIT.SUBTITLE'),
      [
        {
          text: i18n.t('EXIT.CANCEL'),
          onPress: () => {},
          style: 'cancel',
        },
        { text: i18n.t('EXIT.OK'), onPress: () => BackHandler.exitApp() },
      ],
      { cancelable: false },
    );
    return true;
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackButtonClick);
    return () => subscription.remove();
  }, [handleBackButtonClick]);

  return (
    <Provider store={store}>
      <PersistGate loading={null} persistor={persistor} onBeforeLift={detectInitialLocale}>
        <DirectionGate>
          <SafeAreaProvider initialMetrics={initialWindowMetrics}>
            <AppErrorBoundary>
              <AppNavigator />
            </AppErrorBoundary>
          </SafeAreaProvider>
        </DirectionGate>
      </PersistGate>
    </Provider>
  );
};

export default AlboklChat;
