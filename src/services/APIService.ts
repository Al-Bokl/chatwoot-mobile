import axios, {
  AxiosRequestConfig,
  AxiosResponse,
  AxiosError,
  InternalAxiosRequestConfig,
} from 'axios';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { getStore } from '@/store/storeAccessor';
import I18n from '@/i18n';
import { showToast } from '@/utils/toastUtils';

const nonAccountRoutes = [
  'profile',
  'profile/availability',
  'notification_subscriptions',
  'profile/set_active_account',
];

// True when a request was made for an account other than the one now active (e.g. it was
// in flight when the user switched accounts), so its response/error should be ignored.
// When no account is active (logged out), account-scoped responses are dropped too, so
// in-flight requests can't repopulate the freshly reset store.
const isForPreviousAccount = (url?: string): boolean => {
  const requestedAccountId = url?.match(/accounts\/(\d+)\//)?.[1];
  const activeAccountId = getStore().getState().auth.user?.account_id;
  if (!activeAccountId) {
    return Boolean(requestedAccountId);
  }
  return Boolean(requestedAccountId && Number(requestedAccountId) !== Number(activeAccountId));
};

// Routes that can legitimately answer 401 during authentication (wrong
// password). A 401 from these must NOT trigger the global session-expiry
// logout: that reset clears the offline cache on a simple wrong password.
const UNAUTHENTICATED_ROUTES = ['auth/sign_in'];

const isUnauthenticatedRoute = (url?: string): boolean =>
  Boolean(url && UNAUTHENTICATED_ROUTES.some(route => url.includes(route)));

const CLIENT_NAME = 'Albokl Chat Mobile';
const CLIENT_VERSION = Constants.expoConfig?.version ?? 'unknown';

// H15: without a timeout a hung request stayed pending forever (spinning
// ChatScreen, a send stuck in "progress"). 20s bounds every regular API call.
const DEFAULT_REQUEST_TIMEOUT_MS = 20000;
// Multipart uploads are exempt from the short default: a 40MB attachment on a
// slow uplink (~3 Mbps) needs ~110s. timeout: 0 would disable the cap entirely
// and reintroduce the indefinite hang for a silently-stalled upload, so a
// bounded 120s is used instead — slow-but-progressing transfers survive and a
// dead one fails into the normal retryable error path.
const MULTIPART_UPLOAD_TIMEOUT_MS = 120000;

// A multipart body can arrive as a FormData instance (RN FormData uploads) or
// as an explicit multipart content-type header (the sendMessage Android path).
const isMultipartRequest = (config: AxiosRequestConfig): boolean => {
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    return true;
  }
  const contentType = config.headers?.['Content-Type'] ?? config.headers?.['content-type'];
  return Boolean(
    typeof contentType === 'string' && contentType.toLowerCase().includes('multipart/form-data'),
  );
};

let sessionExpiredNoticeAt = 0;

function deviceHeaders(): Record<string, string> {
  const platform = Platform.OS;
  const osVersion = String(Device.osVersion ?? Platform.Version);
  const model = Device.modelName ?? 'Unknown';
  return {
    'X-Chatwoot-Client-Name': CLIENT_NAME,
    'X-Chatwoot-Client-Version': CLIENT_VERSION,
    'X-Chatwoot-Platform': platform,
    'X-Chatwoot-Platform-Version': osVersion,
    'X-Chatwoot-Device-Model': model,
    'User-Agent': `${CLIENT_NAME}/${CLIENT_VERSION} (${platform} ${osVersion}; ${model})`,
  };
}

class APIService {
  private static instance: APIService;
  // Instance-level default: axios merges request config over this, so every
  // request carries a timeout unless the caller passes their own (axios's own
  // default is 0 = no timeout, which is exactly the hang being fixed).
  private api = axios.create({ timeout: DEFAULT_REQUEST_TIMEOUT_MS });

  private constructor() {
    Object.assign(this.api.defaults.headers.common, deviceHeaders());
    this.setupInterceptors();
  }

  public static getInstance(): APIService {
    if (!APIService.instance) {
      APIService.instance = new APIService();
    }
    return APIService.instance;
  }

  private getHeaders() {
    const store = getStore();
    const state = store.getState();
    const headers = state.auth.headers;
    if (!headers) return {};

    return {
      'access-token': headers['access-token'],
      uid: headers.uid,
      client: headers.client,
    };
  }

  private setupInterceptors() {
    this.api.interceptors.request.use(
      async (config: AxiosRequestConfig): Promise<InternalAxiosRequestConfig> => {
        const headers = this.getHeaders();
        const store = getStore();
        const state = store.getState();
        config.baseURL = state.settings?.installationUrl;
        const accountId = state.auth.user?.account_id;
        if (accountId && config.url && !nonAccountRoutes.includes(config.url)) {
          config.url = `api/v1/accounts/${accountId}/${config.url}`;
        } else if (nonAccountRoutes.includes(config.url || '')) {
          config.url = `api/v1/${config.url}`;
        }
        // Multipart uploads get the extended cap. A caller-provided timeout is
        // respected: the merged config carries DEFAULT_REQUEST_TIMEOUT_MS when
        // the caller didn't set one, so only that sentinel value is overridden.
        if (
          isMultipartRequest(config) &&
          (config.timeout == null || config.timeout === DEFAULT_REQUEST_TIMEOUT_MS)
        ) {
          config.timeout = MULTIPART_UPLOAD_TIMEOUT_MS;
        }
        return {
          ...config,
          headers: {
            ...config.headers,
            ...headers,
          },
        } as InternalAxiosRequestConfig;
      },
      (error: AxiosError) => Promise.reject(error),
    );

    this.api.interceptors.response.use(
      (response: AxiosResponse) => {
        // Drop responses for a previous account so stale data can't repopulate the UI.
        if (isForPreviousAccount(response.config.url)) {
          return Promise.reject(
            new axios.CanceledError('Ignoring response for a previous account'),
          );
        }
        // devise_token_auth may rotate the auth headers on any response; capture the
        // newest set so the session survives servers that enable per-request rotation.
        const rotatedHeaders = {
          'access-token': response.headers?.['access-token'],
          client: response.headers?.client,
          uid: response.headers?.uid,
        };
        if (rotatedHeaders['access-token'] && rotatedHeaders.client && rotatedHeaders.uid) {
          getStore().dispatch({ type: 'auth/setHeaders', payload: rotatedHeaders });
        }
        return response;
      },
      async (error: AxiosError) => {
        if (axios.isCancel(error)) {
          return Promise.reject(error);
        }
        // Ignore errors for a previous account before global handling (avoids a stale 401
        // logging out or a stale error toast for the account just switched away from).
        if (isForPreviousAccount(error.config?.url)) {
          return Promise.reject(new axios.CanceledError('Ignoring error for a previous account'));
        }
        if (error.response?.status === 401 && !isUnauthenticatedRoute(error.config?.url)) {
          const store = getStore();
          // Already logged out: a burst of parallel 401s must not re-run the full
          // store reset and push/cable teardown once per request.
          if (!store.getState().auth.user) {
            return Promise.reject(error);
          }
          // One localized message per burst: several parallel bootstrap
          // requests can 401 together on a stale session.
          if (!sessionExpiredNoticeAt || Date.now() - sessionExpiredNoticeAt > 3000) {
            sessionExpiredNoticeAt = Date.now();
            showToast({ message: I18n.t('ERRORS.SESSION_EXPIRED') });
          }
          store.dispatch({ type: 'auth/logout' });
        } else if (error.response?.status !== 401) {
          showToast({ message: I18n.t('ERRORS.COMMON_ERROR') });
        }
        return Promise.reject(error);
      },
    );
  }

  public async get<T>(url: string, config?: AxiosRequestConfig) {
    return this.api.get<T>(url, config);
  }
  public async post<T, D = unknown>(url: string, data?: D, config?: AxiosRequestConfig) {
    return this.api.post<T>(url, data, config);
  }

  public async put<T, D = unknown>(url: string, data?: D, config?: AxiosRequestConfig) {
    return this.api.put<T>(url, data, config);
  }

  public async delete<T>(url: string, config?: AxiosRequestConfig) {
    return this.api.delete<T>(url, config);
  }
}

export const apiService = APIService.getInstance();
