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
import { parsePendingDeepLink, serializePendingDeepLink } from './deepLinkQueue';
import { useAppSelector } from '@/hooks';
import { selectInstallationUrl, selectLocale } from '@/store/settings/settingsSelectors';
import { selectLoggedIn } from '@/store/auth/authSelectors';
import { resolveAccountSwitch, switchAccount } from '@/utils/accountUtils';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { RefsProvider } from '@/context';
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

  // Single path→state builder for conversation deep links, used by BOTH the
  // linking override below and the post-login flush. Keeping one function
  // means a queued link flushed after login resolves the account switch
  // (resolveAccountSwitch/switchAccount) exactly like a link received live —
  // previously the flush bypassed it, so a link meant for account B hit the
  // active account A and 404ed.
  const buildConversationLinkState = useCallback(
    (path: string, config: Parameters<typeof getStateFromPath>[1] = LINKING_CONFIG) => {
      const state = getStateFromPath(path, config);
      const { routes } = state || {};

      const conversationId = extractConversationIdFromUrl({
        url: path,
      });

      if (!conversationId) {
        return undefined;
      }

      // Logged out: the AuthStack has no ChatScreen route, so the navigate
      // action would be silently dropped. Queue the link (timestamped — the
      // flush drops stale entries, see deepLinkQueue); the post-login effect
      // below routes to it once a session exists.
      const loggedIn = isLoggedInRef.current;
      if (!loggedIn) {
        void AsyncStorage.setItem(PENDING_DEEP_LINK_KEY, serializePendingDeepLink(path)).catch(
          () => {},
        );
        return undefined;
      }

      const { params } = routes?.[0] ?? {};
      const primaryActorId = (params as { primaryActorId?: number } | undefined)?.primaryActorId;
      const primaryActorType = (params as { primaryActorType?: string } | undefined)
        ?.primaryActorType;
      const accountId = (params as { accountId?: number } | undefined)?.accountId;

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
    [dispatch],
  );

  // Flush a conversation deep link that arrived while logged out (queued in
  // buildConversationLinkState because the AuthStack has no ChatScreen route).
  // The slot is consumed even when the entry is unusable (stale or legacy,
  // see deepLinkQueue) so it can never replay into a much later session, and
  // the state goes through the same builder as live links so a queued link
  // for another account resolves the switch instead of 404ing.
  useEffect(() => {
    if (!isLoggedIn) return;
    AsyncStorage.getItem(PENDING_DEEP_LINK_KEY)
      .then(pending => {
        if (!pending) return undefined;
        const pendingPath = parsePendingDeepLink(pending);
        return AsyncStorage.removeItem(PENDING_DEEP_LINK_KEY).then(() => {
          if (!pendingPath) return undefined;
          const state = buildConversationLinkState(pendingPath);
          const route = state?.routes?.[0];
          if (route && navigationRef.current?.isReady()) {
            navigationRef.current.navigate(route as never);
          }
          return undefined;
        });
      })
      .catch(() => {});
  }, [isLoggedIn, buildConversationLinkState]);

  // Memoized: a fresh object identity every render made NavigationContainer
  // tear down and re-subscribe the Linking listener on each render.
  const linking = useMemo(() => {
    return {
      // chatwootapp:// keeps notification/deep links in-app (https links to our
      // host would otherwise fall out to the browser).
      prefixes: [installationUrl, 'chatwootapp://'],
      config: LINKING_CONFIG,
      getStateFromPath: (path: string, config: Parameters<typeof getStateFromPath>[1]) =>
        buildConversationLinkState(path, config),
      // getInitialURL: App starting up from a deep link
      async getInitialURL() {
        const url = await Linking.getInitialURL();
        return url ?? undefined;
      },
      // subscribe: App backgrounded, receives deep links
      subscribe(listener: (arg0: string) => void) {
        const onReceiveURL = ({ url }: { url: string }) => {
          listener(url);
        };

        // Listen to incoming links from deep linking
        const subscription = Linking.addEventListener('url', onReceiveURL);

        return () => {
          subscription.remove();
        };
      },
    };
  }, [installationUrl, buildConversationLinkState]);

  i18n.locale = locale;

  const onLayoutRootView = useCallback(async () => {
    if (fontsLoaded) {
      await SplashScreen.hideAsync().catch(() => {});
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
          <AppNavigationContainer />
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
