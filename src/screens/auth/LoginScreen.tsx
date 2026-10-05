import React, { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Animated, Image, Pressable, ScrollView, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { EMAIL_REGEX } from '@/constants';
import { EyeIcon, EyeSlash } from '@/svg-icons';
import { tailwind } from '@/theme';
import { ScreenStatusBar } from '@/components-next/common';
import i18n from '@/i18n';
import { clearSessionLimit, resetAuth } from '@/store/auth/authSlice';
import { authActions } from '@/store/auth/authActions';
import { useAppDispatch, useAppSelector } from '@/hooks';

import { BottomSheetHeader, LanguageList, Button, Icon, TextField } from '@/components-next';
import { Sheet, type SheetRef } from '@/components-next/common/sheet/Sheet';
import {
  selectInstallationUrl,
  selectBaseUrl,
  selectLocale,
} from '@/store/settings/settingsSelectors';
import { selectIsLoggingIn, selectSessionLimitSessions } from '@/store/auth/authSelectors';
import { setLocale } from '@/store/settings/settingsSlice';
import { useRefsContext } from '@/context/RefsContext';
import { formatDate } from '@/utils/dateTimeUtils';
import type { LimitedSession } from '@/store/auth/authTypes';

type FormData = {
  email: string;
  password: string;
};

const sessionLabel = (session: LimitedSession) =>
  [session.browser_name, session.platform_name, session.device_name]
    .filter(part => part && part.toLowerCase() !== 'unknown')
    .join(' · ') || i18n.t('SESSION_LIMIT.UNKNOWN_DEVICE');

const sessionStartedAt = (session: LimitedSession) => {
  if (!session.created_at) {
    return null;
  }
  const createdSeconds = Math.floor(new Date(session.created_at).getTime() / 1000);
  return Number.isFinite(createdSeconds)
    ? `${i18n.t('SESSION_LIMIT.STARTED')} ${formatDate(createdSeconds)}`
    : null;
};

const LoginScreen = () => {
  const navigation = useNavigation();
  const [showPassword, setShowPassword] = useState(false);
  const {
    control,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<FormData>({
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const { languagesModalSheetRef } = useRefsContext();

  const dispatch = useAppDispatch();
  const isLoggingIn = useAppSelector(selectIsLoggingIn);
  const sessionLimitSessions = useAppSelector(selectSessionLimitSessions);

  const installationUrl = useAppSelector(selectInstallationUrl);
  const baseUrl = useAppSelector(selectBaseUrl);
  const activeLocale = useAppSelector(selectLocale);

  const sessionLimitSheetRef = useRef<SheetRef>(null);

  useEffect(() => {
    languagesModalSheetRef.current?.dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLocale]);

  useEffect(() => {
    dispatch(resetAuth());
    if (!installationUrl) {
      navigation.navigate('ConfigureURL' as never);
    }
  }, [installationUrl, navigation, dispatch]);

  useEffect(() => {
    if (sessionLimitSessions?.length) {
      sessionLimitSheetRef.current?.present();
    }
  }, [sessionLimitSessions]);

  const submitLogin = async (
    data: FormData,
    revokeParams?: { revokeSessionId?: number; revokeAllSessions?: boolean },
  ) => {
    const { email, password } = data;
    // Clear any existing auth state before login
    dispatch(resetAuth());

    try {
      // A fulfilled login stores the session in the auth slice, which swaps
      // the tree to the authenticated tabs.
      await dispatch(authActions.login({ email, password, ...revokeParams })).unwrap();
    } catch {
      // Login error is handled by Redux and displayed in the UI
    }
  };

  const onSubmit = (data: FormData) => submitLogin(data);

  const handleRevokeSession = (sessionId: number) => {
    const values = getValues();
    void submitLogin(values, { revokeSessionId: sessionId });
  };

  const handleRevokeAllSessions = () => {
    const values = getValues();
    void submitLogin(values, { revokeAllSessions: true });
  };

  const handleSessionLimitCancel = () => {
    sessionLimitSheetRef.current?.dismiss();
    dispatch(clearSessionLimit());
  };

  const openResetPassword = () => {
    navigation.navigate('ResetPassword' as never);
  };

  const openConfigInstallationURL = () => {
    navigation.navigate('ConfigureURL' as never);
  };

  const onChangeLanguage = (locale: string) => {
    dispatch(setLocale(locale));
  };

  return (
    <SafeAreaView edges={['top']} style={tailwind.style('flex-1 bg-white')}>
      <ScreenStatusBar />
      <View style={tailwind.style('flex-1 bg-white')}>
        <KeyboardAwareScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          bottomOffset={24}
          contentContainerStyle={tailwind.style('px-6 pt-24 pb-8')}>
          <View style={tailwind.style('flex-row items-center gap-4')}>
            <Image
              // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
              source={require('@/assets/images/logo.png')}
              style={tailwind.style('w-20 h-20')}
              resizeMode="contain"
            />
            <Animated.Text
              style={tailwind.style('flex-1 text-2xl text-gray-950 font-inter-semibold-20')}>
              {i18n.t('LOGIN.TITLE')}
            </Animated.Text>
          </View>
          <Animated.Text
            style={tailwind.style(
              'mt-4 font-inter-normal-20 leading-[18px] tracking-[0.32px] text-gray-900',
            )}>
            {i18n.t('LOGIN.DESCRIPTION', { baseUrl })}
          </Animated.Text>

          <Controller
            control={control}
            rules={{
              required: i18n.t('LOGIN.EMAIL_REQUIRED'),
              pattern: {
                value: EMAIL_REGEX,
                message: i18n.t('LOGIN.EMAIL_ERROR'),
              },
            }}
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                containerClassName="pt-2 gap-2"
                label={i18n.t('LOGIN.EMAIL')}
                error={errors.email?.message}
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
                placeholderTextColor={tailwind.color('text-gray-900')}
                keyboardType="email-address"
                autoCapitalize="none"
              />
            )}
            name="email"
          />

          <Controller
            control={control}
            rules={{
              required: i18n.t('LOGIN.PASSWORD_REQUIRED'),
              minLength: {
                value: 6,
                message: i18n.t('LOGIN.PASSWORD_ERROR'),
              },
            }}
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                containerClassName="pt-8 gap-2"
                label={i18n.t('LOGIN.PASSWORD')}
                error={errors.password?.message}
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
                placeholderTextColor={tailwind.color('text-gray-500')}
                secureTextEntry={!showPassword}
                rightAccessory={
                  <Pressable onPress={() => setShowPassword(!showPassword)}>
                    <Icon size={20} icon={showPassword ? <EyeIcon /> : <EyeSlash />} />
                  </Pressable>
                }
              />
            )}
            name="password"
          />

          <Pressable style={tailwind.style('pt-1 mb-8')} onPress={openResetPassword}>
            <Animated.Text style={tailwind.style('text-primary font-inter-medium-24 text-right')}>
              {i18n.t('LOGIN.FORGOT_PASSWORD')}
            </Animated.Text>
          </Pressable>

          <Button
            text={isLoggingIn ? i18n.t('LOGIN.LOGIN_LOADING') : i18n.t('LOGIN.LOGIN')}
            handlePress={handleSubmit(onSubmit)}
            disabled={isLoggingIn}
          />

          <Pressable
            style={tailwind.style('flex-row justify-center items-center mt-6')}
            onPress={openConfigInstallationURL}>
            <Animated.Text style={tailwind.style('text-sm text-gray-900')}>
              {i18n.t('LOGIN.CHANGE_URL')}
            </Animated.Text>
          </Pressable>
        </KeyboardAwareScrollView>
      </View>
      <Sheet ref={languagesModalSheetRef} detents={[0.7]} scrollable>
        <ScrollView showsVerticalScrollIndicator={false}>
          <BottomSheetHeader headerText={i18n.t('SETTINGS.SET_LANGUAGE')} />
          <LanguageList onChangeLanguage={onChangeLanguage} currentLanguage={activeLocale} />
        </ScrollView>
      </Sheet>
      <Sheet ref={sessionLimitSheetRef} detents={[0.85]} scrollable>
        <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
          <BottomSheetHeader headerText={i18n.t('SESSION_LIMIT.TITLE')} />
          <Animated.Text
            style={tailwind.style('px-6 pb-4 font-inter-normal-20 leading-[22px] text-gray-900')}>
            {i18n.t('SESSION_LIMIT.DESCRIPTION')}
          </Animated.Text>
          {sessionLimitSessions?.map(session => (
            <View
              key={session.id}
              style={tailwind.style(
                'flex-row items-center justify-between px-6 py-4 border-t border-blackA-A2',
              )}>
              <View style={tailwind.style('flex-1 mr-4 gap-1')}>
                <Animated.Text
                  numberOfLines={1}
                  style={tailwind.style('font-inter-medium-20 text-gray-950')}>
                  {sessionLabel(session)}
                </Animated.Text>
                {sessionStartedAt(session) ? (
                  <Animated.Text style={tailwind.style('font-inter-normal-16 text-gray-700')}>
                    {sessionStartedAt(session)}
                  </Animated.Text>
                ) : null}
              </View>
              <Pressable
                onPress={() => handleRevokeSession(session.id)}
                disabled={isLoggingIn}
                style={tailwind.style(
                  'rounded-lg border border-gray-300 px-4 py-2 active:bg-gray-100',
                  isLoggingIn && 'opacity-50',
                )}>
                <Animated.Text style={tailwind.style('font-inter-medium-16 text-gray-900')}>
                  {i18n.t('SESSION_LIMIT.END_THIS_SESSION')}
                </Animated.Text>
              </Pressable>
            </View>
          ))}
          <View style={tailwind.style('px-6 pt-6 pb-8 gap-3 border-t border-blackA-A2 mt-2')}>
            <Button
              text={i18n.t('SESSION_LIMIT.END_ALL_SESSIONS')}
              handlePress={handleRevokeAllSessions}
              disabled={isLoggingIn}
            />
            <Button
              text={i18n.t('SESSION_LIMIT.CANCEL')}
              handlePress={handleSessionLimitCancel}
              disabled={isLoggingIn}
              variant="secondary"
            />
          </View>
        </ScrollView>
      </Sheet>
    </SafeAreaView>
  );
};

export default LoginScreen;
