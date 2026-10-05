import React, { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { BottomTabBarProps, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { authActions } from '@/store/auth/authActions';
import * as Sentry from '@sentry/react-native';

import { useAppDispatch, useAppSelector } from '@/hooks';
import {
  selectLoggedIn,
  selectUser,
  selectCurrentUserAccount,
  selectPubSubToken,
  selectUserId,
  selectCurrentUserAccountId,
} from '@/store/auth/authSelectors';
import { selectWebSocketUrl } from '@/store/settings/settingsSelectors';

import { getUserPermissions } from '@/utils/permissionUtils';
import { CONVERSATION_PERMISSIONS } from 'constants/permissions';

import { AuthStack, ConversationStack, SettingsStack } from '../stack';
import ChatScreen from '@/screens/chat-screen/ChatScreen';
import ContactDetailsScreen from '@/screens/contact-details/ContactDetailsScreen';
import SearchScreen from '@/screens/search/SearchScreen';

import { selectInstallationUrl } from '@/store/settings/settingsSelectors';
import { BottomTabBar } from './BottomTabBar';
import { settingsActions } from '@/store/settings/settingsActions';
import { selectChatwootVersion } from '@/store/settings/settingsSelectors';
import { checkServerSupport } from '@/utils/serverUtils';
import { inboxActions } from '@/store/inbox/inboxActions';
import actionCableConnector from '@/utils/actionCable';
import { setIsOnline } from '@/store/connection/connectionSlice';
import { setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import AnalyticsHelper from '@/utils/analyticsUtils';
import { clearAllDeliveredNotifications } from '@/utils/pushUtils';
import { initializePushNotifications } from '@/services/notifications/pushBootstrap';
import { customAttributeActions } from '@/store/custom-attribute/customAttributeActions';
import { clearSelection } from '@/store/conversation/conversationSelectedSlice';

import i18n from '@/i18n';

// Only the routes actually registered as tab screens; every other screen in
// the logged-in tree lives on the native stack below (TabBarExcludedScreenParamList)
// or in AuthStack. Login / ConfigInstallationURL / ForgotPassword / Search /
// Notifications were never tab screens — keeping them here disabled the
// name/params typechecking for Tab.Screen and navigate calls.
export type TabParamList = {
  Conversations: undefined;
  Settings: undefined;
};

const Tab = createBottomTabNavigator<TabParamList>();

export type TabBarExcludedScreenParamList = {
  Tab: undefined;
  ChatScreen: {
    conversationId: number;
    primaryActorId?: number;
    primaryActorType?: string;
    messageId?: number;
  };
  ContactDetails: { conversationId?: number; contactId?: number };
  Login: undefined;
  SearchScreen: undefined;
};
const Stack = createNativeStackNavigator<TabBarExcludedScreenParamList>();

const CustomTabBar = (props: BottomTabBarProps) => <BottomTabBar {...props} />;

const Tabs = () => {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectUser);
  const installationUrl = useAppSelector(selectInstallationUrl);
  const chatwootVersion = useAppSelector(selectChatwootVersion);
  const currentAccount = useAppSelector(selectCurrentUserAccount);
  const currentAccountRole = currentAccount?.role;
  const pubSubToken = useAppSelector(selectPubSubToken);
  const userId = useAppSelector(selectUserId);
  const accountId = useAppSelector(selectCurrentUserAccountId);
  const webSocketUrl = useAppSelector(selectWebSocketUrl);

  useEffect(() => {
    // Here is the place we are loading all the data for the app first time first time or user switches account
    dispatch(authActions.getProfile());
    dispatch(inboxActions.fetchInboxes());
    initActionCable();
    dispatch(setCurrentState('none'));
    dispatch(clearSelection());
    dispatch(customAttributeActions.index());
    initAnalytics();
    initSentry();
    initPushNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initAnalytics = useCallback(async () => {
    if (user) {
      AnalyticsHelper.identify(user);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initPushNotifications = useCallback(async () => {
    clearAllDeliveredNotifications();
    // Login/session-restore point: registers the device for push when the
    // UnifiedPush rollout flag is enabled (no-op otherwise).
    initializePushNotifications();
  }, []);

  // Memo of the last params the connector was initialized with: makes init
  // idempotent (no duplicate consumers when several effects race to init with
  // the same params) and lets the late-token effect below detect "the socket
  // is NOT already running with these params".
  const lastInitKeyRef = useRef<string | null>(null);

  // Logout (or a 401-forced logout) clears the pubSubToken: tear the socket down
  // so the signed-out session stops receiving server events. The memo is reset
  // too so logging back in (even with identical params) re-initializes.
  useEffect(() => {
    if (!pubSubToken) {
      lastInitKeyRef.current = null;
      actionCableConnector.disconnect();
    }
  }, [pubSubToken]);

  // The presence heartbeat is idle traffic while backgrounded: pause it when the
  // app leaves the foreground and restore it on return. The socket itself
  // reconnects through the Action Cable consumer's retry logic.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        actionCableConnector.resumePresence();
      } else if (state === 'background') {
        actionCableConnector.pausePresence();
      }
    });
    return () => subscription.remove();
  }, []);

  // Real device reachability (NetInfo), independent of the websocket state:
  // a socket can die without the lib noticing, so the offline banner needs a
  // network-level signal too. Event-based subscription only — no polling. The
  // listener fires with the current state on subscribe, so an offline-at-launch
  // session is covered; null isInternetReachable (still undetermined) counts as
  // online. Mounted only for a logged-in session, cleaned up on unmount.
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      // isInternetReachable null (still undetermined) counts as online.
      dispatch(setIsOnline(Boolean(state.isConnected) && state.isInternetReachable !== false));
    });
    return () => unsubscribe();
  }, [dispatch]);

  const initSentry = useCallback(async () => {
    // PII (email/name) is deliberately excluded: Sentry needs a correlation id,
    // not identity. The email lives in the Chatwoot DB and can be joined there.
    Sentry.setUser({
      id: user?.id,
      account_id: user?.account_id,
      role: user?.role,
      installation_url: installationUrl,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initActionCable = useCallback(async () => {
    if (!(pubSubToken && webSocketUrl && accountId && userId)) {
      return;
    }
    const initKey = JSON.stringify([pubSubToken, webSocketUrl, accountId, userId]);
    if (initKey === lastInitKeyRef.current) {
      return;
    }
    lastInitKeyRef.current = initKey;
    actionCableConnector.init({ pubSubToken, webSocketUrl, accountId, userId });
  }, [accountId, pubSubToken, userId, webSocketUrl]);

  // Late-token socket init: init only ran on mount and on account change; if any
  // of the four inputs was still missing at that instant (e.g. a late Keystore
  // restore repopulating the session after the tabs mounted), the socket was
  // silently never initialized — a logged-in session with no realtime. Re-run
  // the (idempotent) init on every change of any input; it is a no-op while
  // inputs are missing or already initialized with the same params.
  useEffect(() => {
    initActionCable();
  }, [initActionCable]);

  // Re-run the account-scoped bootstrap when the active account changes, e.g. after a
  // cross-account push switch while the tabs stay mounted (mount is handled above).
  const isInitialAccountMount = useRef(true);
  useEffect(() => {
    if (isInitialAccountMount.current) {
      isInitialAccountMount.current = false;
      return;
    }
    dispatch(inboxActions.fetchInboxes());
    dispatch(customAttributeActions.index());
    initActionCable();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  useEffect(() => {
    dispatch(settingsActions.getChatwootVersion({ installationUrl: installationUrl }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installationUrl]);

  const userPermissions = user ? getUserPermissions(user, user.account_id) : [];

  // Checking if user has conversation permission to show inbox and conversations tabs
  const hasConversationPermission = CONVERSATION_PERMISSIONS.some(permission =>
    userPermissions.includes(permission),
  );

  const checkAppVersion = useCallback(async () => {
    if (chatwootVersion) {
      checkServerSupport({
        installedVersion: chatwootVersion,
        userRole: currentAccountRole,
      });
    }
  }, [chatwootVersion, currentAccountRole]);

  useEffect(() => {
    checkAppVersion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Conversations is the default tab; users without conversation permission land on Settings.
  const initialRouteName = hasConversationPermission ? 'Conversations' : 'Settings';

  return (
    <Tab.Navigator tabBar={CustomTabBar} initialRouteName={initialRouteName}>
      {hasConversationPermission && (
        <Tab.Screen
          name="Conversations"
          options={{
            headerShown: false,
            tabBarAccessibilityLabel: i18n.t('A11Y.TABS_CONVERSATIONS'),
          }}
          component={ConversationStack}
        />
      )}
      <Tab.Screen
        name="Settings"
        options={{
          headerShown: false,
          tabBarAccessibilityLabel: i18n.t('A11Y.TABS_SETTINGS'),
        }}
        component={SettingsStack}
      />
    </Tab.Navigator>
  );
};

export const AppTabs = () => {
  const isLoggedIn = useAppSelector(selectLoggedIn);

  if (isLoggedIn) {
    return (
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Tab" component={Tabs} />
        <Stack.Screen
          options={{ animation: 'slide_from_right' }}
          name="ChatScreen"
          component={ChatScreen}
        />
        <Stack.Screen
          options={{
            presentation: Platform.OS === 'ios' ? 'formSheet' : 'modal',
            animation: 'slide_from_bottom',
          }}
          name="ContactDetails"
          component={ContactDetailsScreen}
        />
        <Stack.Screen
          options={{ headerShown: false, animation: 'slide_from_right' }}
          name="SearchScreen"
          component={SearchScreen}
        />
      </Stack.Navigator>
    );
  } else {
    return <AuthStack />;
  }
};
