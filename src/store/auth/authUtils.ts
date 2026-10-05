import { AxiosError } from 'axios';
import { showToast } from '@/utils/toastUtils';
import I18n from '@/i18n';
import type { ApiErrorResponse, LimitedSession } from './authTypes';

/**
 * Detects the backend's 409 session-limit body
 * (`{ sessions_limit_reached: true, sessions: [...] }`, rendered by
 * DeviseOverrides::SessionsController for browser-like user agents). Returns
 * the tracked sessions to offer for revocation, or null for anything else.
 */
export const getSessionLimitSessions = (
  responseStatus: number | undefined,
  responseData: unknown,
): LimitedSession[] | null => {
  if (responseStatus !== 409) {
    return null;
  }
  const data = responseData as { sessions_limit_reached?: boolean; sessions?: LimitedSession[] };
  if (!data?.sessions_limit_reached) {
    return null;
  }
  return Array.isArray(data.sessions) ? data.sessions : [];
};

export const handleApiError = (error: unknown, customErrorMsg?: string) => {
  const { response } = error as AxiosError<ApiErrorResponse>;

  // Handle specific error responses (401, 400, etc.)
  if (response?.status === 401 || response?.status === 400) {
    const { errors } = response.data;
    if (errors?.[0]) {
      showToast({ message: errors[0] });
      return { success: false, errors };
    }

    // If no errors array, check for error field
    const responseData = response.data as unknown as { error?: string };
    if (responseData?.error) {
      const errorMessage = responseData.error;
      showToast({ message: errorMessage });
      return { success: false, errors: [errorMessage] };
    }
  }

  const message = customErrorMsg || I18n.t('ERRORS.COMMON_ERROR');
  showToast({ message });
  return { success: false, errors: [message] };
};
