import React, { useCallback, useEffect } from 'react';
import { Alert, BackHandler, View } from 'react-native';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import { store, persistor } from './store';
import { useAppSelector } from '@/hooks';
import { AppNavigator } from '@/navigation';
import { AppErrorBoundary } from '@/components-next/error-boundary';
import { selectIsLocaleSet, selectIsRTL } from '@/store/settings/settingsSelectors';
import { setLocale } from '@/store/settings/settingsSlice';
import { getDeviceLocale, isRTLLocale, syncNativeDirection } from '@/utils/rtlUtils';

import i18n from '@/i18n';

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

  useEffect(() => {
    syncNativeDirection(isRTL);
  }, [isRTL]);

  return <View style={{ flex: 1, direction: isRTL ? 'rtl' : 'ltr' }}>{children}</View>;
};

const AlboklChat = () => {
  const handleBackButtonClick = useCallback(() => {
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
          <AppErrorBoundary>
            <AppNavigator />
          </AppErrorBoundary>
        </DirectionGate>
      </PersistGate>
    </Provider>
  );
};

export default AlboklChat;
