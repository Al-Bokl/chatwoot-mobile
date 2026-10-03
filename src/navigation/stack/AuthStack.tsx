import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import ConfigInstallationURL from '@/screens/auth/ConfigURLScreen';
import Login from '@/screens/auth/LoginScreen';
import ForgotPassword from '@/screens/auth/ForgotPassword';
import MFAScreen from '@/screens/auth/MFAScreen';

import i18n from '@/i18n';
import { tailwind } from '@/theme';

export type AuthStackParamList = {
  Login: undefined;
  ResetPassword: undefined;
  ConfigureURL: undefined;
  MFAScreen: undefined;
};

const Stack = createNativeStackNavigator<AuthStackParamList>();

export const AuthStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName="Login">
      <Stack.Screen
        options={{
          headerShown: false,
        }}
        name="Login"
        component={Login}
      />
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackTitle: i18n.t('A11Y.BACK'),
          headerBackVisible: true,
          headerShadowVisible: false,
          title: '',
        }}
        name="ResetPassword"
        component={ForgotPassword}
      />
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackTitle: i18n.t('A11Y.BACK'),
          headerBackVisible: true,
          headerShadowVisible: false,
          title: '',
          // Native headers follow the OS appearance, not the app palette — pin
          // them to the active theme tokens so the header tracks dark mode.
          headerStyle: { backgroundColor: tailwind.color('bg-white') as string },
          headerTintColor: tailwind.color('text-gray-950') as string,
        }}
        name="ConfigureURL"
        component={ConfigInstallationURL}
      />
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackTitle: i18n.t('A11Y.BACK'),
          headerBackVisible: true,
          headerShadowVisible: false,
          title: '',
        }}
        name="MFAScreen"
        component={MFAScreen}
      />
    </Stack.Navigator>
  );
};
