import axios from 'axios';

/**
 * True when a request failed before any server response was received — offline
 * device, DNS/TLS failure, timeout, or a client-side cancellation.
 *
 * These carry no server-side detail to act on and their volume tracks device
 * connectivity rather than app defects, so they are excluded from error reporting.
 */
export const isTransportError = (error: unknown): boolean =>
  axios.isCancel(error) || (axios.isAxiosError(error) && !error.response);

/**
 * HTTP statuses the app has no fix for: an expired session, which the response
 * interceptor turns into a logout, and server-side failures, which the user
 * already sees as an error toast.
 */
const isExpectedHttpError = (error: unknown): boolean => {
  if (!axios.isAxiosError(error)) {
    return false;
  }
  const status = error.response?.status;
  return status === 401 || (!!status && status >= 500);
};

/**
 * True when an error tracks the device, the network, or the server rather than
 * an app defect. Used by `beforeSend` to keep such errors out of reporting.
 */
export const isUnreportableError = (error: unknown): boolean =>
  isTransportError(error) || isExpectedHttpError(error);
