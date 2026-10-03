import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStateFromPath } from '@react-navigation/native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { PENDING_DEEP_LINK_KEY } from '@/constants';

import { NavigationContainer } from '@react-navigation/native';
import { AppTabs } from './tabs/AppTabs';
import i18n from 'i18n';
import { navigationRef } from '@/utils/navigationUtils';
import { extractConversationIdFromUrl } from '@/utils/conversationUtils';
import { useAppSelector } from '@/hooks';
import { selectInstallationUrl, selectLocale } from '@/store/settings/settingsSelectors';
import { selectLoggedIn } from '@/store/auth/authSelectors';
import { resolveAccountSwitch, switchAccount } from '@/utils/accountUtils';
import { SSO_CALLBACK_URL } from '@/constants';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { RefsProvider } from '@/context';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SsoUtils } from '@/utils/ssoUtils';
import { useAppDispatch } from '@/hooks';
import Inter40020 from '@/assets/fonts/Inter-400-20.ttf';
import Inter42020 from '@/assets/fonts/Inter-420-20.ttf';
import Inter50024 from '@/assets/fonts/Inter-500-24.ttf';
import Inter58024 from '@/assets/fonts/Inter-580-24.ttf';
import Inter60020 from '@/assets/fonts/Inter-600-20.ttf';
import NotoSansArabicRegular from '@/assets/fonts/NotoSansArabic-Regular.ttf';
import NotoSansArabicMedium from '@/assets/fonts/NotoSansArabic-Medium.ttf';
import NotoSansArabicSemiBold from '@/assets/fonts/NotoSansArabic-SemiBold.ttf';

// Shared between the memoized linking object and the post-login deep-link
// flush (both must parse conversation links identically).
const LINKING_CONFIG = {
  screens: {
    ChatScreen: {
      path: 'app/accounts/:accountId/conversations/:conversationId/:primaryActorId?/:primaryActorType?',
      parse: {
        accountId: (accountId: string) => parseInt(accountId),
        conversationId: (conversationId: string) => parseInt(conversationId),
        primaryActorId: (primaryActorId: string) => parseInt(primaryActorId),
        primaryActorType: (primaryActorType: string) => decodeURIComponent(primaryActorType),
      },
    },
  },
};

export const AppNavigationContainer = () => {
  const [fontsLoaded] = useFonts({
    'Inter-400-20': Inter40020,
    'Inter-420-20': Inter42020,
    'Inter-500-24': Inter50024,
    'Inter-580-24': Inter58024,
    'Inter-600-20': Inter60020,
    'NotoSansArabic-Regular': NotoSansArabicRegular,
    'NotoSansArabic-Medium': NotoSansArabicMedium,
    'NotoSansArabic-SemiBold': NotoSansArabicSemiBold,
  });

  const routeNameRef = useRef<string | undefined>(undefined);
  const dispatch = useAppDispatch();

  const installationUrl = useAppSelector(selectInstallationUrl);
  const locale = useAppSelector(selectLocale);
  const isLoggedIn = useAppSelector(selectLoggedIn);

  // The memoized linking closures must read the LIVE logged-in flag (they are
  // created once); a ref keeps them stale-safe.
  const isLoggedInRef = useRef(isLoggedIn);
  isLoggedInRef.current = isLoggedIn;

  // Flush a conversation deep link that arrived while logged out (queued in
  // getStateFromPath because the AuthStack has no ChatScreen route).
  useEffect(() => {
    if (!isLoggedIn) return;
    AsyncStorage.getItem(PENDING_DEEP_LINK_KEY)
      .then(pendingPath => {
        if (!pendingPath) return undefined;
        return AsyncStorage.removeItem(PENDING_DEEP_LINK_KEY).then(() => {
          const state = getStateFromPath(pendingPath, LINKING_CONFIG);
          const route = state?.routes?.[state.routes.length - 1];
          if (route && navigationRef.current?.isReady()) {
            navigationRef.current.navigate(route as never);
          }
        });
      })
      .catch(() => {});
  }, [isLoggedIn]);

  // Memoized: a fresh object identity every render made NavigationContainer
  // tear down and re-subscribe the Linking listener on each render.
  const linking = useMemo(() => {
    return {
      // chatwootapp:// keeps notification/deep links in-app (https links to our
      // host would otherwise fall out to the browser).
      prefixes: [installationUrl, SSO_CALLBACK_URL, 'chatwootapp://'],
      config: LINKING_CONFIG,
      // getStateFromPath: App running, receives deep link - handles SSO callbacks and conversation navigation
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getStateFromPath: (path: string, config: any) => {
        // Handle SSO callback - App running, receives deep link
        if (path.includes(SSO_CALLBACK_URL) || path.includes('auth/saml')) {
          const ssoParams = SsoUtils.parseCallbackUrl(`chatwootapp://${path}`);
          // Handle both success and error cases
          SsoUtils.handleSsoCallback(ssoParams, dispatch);
          // Return undefined to prevent navigation change for SSO callback
          return undefined;
        }

        let primaryActorId = null;
        let primaryActorType = null;
        let accountId = null;
        const state = getStateFromPath(path, config);
        const { routes } = state || {};

        const conversationId = extractConversationIdFromUrl({
          url: path,
        });

        if (!conversationId) {
          return;
        }

        // Logged out: the AuthStack has no ChatScreen route, so the navigate
        // action would be silently dropped. Queue the link; the post-login
        // effect above routes to it once a session exists.
        const loggedIn = isLoggedInRef.current;
        if (!loggedIn) {
          void AsyncStorage.setItem(PENDING_DEEP_LINK_KEY, path).catch(() => {});
          return;
        }

        if (routes && routes[0]) {
          const { params } = routes[0];
          primaryActorId = (params as { primaryActorId?: number })?.primaryActorId;
          primaryActorType = (params as { primaryActorType?: string })?.primaryActorType;
          accountId = (params as { accountId?: number })?.accountId;
        }

        const targetAccountId = resolveAccountSwitch(accountId);
        if (targetAccountId) {
          switchAccount(dispatch, targetAccountId);
        }

        return {
          routes: [
            {
              name: 'ChatScreen',
              params: {
                conversationId: conversationId,
                primaryActorId,
                primaryActorType,
              },
            },
          ],
        };
      },
      // getInitialURL: App starting up from deep link - handles SSO callbacks and conversation navigation
      async getInitialURL() {
        // Check if app was opened from a deep link
        const url = await Linking.getInitialURL();

        if (url != null) {
          // Handle SSO callback - App starting up from deep link
          if (url.includes(SSO_CALLBACK_URL)) {
            const ssoParams = SsoUtils.parseCallbackUrl(url);
            // Handle both success and error cases
            SsoUtils.handleSsoCallback(ssoParams, dispatch);
            return null; // Don't navigate for SSO callback
          }
          return url;
        }

        return undefined;
      },
      // subscribe: App backgrounded, receives deep link - handles SSO callbacks
      subscribe(listener: (arg0: string) => void) {
        const onReceiveURL = ({ url }: { url: string }) => {
          // Handle SSO callback - App backgrounded, receives deep link
          if (url.includes(SSO_CALLBACK_URL)) {
            const ssoParams = SsoUtils.parseCallbackUrl(url);
            // Handle both success and error cases
            SsoUtils.handleSsoCallback(ssoParams, dispatch);
            return; // Don't pass SSO callback to navigation
          }
          listener(url);
        };

        // Listen to incoming links from deep linking
        const subscription = Linking.addEventListener('url', onReceiveURL);

        return () => {
          subscription.remove();
        };
      },
    };
  }, [installationUrl]);

  i18n.locale = locale;

  const onLayoutRootView = useCallback(async () => {
    if (fontsLoaded) {
      await SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  if (!fontsLoaded) {
    return null;
  }

  return (
    <NavigationContainer
      linking={linking}
      ref={navigationRef}
      onReady={() => {
        routeNameRef.current = navigationRef.current?.getCurrentRoute()?.name;
      }}
      onStateChange={async () => {
        routeNameRef.current = navigationRef.current?.getCurrentRoute()?.name;
      }}
      fallback={<ActivityIndicator animating />}>
      <View style={styles.navigationLayout} onLayout={onLayoutRootView}>
        <AppTabs />
      </View>
    </NavigationContainer>
  );
};
export const AppNavigator = () => {
  return (
    <GestureHandlerRootView style={styles.navigationLayout}>
      <KeyboardProvider>
        <RefsProvider>
          <SafeAreaProvider>
            <AppNavigationContainer />
          </SafeAreaProvider>
        </RefsProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  navigationLayout: {
    flex: 1,
  },
});
