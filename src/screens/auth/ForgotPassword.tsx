import React, { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Animated, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Icon, TextField } from '@/components-next';
import { EMAIL_REGEX } from '@/constants';
import { KeyRoundIcon } from '@/svg-icons';
import { tailwind } from '@/theme';
import { ScreenStatusBar } from '@/components-next/common';
import { authActions } from '@/store/auth/authActions';
import { useAppDispatch } from '@/hooks';
import { resetAuth } from '@/store/auth/authSlice';
import AnalyticsHelper from '@/utils/analyticsUtils';
import { ACCOUNT_EVENTS } from '@/constants/analyticsEvents';
import i18n from '@/i18n';

type FormData = {
  email: string;
  password: string;
};

const ForgotPassword = () => {
  const dispatch = useAppDispatch();
  // Local pending/success state — the auth slice intentionally carries no
  // reset-password status, so the screen tracks it around the thunk promise.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    dispatch(resetAuth());
  }, [dispatch]);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>();

  const onSubmit = async (data: FormData) => {
    const { email } = data;
    setIsSubmitting(true);
    setSuccessMessage('');
    AnalyticsHelper.track(ACCOUNT_EVENTS.FORGOT_PASSWORD);
    try {
      await dispatch(authActions.resetPassword({ email })).unwrap();
      setSuccessMessage(i18n.t('FORGOT_PASSWORD.SUCCESS_MESSAGE'));
    } catch {
      // Rejections are already surfaced by the thunk's error handler
      // (handleApiError toasts the server error or a generic message).
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={tailwind.style('flex-1 bg-white')}>
      <ScreenStatusBar />
      <View style={tailwind.style('flex-1 bg-white')}>
        <Animated.ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={tailwind.style('px-6 pt-16')}>
          <Icon icon={<KeyRoundIcon />} size={40} />
          <View style={tailwind.style('pt-6 gap-4')}>
            <Animated.Text style={tailwind.style('text-2xl text-gray-950 font-inter-semibold-20')}>
              {i18n.t('FORGOT_PASSWORD.TITLE')}
            </Animated.Text>
            <Animated.Text
              style={tailwind.style(
                'font-inter-normal-20 leading-[18px] tracking-[0.32px] text-gray-900',
              )}>
              {i18n.t('FORGOT_PASSWORD.SUB_TITLE')}
            </Animated.Text>
          </View>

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
                containerClassName="pt-8 mb-8 gap-2"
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

          <Button
            text={i18n.t(isSubmitting ? 'FORGOT_PASSWORD.RESETTING' : 'FORGOT_PASSWORD.RESET_HERE')}
            handlePress={handleSubmit(onSubmit)}
            disabled={isSubmitting}
          />
          {successMessage ? (
            <Animated.Text style={tailwind.style('pt-4 text-center text-sm text-green-800')}>
              {successMessage}
            </Animated.Text>
          ) : null}
        </Animated.ScrollView>
      </View>
    </SafeAreaView>
  );
};

export default ForgotPassword;
