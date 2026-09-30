import React, { useEffect } from 'react';
import { Provider } from 'react-redux';
import { Alert, BackHandler } from 'react-native';
import { PersistGate } from 'redux-persist/integration/react';
import { store, persistor } from './store';
import { AppNavigator } from '@/navigation';
import { AppErrorBoundary } from '@/components-next/error-boundary';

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

const AlboklChat = () => {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackButtonClick);
    return () => subscription.remove();
  }, []);
  const handleBackButtonClick = () => {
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
  };

  return (
    <Provider store={store}>
      <PersistGate loading={null} persistor={persistor}>
        <AppErrorBoundary>
          <AppNavigator />
        </AppErrorBoundary>
      </PersistGate>
    </Provider>
  );
};

export default AlboklChat;
