import axios from 'axios';

import { apiService } from '@/services/APIService';
import { getSessionLimitSessions } from './authUtils';
import type {
  LoginPayload,
  LoginResponse,
  LoginApiResponse,
  LimitedSession,
  ResetPasswordPayload,
  ResetPasswordResponse,
  AvailabilityPayload,
  ProfileResponse,
  SetActiveAccountPayload,
} from './authTypes';

/**
 * Raised when the backend answers the login with 409 (session limit reached).
 * Carries the tracked sessions the user can revoke, mirroring the web login's
 * SessionLimitOverlay flow (retry with revoke_session_id/revoke_all_sessions).
 */
export class SessionLimitError extends Error {
  sessions: LimitedSession[];

  constructor(sessions: LimitedSession[]) {
    super('SESSION_LIMIT_REACHED');
    this.name = 'SessionLimitError';
    this.sessions = sessions;
  }
}

export class AuthService {
  static async login(credentials: LoginPayload): Promise<LoginResponse> {
    let response;
    try {
      response = await apiService.post<LoginApiResponse>('auth/sign_in', credentials);
    } catch (error) {
      const { response: errorResponse } = error as {
        response?: { status: number; data: unknown };
      };
      const sessions = getSessionLimitSessions(errorResponse?.status, errorResponse?.data);
      if (sessions) {
        throw new SessionLimitError(sessions);
      }
      throw error;
    }

    // Regular login response
    return {
      user: response.data.data,
      headers: {
        'access-token': response.headers['access-token'],
        uid: response.headers.uid,
        client: response.headers.client,
      },
    } as LoginResponse;
  }

  static async getProfile(): Promise<ProfileResponse> {
    const response = await apiService.get<ProfileResponse>('profile');
    return response.data;
  }
  static async resetPassword(payload: ResetPasswordPayload): Promise<ResetPasswordResponse> {
    const response = await apiService.post<ResetPasswordResponse>('auth/password', payload);
    return response.data;
  }
  static async updateAvailability(payload: AvailabilityPayload): Promise<ProfileResponse> {
    const response = await apiService.post<ProfileResponse>('profile/availability', payload);
    return response.data;
  }

  static async setActiveAccount(payload: SetActiveAccountPayload): Promise<ProfileResponse> {
    const response = await apiService.put<ProfileResponse>('profile/set_active_account', payload);
    return response.data;
  }

  /**
   * Server-side token revocation for the logout paths (`DELETE auth/sign_out`,
   * mounted at /auth, not under api/v1). The request is sent directly with
   * snapshotted credentials — the same reasoning as push deregistration: the
   * authenticated interceptor reads headers from the store, which the logout
   * reducers clear. Callers treat this as best-effort (fire-and-forget with a
   * catch): a network failure must never block logout, and the token expires
   * on its own.
   */
  static async signOutWithCredentials(context: {
    authHeaders: Record<string, string> | null;
    installationUrl: string | null;
  }): Promise<void> {
    const { authHeaders, installationUrl } = context;
    if (!authHeaders?.['access-token'] || !authHeaders.uid || !authHeaders.client) {
      return;
    }
    await axios.delete(`${installationUrl}auth/sign_out`, {
      headers: {
        'access-token': authHeaders['access-token'],
        uid: authHeaders.uid,
        client: authHeaders.client,
      },
    });
  }
}
