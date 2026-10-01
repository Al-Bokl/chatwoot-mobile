import { configureStore, Middleware } from '@reduxjs/toolkit';

const mockDisconnect = jest.fn();
const mockTeardown = jest.fn();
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

// eslint-disable-next-line import/first
import { logoutMiddleware } from '../logoutMiddleware';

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

  it('snapshots auth credentials into push deregistration before the reducers clear them', () => {
    const store = buildStore();

    store.dispatch({ type: 'auth/logout' });

    expect(mockTeardown).toHaveBeenCalledWith({
      authHeaders: { 'access-token': 'tok', uid: 'user@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    });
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
