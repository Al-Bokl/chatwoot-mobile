import { createUnifiedPushProvider } from '../unifiedPushProvider';

type DistributorEvent = {
  action: 'message' | 'registered' | 'registrationFailed' | 'unregistered' | 'error';
  data: Record<string, unknown>;
};

const eventListeners: ((event: DistributorEvent) => void)[] = [];
let mockModuleLoads = 0;

jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
}));

jest.mock('@sentry/react-native', () => ({
  addBreadcrumb: jest.fn(),
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

jest.mock('expo-unified-push', () => {
  mockModuleLoads += 1;
  return {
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
    subscribeDistributorMessages: jest.fn((listener: (event: DistributorEvent) => void) => {
      eventListeners.push(listener);
      return () => {
        const index = eventListeners.indexOf(listener);
        if (index >= 0) {
          eventListeners.splice(index, 1);
        }
      };
    }),
  };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const expoUnifiedPush = require('expo-unified-push').default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const expoUnifiedPushModule = require('expo-unified-push') as {
  checkPermissions: jest.Mock;
  requestPermissions: jest.Mock;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { showToast } = require('@/utils/toastUtils');

const emit = (event: DistributorEvent) => eventListeners.forEach(listener => listener(event));

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('createUnifiedPushProvider', () => {
  const fetchVapidPublicKey = jest.fn(async () => 'test-vapid-key');
  const provider = createUnifiedPushProvider(fetchVapidPublicKey);

  beforeEach(() => {
    jest.clearAllMocks();
    eventListeners.length = 0;
    (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReset().mockReturnValue(null);
    (expoUnifiedPush.getDistributors as jest.Mock).mockReset().mockReturnValue([]);
  });

  describe('isAvailable', () => {
    it('skips the embedded (internal) distributor and saves a real one', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce(null);
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([
        { id: 'ntfy.app', name: 'ntfy', isInternal: false },
        { id: 'embedded-fcm', name: 'FCM', isInternal: true },
      ]);

      expect(provider.isAvailable()).resolves.toBe(true);
      expect(expoUnifiedPush.saveDistributor).toHaveBeenCalledWith('ntfy.app');
    });

    it('falls back to the first installed distributor when none is saved', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce(null);
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([
        { id: 'ntfy.app', name: 'ntfy', isInternal: false },
      ]);

      expect(provider.isAvailable()).resolves.toBe(true);
      expect(expoUnifiedPush.saveDistributor).toHaveBeenCalledWith('ntfy.app');
    });

    it('keeps an already-saved real distributor untouched', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce('ntfy.app');
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([
        { id: 'ntfy.app', name: 'ntfy', isInternal: false },
      ]);

      expect(provider.isAvailable()).resolves.toBe(true);
      expect(expoUnifiedPush.saveDistributor).not.toHaveBeenCalled();
    });

    it('clears a stale saved embedded distributor and reports unavailable', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce('embedded-fcm');
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([
        { id: 'embedded-fcm', name: 'FCM', isInternal: true },
      ]);

      expect(provider.isAvailable()).resolves.toBe(false);
      expect(expoUnifiedPush.saveDistributor).toHaveBeenCalledWith(null);
    });

    it('is unavailable when no real distributor exists', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce(null);
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([
        { id: 'embedded-fcm', name: 'FCM', isInternal: true },
      ]);

      expect(provider.isAvailable()).resolves.toBe(false);
      expect(expoUnifiedPush.saveDistributor).not.toHaveBeenCalled();
    });

    it('never loads the native module on iOS', async () => {
      // jest-expo ignores jest.doMock for react-native, so flip the mocked
      // Platform in place instead of reloading modules.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rn = require('react-native') as { Platform: { OS: string } };
      const originalOS = rn.Platform.OS;
      rn.Platform.OS = 'ios';
      try {
        const loadsBefore = mockModuleLoads;
        const iosProvider = createUnifiedPushProvider(fetchVapidPublicKey);

        await expect(iosProvider.isAvailable()).resolves.toBe(false);
        await expect(iosProvider.acquireRegistration()).resolves.toBeNull();

        expect(mockModuleLoads).toBe(loadsBefore);
      } finally {
        rn.Platform.OS = originalOS;
      }
    });
  });

  describe('acquireRegistration', () => {
    it('resolves with the registration payload when the endpoint arrives', async () => {
      const pending = provider.acquireRegistration();
      await flush();
      expect(expoUnifiedPush.registerDevice).toHaveBeenCalledWith('test-vapid-key');

      emit({
        action: 'registered',
        data: {
          url: 'https://ntfy.sh/topic/token',
          pubKey: 'pk',
          auth: 'au',
          instance: 'default',
        },
      });

      await expect(pending).resolves.toEqual({
        providerId: 'unifiedpush',
        subscriptionType: 'unifiedpush',
        subscriptionAttributes: {
          endpoint: 'https://ntfy.sh/topic/token',
          p256dh: 'pk',
          auth: 'au',
          distributor: 'unknown',
        },
      });
    });

    it('resolves null on registration failure', async () => {
      const pending = provider.acquireRegistration();
      await flush();

      emit({ action: 'registrationFailed', data: { reason: 'NETWORK', instance: 'default' } });

      await expect(pending).resolves.toBeNull();
    });

    it('resolves null and surfaces a toast when the permission is denied', async () => {
      expoUnifiedPushModule.checkPermissions.mockResolvedValueOnce(false);
      expoUnifiedPushModule.requestPermissions.mockResolvedValueOnce('denied');

      const pending = provider.acquireRegistration();

      await expect(pending).resolves.toBeNull();
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(expoUnifiedPush.registerDevice).not.toHaveBeenCalled();
    });

    it('resolves null when no VAPID public key is available', async () => {
      const failingVapid = createUnifiedPushProvider(jest.fn(async () => null));
      const pending = failingVapid.acquireRegistration();

      await expect(pending).resolves.toBeNull();
    });
  });

  describe('releaseRegistration', () => {
    it('unregisters from the distributor', async () => {
      await provider.releaseRegistration({
        providerId: 'unifiedpush',
        subscriptionType: 'unifiedpush',
        subscriptionAttributes: {},
      });

      expect(expoUnifiedPush.unregisterDevice).toHaveBeenCalled();
    });
  });
});
