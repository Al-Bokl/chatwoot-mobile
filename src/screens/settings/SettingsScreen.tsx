import React, { useCallback, useEffect, useState } from 'react';
import { StatusBar, Text, Platform, Pressable, ScrollView } from 'react-native';
import Animated from 'react-native-reanimated';
// import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StackActions, useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import DeviceInfo from 'react-native-device-info';
import ChatWootWidget from '@chatwoot/react-native-widget';
import { useSelector } from 'react-redux';
import * as Application from 'expo-application';
import { Account, AvailabilityStatus, Theme } from '@/types';
import { switchAccount } from '@/utils/accountUtils';

import { RecentSearches } from '@/screens/search/utils/recentSearches';
import i18n from 'i18n';
import { HELP_URL } from '@/constants/url';
import { openURL } from '@/utils/urlUtils';
import { tailwind, statusBarStyle } from '@/theme';

import {
  BottomSheetHeader,
  Button,
  LanguageList,
  ThemeList,
  AvailabilityStatusList,
  NotificationPreferences,
  SwitchAccount,
  SettingsList,
} from '@/components-next';
import { Sheet } from '@/components-next/common/sheet/Sheet';
import { UserAvatar } from './components/UserAvatar';

import { LANGUAGES } from '@/constants';
import { useRefsContext } from '@/context';
import { ChatwootIcon, NotificationIcon, SwitchIcon, TranslateIcon } from '@/svg-icons';
import { GenericListType } from '@/types';

import { useHaptic, useTabBarHeight } from '@/utils';
import { SettingsHeader } from './SettingsHeader';
import { DebugActions } from './components/DebugActions';
import {
  selectCurrentUserAvailability,
  selectUser,
  selectAccounts,
  selectIsSuperAdmin,
} from '@/store/auth/authSelectors';
import { logout } from '@/store/auth/authSlice';
import { authActions } from '@/store/auth/authActions';
import {
  selectLocale,
  selectIsChatwootCloud,
  selectTheme,
} from '@/store/settings/settingsSelectors';
import { settingsActions } from '@/store/settings/settingsActions';
import { setLocale, setTheme } from '@/store/settings/settingsSlice';

import AnalyticsHelper from '@/utils/analyticsUtils';
import { PROFILE_EVENTS } from '@/constants/analyticsEvents';
import { getUserPermissions } from '@/utils/permissionUtils';
import { CONVERSATION_PERMISSIONS } from '@/constants/permissions';
import { useAppDispatch, useAppSelector } from '@/hooks';

const appName = Application.applicationName;
const appVersion = Application.nativeApplicationVersion;

const buildNumber = Application.nativeBuildVersion;
const appVersionDetails = buildNumber ? `${appVersion} (${buildNumber})` : appVersion;

const SettingsScreen = () => {
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const tabBarHeight = useTabBarHeight();
  const availabilityStatus =
    (useSelector(selectCurrentUserAvailability) as AvailabilityStatus) || 'offline';

  // const { bottom } = useSafeAreaInsets();

  const [showWidget, toggleWidget] = useState(false);
  const user = useSelector(selectUser);
  const {
    name,
    email,
    avatar_url: avatarUrl,
    identifier_hash: identifierHash,
    account_id: activeAccountId,
  } = user || {};

  // Refetch when the active account changes; notification settings are account-scoped.
  useEffect(() => {
    dispatch(settingsActions.getNotificationSettings());
  }, [dispatch, activeAccountId]);

  const userPermissions = getUserPermissions(user, activeAccountId ?? null);

  const hasConversationPermission = CONVERSATION_PERMISSIONS.some(permission =>
    userPermissions.includes(permission),
  );

  const userDetails = {
    identifier: email,
    name,
    avatar_url: avatarUrl,
    email,
    identifier_hash: identifierHash,
  };

  const customAttributes = {
    originatedFrom: 'mobile-app',
    appName,
    appVersion: appVersionDetails,
    deviceId: DeviceInfo.getDeviceId(),
    packageName: appName,
    operatingSystem: Platform.OS, // android/ios
  };

  const isChatwootCloud = useAppSelector(selectIsChatwootCloud);
  // The Support section is restricted to Super Admins.
  const isSuperAdminUser = useAppSelector(selectIsSuperAdmin);

  const chatwootInstance = isChatwootCloud ? `${appName} cloud` : `${appName} self-hosted`;

  const accounts = useSelector(selectAccounts) || [];

  const activeAccountName = accounts.length
    ? accounts.find((account: Account) => account.id === activeAccountId)?.name || ''
    : '';

  const enableAccountSwitch = accounts.length > 1;

  // The debug sheet exposes internal URLs — development builds and Super Admins only.
  const canShowDebugActions = __DEV__ || isSuperAdminUser;

  const activeLocale = useSelector(selectLocale);
  const activeTheme = useSelector(selectTheme);
  const {
    userAvailabilityStatusSheetRef,
    languagesModalSheetRef,
    themeModalSheetRef,
    notificationPreferencesSheetRef,
    switchAccountSheetRef,
    debugActionsSheetRef,
  } = useRefsContext();

  const hapticSelection = useHaptic();

  const openSheet = () => {
    hapticSelection?.();
    userAvailabilityStatusSheetRef.current?.present();
  };

  const changeAvailabilityStatus = (updatedStatus: string) => {
    AnalyticsHelper.track(PROFILE_EVENTS.TOGGLE_AVAILABILITY_STATUS, {
      from: availabilityStatus,
      to: updatedStatus,
    });
    const payload = { profile: { availability: updatedStatus, account_id: activeAccountId } };
    // TODO: Fix this later
    // @ts-expect-error TODO: Fix typing for dispatch
    dispatch(authActions.updateAvailability(payload));
  };

  const onChangeTheme = (theme: Theme) => {
    dispatch(setTheme(theme));
    themeModalSheetRef.current?.dismiss();
  };

  const onChangeLanguage = (locale: string) => {
    dispatch(setLocale(locale));
  };

  const changeAccount = (accountId: number) => {
    switchAccount(dispatch, accountId);
    navigation.dispatch(StackActions.replace('Tab'));
  };

  useEffect(() => {
    userAvailabilityStatusSheetRef.current?.dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availabilityStatus]);

  useEffect(() => {
    languagesModalSheetRef.current?.dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLocale]);

  const openHelpCenter = () => {
    openURL({ URL: HELP_URL });
  };

  // const openSystemSettings = () => {
  //   if (Platform.OS === 'ios') {
  //     Linking.openURL('app-settings:');
  //   } else {
  //     Linking.openSettings();
  //   }
  // };

  const onClickLogout = useCallback(async () => {
    await AsyncStorage.removeItem('cwCookie');
    await RecentSearches.clearAll();
    dispatch(logout());
  }, [dispatch]);

  const availabilityEntry: GenericListType = {
    hasChevron: true,
    title: i18n.t('SETTINGS.CHANGE_AVAILABILITY'),
    icon: <SwitchIcon />,
    subtitle: '',
    subtitleType: 'light',
    onPressListItem: () => openSheet(),
  };

  const switchAccountEntry: GenericListType = {
    hasChevron: enableAccountSwitch,
    title: i18n.t('SETTINGS.SWITCH_ACCOUNT'),
    icon: <SwitchIcon />,
    subtitle: activeAccountName,
    subtitleType: 'light',
    onPressListItem: () => {
      if (enableAccountSwitch) {
        switchAccountSheetRef.current?.present();
      }
    },
  };

  // "Set Availability" and "Switch Account" are visible to Super Admins only;
  // their sheets stay mounted but are presented only from these entries.
  const preferencesList: GenericListType[] = [
    ...(isSuperAdminUser ? [availabilityEntry] : []),
    {
      hasChevron: true,
      title: i18n.t('SETTINGS.NOTIFICATIONS'),
      icon: <NotificationIcon />,
      subtitle: '',
      subtitleType: 'light',
      disabled: !hasConversationPermission,
      onPressListItem: () => notificationPreferencesSheetRef.current?.present(),
      // onPressListItem: openSystemSettings,
    },
    {
      hasChevron: true,
      title: i18n.t('SETTINGS.CHANGE_LANGUAGE'),
      icon: <TranslateIcon />,
      subtitle: LANGUAGES[activeLocale as keyof typeof LANGUAGES],
      subtitleType: 'light',
      onPressListItem: () => languagesModalSheetRef.current?.present(),
    },
    {
      hasChevron: true,
      title: i18n.t('SETTINGS.CHANGE_THEME'),
      icon: <SwitchIcon />,
      subtitle: i18n.t(
        activeTheme === 'dark'
          ? 'SETTINGS.THEME_DARK'
          : activeTheme === 'light'
            ? 'SETTINGS.THEME_LIGHT'
            : 'SETTINGS.THEME_SYSTEM',
      ),
      subtitleType: 'light',
      onPressListItem: () => themeModalSheetRef.current?.present(),
    },
    ...(isSuperAdminUser ? [switchAccountEntry] : []),
  ];

  const supportList: GenericListType[] = [
    {
      hasChevron: true,
      title: i18n.t('SETTINGS.READ_DOCS'),
      icon: <SwitchIcon />,
      subtitle: '',
      subtitleType: 'light',
      onPressListItem: openHelpCenter,
    },
    {
      hasChevron: true,
      title: i18n.t('SETTINGS.CHAT_WITH_US'),
      icon: <ChatwootIcon />,
      subtitle: '',
      subtitleType: 'light',
      onPressListItem: () => toggleWidget(true),
    },
  ];

  return (
    <SafeAreaView style={tailwind.style('flex-1 bg-white font-inter-normal-20')}>
      <StatusBar
        translucent
        backgroundColor={tailwind.color('bg-white')}
        barStyle={statusBarStyle()}
      />
      <SettingsHeader />
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={tailwind.style(`pb-[${tabBarHeight - 1}px]`)}>
        <Animated.View style={tailwind.style('flex justify-center items-center pt-4 gap-4')}>
          <Animated.View>
            <UserAvatar src={avatarUrl} name={name} status={availabilityStatus} />
            <Animated.View
              style={tailwind.style(
                'absolute border-[2px] border-snow rounded-full -bottom-[2px] right-[10px]',
              )}></Animated.View>
          </Animated.View>
          <Animated.View style={tailwind.style('flex flex-col items-center gap-1')}>
            <Animated.Text style={tailwind.style('text-[22px] font-inter-580-24 text-gray-950')}>
              {name}
            </Animated.Text>
            <Animated.Text
              style={tailwind.style(
                'text-[15px] font-inter-420-20 leading-[17.25px] text-gray-900',
              )}>
              {email}
            </Animated.Text>
          </Animated.View>
        </Animated.View>
        <Animated.View style={tailwind.style('pt-6')}>
          <SettingsList sectionTitle={i18n.t('SETTINGS.PREFERENCES')} list={preferencesList} />
        </Animated.View>
        {isSuperAdminUser ? (
          <Animated.View style={tailwind.style('pt-6')}>
            <SettingsList sectionTitle={i18n.t('SETTINGS.SUPPORT')} list={supportList} />
          </Animated.View>
        ) : null}
        <Animated.View style={tailwind.style('pt-6 mx-4')}>
          <Button
            variant="secondary"
            text={i18n.t('SETTINGS.LOGOUT')}
            isDestructive
            handlePress={onClickLogout}
          />
        </Animated.View>
        <Pressable
          style={tailwind.style('p-4 items-center')}
          onLongPress={() => {
            if (canShowDebugActions) {
              debugActionsSheetRef.current?.present();
            }
          }}>
          <Text style={tailwind.style('text-sm text-gray-700 ')}>
            {`${chatwootInstance} ${appVersionDetails}`}
          </Text>
        </Pressable>
      </Animated.ScrollView>
      <Sheet ref={userAvailabilityStatusSheetRef} height={190}>
        <BottomSheetHeader headerText={i18n.t('SETTINGS.SET_AVAILABILITY')} />
        <AvailabilityStatusList
          changeAvailabilityStatus={changeAvailabilityStatus}
          availabilityStatus={availabilityStatus}
        />
      </Sheet>
      <Sheet ref={languagesModalSheetRef} detents={[0.7]} scrollable>
        <ScrollView showsVerticalScrollIndicator={false}>
          <BottomSheetHeader headerText={i18n.t('SETTINGS.SET_LANGUAGE')} />
          <LanguageList onChangeLanguage={onChangeLanguage} currentLanguage={activeLocale} />
        </ScrollView>
      </Sheet>
      <Sheet ref={themeModalSheetRef} detents={[0.4]}>
        <BottomSheetHeader headerText={i18n.t('SETTINGS.SET_THEME')} />
        <ThemeList onChangeTheme={onChangeTheme} currentTheme={activeTheme} />
      </Sheet>
      <Sheet ref={notificationPreferencesSheetRef} detents={[0.52]}>
        <BottomSheetHeader headerText={i18n.t('SETTINGS.NOTIFICATION_PREFERENCES')} />
        <NotificationPreferences />
      </Sheet>
      <Sheet ref={switchAccountSheetRef} detents={[0.5]}>
        <BottomSheetHeader headerText={i18n.t('SETTINGS.SWITCH_ACCOUNT')} />
        <SwitchAccount
          currentAccountId={activeAccountId}
          changeAccount={changeAccount}
          accounts={accounts}
        />
      </Sheet>
      {canShowDebugActions ? (
        <Sheet ref={debugActionsSheetRef} detents={[0.36]}>
          <BottomSheetHeader headerText={i18n.t('SETTINGS.DEBUG_ACTIONS')} />
          <DebugActions />
        </Sheet>
      ) : null}
      {!!process.env.EXPO_PUBLIC_ALBOKL_WEBSITE_TOKEN &&
        !!process.env.EXPO_PUBLIC_ALBOKL_BASE_URL &&
        !!showWidget && (
          <ChatWootWidget
            websiteToken={process.env.EXPO_PUBLIC_ALBOKL_WEBSITE_TOKEN}
            locale={i18n.locale?.startsWith('ar') ? 'ar' : 'en'}
            baseUrl={process.env.EXPO_PUBLIC_ALBOKL_BASE_URL}
            closeModal={() => toggleWidget(false)}
            isModalVisible={showWidget}
            user={userDetails}
            customAttributes={customAttributes}
          />
        )}
    </SafeAreaView>
  );
};

export default SettingsScreen;
