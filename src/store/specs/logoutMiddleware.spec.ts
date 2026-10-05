import { configureStore, Middleware } from '@reduxjs/toolkit';

const mockDisconnect = jest.fn();
const mockTeardown = jest.fn();
const mockRemovePendingLink = jest.fn((_key: string) => Promise.resolve());
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    removeItem: (key: string) => mockRemovePendingLink(key),
  },
}));
jest.mock('@/utils/actionCable', () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
    disconnect: () => mockDisconnect(),
    pausePresence: jest.fn(),
    resumePresence: jest.fn(),
  },
}));
jest.mock('@/services/notifications/pushBootstrap', () => ({
  __esModule: true,
  initializePushNotifications: jest.fn(),
  teardownPushNotifications: (context?: unknown) => mockTeardown(context),
}));
jest.mock('@/store/auth/authService', () => ({
  AuthService: {
    signOutWithCredentials: jest.fn().mockResolvedValue(undefined),
  },
}));

// eslint-disable-next-line import/first
import { logoutMiddleware } from '../logoutMiddleware';
// eslint-disable-next-line import/first
import { AuthService } from '@/store/auth/authService';

const mockSignOut = AuthService.signOutWithCredentials as jest.Mock;

const SESSION_STATE = {
  ready: true,
  auth: {
    headers: { 'access-token': 'tok', uid: 'user@example.com', client: 'cli' },
  },
  settings: { installationUrl: 'http://localhost:3001/' },
};

const buildStore = (extra: Middleware[] = []) =>
  configureStore({
    reducer: () => SESSION_STATE,
    middleware: getDefault => getDefault().concat(logoutMiddleware, ...extra),
  });

describe('logoutMiddleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('disconnects Action Cable exactly once on auth/logout', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/logout' });

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('clears the queued logged-out deep link on auth/logout', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/logout' });

    expect(mockRemovePendingLink).toHaveBeenCalledWith('PENDING_DEEP_LINK');
  });

  it('logout still completes when clearing the queued deep link rejects', () => {
    mockRemovePendingLink.mockRejectedValueOnce(new Error('storage down'));
    const store = buildStore();

    expect(() => store.dispatch({ type: 'auth/logout' })).not.toThrow();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('does not clear the queued deep link for unrelated actions', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/setCurrentUserAvailability', payload: {} } as never);

    expect(mockRemovePendingLink).not.toHaveBeenCalled();
  });

  it('snapshots auth credentials into push deregistration before the reducers clear them', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/logout' });

    expect(mockTeardown).toHaveBeenCalledWith({
      authHeaders: { 'access-token': 'tok', uid: 'user@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    });
  });

  it('revokes the server session with the snapshotted credentials on logout', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/logout' });

    expect(mockSignOut).toHaveBeenCalledWith({
      authHeaders: { 'access-token': 'tok', uid: 'user@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    });
  });

  it('logout still completes when the server revocation rejects', () => {
    mockSignOut.mockRejectedValueOnce(new Error('network down'));
    const store = buildStore();

    expect(() => store.dispatch({ type: 'auth/logout' })).not.toThrow();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('does not revoke the server session for unrelated actions', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/setCurrentUserAvailability', payload: {} } as never);

    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('disconnects when the 401 interceptor dispatches auth/logout (no payload)', () => {
    const store = buildStore();

    // The API interceptor dispatches the bare action object.
    store.dispatch({ type: 'auth/logout' } as never);

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('repeated logout dispatches each disconnect but stays idempotent (no-throw when idle)', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/logout' });
    store.dispatch({ type: 'auth/logout' });

    expect(mockDisconnect).toHaveBeenCalledTimes(2);
  });

  it('does not disconnect for unrelated actions', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/setCurrentUserAvailability', payload: {} } as never);
    store.dispatch({ type: 'conversations/fetchConversations/fulfilled' });

    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it('lets the action continue to the reducers (logout still resets state)', () => {
    let seen: unknown;
    const spy: Middleware = () => next => action => {
      if ((action as { type?: string }).type === 'auth/logout') {
        seen = action;
      }
      return next(action);
    };
    const store = buildStore([spy]);

    store.dispatch({ type: 'auth/logout' });

    expect(seen).toBeDefined();
  });
});
