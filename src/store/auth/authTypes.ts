import type { User } from '@/types/User';

export interface AuthHeaders {
  'access-token': string;
  uid: string;
  client: string;
}
export interface LoginPayload {
  email: string;
  password: string;
  /**
   * 409 session-limit recovery (DeviseOverrides::SessionsController): end this
   * tracked session (user_sessions.id) before the retry, mirroring the web
   * login's `revoke_session_id` param.
   */
  revokeSessionId?: number;
  /** 409 session-limit recovery: end every active session before the retry. */
  revokeAllSessions?: boolean;
}

/**
 * One row of the backend's 409 session-limit body
 * (DeviseOverrides::SessionsController::PICKER_SESSION_FIELDS); the field names
 * intentionally mirror the API payload.
 */
export interface LimitedSession {
  id: number;
  browser_name: string | null;
  browser_version: string | null;
  device_name: string | null;
  platform_name: string | null;
  platform_version: string | null;
  ip_address: string | null;
  city: string | null;
  country: string | null;
  last_activity_at: string | null;
  created_at: string | null;
}
export interface LoginResponse {
  user: User;
  headers: AuthHeaders;
}

export interface LoginApiResponse {
  data?: User;
}
export interface ResetPasswordPayload {
  email: string;
}
export interface ResetPasswordResponse {
  message: string;
}

export interface AvailabilityPayload {
  profile: {
    availability: string;
    account_id: string;
  };
}

export interface ProfileResponse {
  user: User;
}

export interface ApiErrorResponse {
  success: boolean;
  errors: string[];
  /** Present when the login was rejected by the 409 session-limit guard. */
  sessionLimitSessions?: LimitedSession[];
}

export interface SetActiveAccountPayload {
  profile: {
    account_id: number;
  };
}
