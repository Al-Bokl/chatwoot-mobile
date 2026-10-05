import { showToast } from '@/utils/toastUtils';
import I18n from '@/i18n';
import { URL_TYPE } from '@/constants/url';

export const handleApiError = (error: unknown, customErrorMsg?: string) => {
  const errorMessage = error instanceof Error ? error.message : I18n.t('CONFIGURE_URL.ERROR');
  showToast({ message: errorMessage });
  return errorMessage;
};

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * The host of a Chatwoot installation, including a port when one is given.
 *
 * The field takes a bare host, but a paste can carry a scheme, a path, a
 * trailing slash or surrounding whitespace. Parsing as a URL normalizes all of
 * them; input without a scheme gets one so it parses as a host rather than a
 * path. Input carrying a scheme it cannot be parsed with holds no host and
 * resolves to an empty string; anything else is returned trimmed, for
 * `checkValidUrl` to reject.
 */
export const extractDomain = ({ url }: { url: string }) => {
  const trimmedUrl = url.trim();
  const hasScheme = SCHEME.test(trimmedUrl);

  // The URL parser strips tabs and line breaks out of its input, which joins the
  // text around them into a host that was never entered. Such a value is returned
  // unparsed, for `checkValidUrl` to reject.
  if (/\s/.test(trimmedUrl)) {
    return trimmedUrl;
  }

  try {
    const { host } = new URL(hasScheme ? trimmedUrl : `${URL_TYPE}${trimmedUrl}`);
    return host;
  } catch {
    return hasScheme ? '' : trimmedUrl;
  }
};

const PLAIN_HTTP = /^http:\/\//i;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/i;

/**
 * Whether a configured value points at a locally served backend. Its scheme is
 * significant: HTTPS is the implied default for every other value, but a plain
 * HTTP host has to stay explicit or it is requested over a scheme it does not
 * serve. Loopback hosts (localhost, 127.0.0.1, 10.0.2.2) default to plain HTTP
 * even when entered without a scheme.
 */
export const isPlainHttpUrl = (url: string) => {
  const trimmed = url.trim();
  return PLAIN_HTTP.test(trimmed) || LOCAL_HOST.test(trimmed);
};

/**
 * The Action Cable endpoint for a host. Always derived from the extracted host,
 * since a scheme left in the value produces an endpoint that never connects.
 *
 * `secure` defaults to true, which is what a persisted host (always configured
 * over HTTPS) needs; a host served over plain HTTP needs the matching `ws://`
 * endpoint or the connection is refused.
 */
export const buildWebSocketUrl = (host: string, { secure = true }: { secure?: boolean } = {}) =>
  `${secure ? 'wss' : 'ws'}://${host}/cable`;

/**
 * Every URL the app derives from a configured installation value, in one place.
 *
 * The scheme has to be read off the raw value before `extractDomain` drops it:
 * a value configured with `http://` is a locally served backend, and both its
 * API and its Action Cable endpoint have to stay on the plain scheme.
 */
export const buildInstallationUrls = (url: string) => {
  const host = extractDomain({ url });
  const secure = !isPlainHttpUrl(url);

  return {
    host,
    installationUrl: `${secure ? URL_TYPE : 'http://'}${host}/`,
    webSocketUrl: buildWebSocketUrl(host, { secure }),
  };
};

/**
 * Replaces a persisted websocket URL that disagrees with the stored host, which
 * cannot connect. `settings` survives logout, so such a value would otherwise
 * persist for the lifetime of the install.
 *
 * An endpoint that already points at the host with either scheme is left alone:
 * `ws://` is what a locally served (`http://`) backend legitimately holds, and
 * this repair runs on every rehydration — forcing the secure variant here would
 * break a plain-HTTP install on its second launch.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const repairPersistedWebSocketUrl = (state: any) => {
  const { baseUrl, webSocketUrl } = state?.settings ?? {};
  if (!baseUrl) {
    return state;
  }

  const matchesHost =
    webSocketUrl === buildWebSocketUrl(baseUrl, { secure: true }) ||
    webSocketUrl === buildWebSocketUrl(baseUrl, { secure: false });
  if (matchesHost) {
    return state;
  }

  return {
    ...state,
    settings: {
      ...state.settings,
      // Scheme follows the installation URL: a plain-HTTP (local dev) backend
      // needs ws://, an HTTPS install needs wss://.
      webSocketUrl: buildWebSocketUrl(baseUrl, {
        secure: state.settings.installationUrl
          ? !isPlainHttpUrl(state.settings.installationUrl)
          : true,
      }),
    },
  };
};

/**
 * Development modes: when EXPO_PUBLIC_ALBOKL_BASE_URL is set (.env.development
 * / .env.prd), the mode's backend always wins over whatever a previous session
 * persisted — otherwise a reinstall on a device used against another
 * installation would keep silently talking to the old one. Auth headers from
 * the previous backend become stale and the normal 401 handling logs that
 * session out.
 *
 * The URL is derived through `buildInstallationUrls` so the scheme of the
 * configured value is preserved, which is what lets a locally served backend
 * (`http://…`) be reachable at all.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const applyEnvBackendUrl = (state: any) => {
  const envUrl = process.env.EXPO_PUBLIC_ALBOKL_BASE_URL;
  if (!envUrl || !state?.settings) {
    return state;
  }

  const { host, installationUrl, webSocketUrl } = buildInstallationUrls(envUrl);
  if (state.settings.installationUrl === installationUrl) {
    return state;
  }

  return {
    ...state,
    settings: {
      ...state.settings,
      installationUrl,
      baseUrl: host,
      webSocketUrl,
    },
  };
};

/**
 * Takes an absolute URL. Whitespace is rejected on its own, since the URL
 * constructor accepts more than the platform's networking stack does.
 */
export const checkValidUrl = ({ url }: { url: string }): boolean => {
  if (!url || /\s/.test(url)) {
    return false;
  }
  try {
    return Boolean(new URL(url));
  } catch {
    return false;
  }
};
