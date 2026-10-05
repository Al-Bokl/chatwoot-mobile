import { createAsyncThunk } from '@reduxjs/toolkit';
import { AuthService, SessionLimitError } from './authService';
import type {
  LoginPayload,
  LoginResponse,
  ResetPasswordPayload,
  ResetPasswordResponse,
  AvailabilityPayload,
  ProfileResponse,
  ApiErrorResponse,
  SetActiveAccountPayload,
} from './authTypes';
import { handleApiError } from './authUtils';
import I18n from '@/i18n';

const createAuthThunk = <TResponse, TPayload>(
  type: string,
  handler: (payload: TPayload) => Promise<TResponse>,
  errorMessage?: string,
) => {
  return createAsyncThunk<TResponse, TPayload, { rejectValue: ApiErrorResponse }>(
    type,
    async (payload, { rejectWithValue }) => {
      try {
        return await handler(payload);
      } catch (error) {
        return rejectWithValue(handleApiError(error, errorMessage));
      }
    },
  );
};
export const authActions = {
  // A dedicated implementation instead of createAuthThunk: a 409 session-limit
  // rejection carries the tracked sessions (rendered by the login screen's
  // session-limit sheet) and must not raise the generic error toast.
  login: createAsyncThunk<LoginResponse, LoginPayload, { rejectValue: ApiErrorResponse }>(
    'auth/login',
    async (payload, { rejectWithValue }) => {
      try {
        return await AuthService.login(payload);
      } catch (error) {
        if (error instanceof SessionLimitError) {
          return rejectWithValue({
            success: false,
            errors: [],
            sessionLimitSessions: error.sessions,
          });
        }
        return rejectWithValue(handleApiError(error, I18n.t('ERRORS.AUTH')));
      }
    },
  ),

  getProfile: createAuthThunk<ProfileResponse, void>('auth/getProfile', () =>
    AuthService.getProfile(),
  ),

  resetPassword: createAuthThunk<ResetPasswordResponse, ResetPasswordPayload>(
    'auth/resetPassword',
    AuthService.resetPassword,
  ),

  updateAvailability: createAuthThunk<ProfileResponse, AvailabilityPayload>(
    'auth/updateAvailability',
    AuthService.updateAvailability,
  ),

  setActiveAccount: createAuthThunk<ProfileResponse, SetActiveAccountPayload>(
    'auth/setActiveAccount',
    AuthService.setActiveAccount,
  ),
};
