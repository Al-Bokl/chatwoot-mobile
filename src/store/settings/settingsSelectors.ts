import { createSelector } from '@reduxjs/toolkit';
import { RootState } from '@/store';
import { isRTLLocale } from '@/utils/rtlUtils';

export const selectSettings = (state: RootState) => state.settings;

export const selectInstallationUrl = createSelector(
  selectSettings,
  settings => settings.installationUrl,
);

export const selectLocale = createSelector(selectSettings, settings => settings.localeValue);

export const selectIsRTL = createSelector(selectLocale, locale => isRTLLocale(locale));

export const selectIsLocaleSet = createSelector(
  selectSettings,
  settings => settings.uiFlags.isLocaleSet,
);

export const selectBaseUrl = createSelector(selectSettings, settings => settings.baseUrl);

export const selectNotificationSettings = createSelector(
  selectSettings,
  settings => settings.notificationSettings,
);

export const selectWebSocketUrl = createSelector(selectSettings, settings => settings.webSocketUrl);

export const selectTheme = createSelector(selectSettings, settings => settings.theme);

export const selectChatwootVersion = createSelector(selectSettings, settings => settings.version);
