import * as SecureStore from 'expo-secure-store';

const eventListeners: ((event: Record<string, unknown>) => void)[] = [];

jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
}));

jest.mock('@sentry/react-native', () => ({
  addBreadcrumb: jest.fn(),
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

jest.mock('@/store/storeAccessor', () => ({
  getStore: () => ({ getState: () => ({ auth: { user: { id: 1 } } }) }),
}));

jest.mock('@/utils/deviceIdentity', () => ({
  getOrCreateDeviceId: jest.fn(async () => 'dev-1'),
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
}));

jest.mock('expo-unified-push', () => ({
  __esModule: true,
  default: {
    getDistributors: jest.fn(() => []),
    getSavedDistributor: jest.fn(() => null),
    saveDistributor: jest.fn(),
    registerDevice: jest.fn(async () => undefined),
    unregisterDevice: jest.fn(),
  },
  checkPermissions: jest.fn(async () => true),
  requestPermissions: jest.fn(async () => 'granted'),
  subscribeDistributorMessages: jest.fn((listener: (event: Record<string, unknown>) => void) => {
    eventListeners.push(listener);
    return () => {
      const index = eventListeners.indexOf(listener);
      if (index >= 0) {
        eventListeners.splice(index, 1);
      }
    };
  }),
}));

jest.mock('../NotificationRegistrationService', () => ({
  notificationRegistrationService: {
    setProvider: jest.fn(),
    isAcquiringRegistration: jest.fn(() => false),
    syncRegistration: jest.fn(async () => undefined),
    registerDevice: jest.fn(async () => null),
    unregisterDevice: jest.fn(async () => undefined),
    unregisterDeviceWithCredentials: jest.fn(async () => undefined),
  },
}));

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * pushBootstrap reads the rollout gate at import time, so every test loads a
 * fresh module registry with the desired env in place.
 */
const loadBootstrap = () => {
  jest.resetModules();
  eventListeners.length = 0;
  /* eslint-disable @typescript-eslint/no-require-imports -- lazy requires are
     deliberate: jest.resetModules() only works with require()-loaded modules. */
  const pushBootstrap = require('../pushBootstrap');
  const {
    notificationRegistrationService: service,
  } = require('../NotificationRegistrationService');
  const expoUnifiedPush = require('expo-unified-push');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { pushBootstrap, service, expoUnifiedPush };
};

const registeredEvent = {
  action: 'registered',
  data: {
    url: 'https://ntfy.sh/topic/rotated',
    pubKey: 'pk',
    auth: 'au',
    instance: 'default',
  },
};

describe('pushBootstrap', () => {
  const originalEnv = process.env.EXPO_PUBLIC_UNIFIEDPUSH_ENABLED;

  beforeEach(() => {
    jest.clearAllMocks();
    eventListeners.length = 0;
    process.env.EXPO_PUBLIC_UNIFIEDPUSH_ENABLED = 'true';
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(null);
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.EXPO_PUBLIC_UNIFIEDPUSH_ENABLED;
    } else {
      process.env.EXPO_PUBLIC_UNIFIEDPUSH_ENABLED = originalEnv;
    }
  });

  it('synces rotated endpoints from `registered` events while signed in', async () => {
    const { pushBootstrap, service } = loadBootstrap();
    pushBootstrap.initializePushNotifications();
    await flush();

    eventListeners.forEach(listener => listener(registeredEvent));
    await flush();

    expect(service.syncRegistration).toHaveBeenCalledTimes(1);
    expect(service.syncRegistration).toHaveBeenCalledWith(
      {
        providerId: 'unifiedpush',
        subscriptionType: 'unifiedpush',
        subscriptionAttributes: {
          endpoint: 'https://ntfy.sh/topic/rotated',
          p256dh: 'pk',
          auth: 'au',
          distributor: 'unknown',
        },
      },
      'dev-1',
    );
  });

  it('skips `registered` events while a full registration flow is syncing them', async () => {
    const { pushBootstrap, service } = loadBootstrap();
    (service.isAcquiringRegistration as jest.Mock).mockReturnValue(true);
    pushBootstrap.initializePushNotifications();
    await flush();

    eventListeners.forEach(listener => listener(registeredEvent));
    await flush();

    // registerDevice (in flight) owns this event; the persistent listener must
    // not post a duplicate subscription.
    expect(service.syncRegistration).not.toHaveBeenCalled();
  });

  it('re-registers after `unregistered` events', async () => {
    const { pushBootstrap, service } = loadBootstrap();
    pushBootstrap.initializePushNotifications();
    await flush();

    eventListeners.forEach(listener => listener({ action: 'unregistered', data: {} }));
    await flush();

    expect(service.registerDevice).toHaveBeenCalledWith('dev-1');
  });

  it('ignores distributor events while signed out', async () => {
    jest.doMock('@/store/storeAccessor', () => ({
      getStore: () => ({ getState: () => ({ auth: { user: null } }) }),
    }));
    const { pushBootstrap, service } = loadBootstrap();
    pushBootstrap.initializePushNotifications();
    await flush();

    eventListeners.forEach(listener => listener(registeredEvent));
    await flush();

    expect(service.syncRegistration).not.toHaveBeenCalled();
    // Restore the signed-in store mock for subsequent fresh requires.
    jest.doMock('@/store/storeAccessor', () => ({
      getStore: () => ({ getState: () => ({ auth: { user: { id: 1 } } }) }),
    }));
  });

  it('does nothing when the rollout flag is off', () => {
    delete process.env.EXPO_PUBLIC_UNIFIEDPUSH_ENABLED;
    const { pushBootstrap, service, expoUnifiedPush } = loadBootstrap();

    pushBootstrap.initializePushNotifications();

    expect(service.setProvider).not.toHaveBeenCalled();
    expect(expoUnifiedPush.subscribeDistributorMessages).not.toHaveBeenCalled();
  });

  it('subscribes the persistent listener exactly once', async () => {
    const { pushBootstrap, expoUnifiedPush } = loadBootstrap();

    pushBootstrap.initializePushNotifications();
    pushBootstrap.initializePushNotifications();
    await flush();

    expect(expoUnifiedPush.subscribeDistributorMessages).toHaveBeenCalledTimes(1);
  });

  it('teardown deregisters with snapshotted credentials when provided', async () => {
    const { pushBootstrap, service } = loadBootstrap();
    pushBootstrap.initializePushNotifications();

    const context = {
      authHeaders: { 'access-token': 'tok', uid: 'u@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    };
    pushBootstrap.teardownPushNotifications(context);

    expect(service.unregisterDeviceWithCredentials).toHaveBeenCalledWith(context);
    expect(service.unregisterDevice).not.toHaveBeenCalled();
  });

  it('teardown falls back to the authenticated client without credentials', async () => {
    const { pushBootstrap, service } = loadBootstrap();
    pushBootstrap.initializePushNotifications();

    pushBootstrap.teardownPushNotifications();

    expect(service.unregisterDevice).toHaveBeenCalledTimes(1);
  });
});
