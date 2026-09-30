import { configureStore, Middleware } from '@reduxjs/toolkit';

const mockDisconnect = jest.fn();
jest.mock('@/utils/actionCable', () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
    disconnect: () => mockDisconnect(),
    pausePresence: jest.fn(),
    resumePresence: jest.fn(),
  },
}));

// eslint-disable-next-line import/first
import { logoutMiddleware } from '../logoutMiddleware';

const buildStore = (extra: Middleware[] = []) =>
  configureStore({
    reducer: () => ({ ready: true }),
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
