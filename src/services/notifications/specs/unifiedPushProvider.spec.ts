import { createUnifiedPushProvider } from '../unifiedPushProvider';

type DistributorEvent = {
  action: 'message' | 'registered' | 'registrationFailed' | 'unregistered' | 'error';
  data: Record<string, unknown>;
};

const eventListeners: ((event: DistributorEvent) => void)[] = [];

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
  subscribeDistributorMessages: jest.fn((listener: (event: DistributorEvent) => void) => {
    eventListeners.push(listener);
    return () => {
      const index = eventListeners.indexOf(listener);
      if (index >= 0) {
        eventListeners.splice(index, 1);
      }
    };
  }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const expoUnifiedPush = require('expo-unified-push').default;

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
    it('prefers the embedded (internal) distributor when nothing is saved', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce(null);
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([
        { id: 'ntfy.app', name: 'ntfy', isInternal: false },
        { id: 'embedded-fcm', name: 'FCM', isInternal: true },
      ]);

      expect(provider.isAvailable()).resolves.toBe(true);
      expect(expoUnifiedPush.saveDistributor).toHaveBeenCalledWith('embedded-fcm');
    });

    it('falls back to the first installed distributor when no embedded one exists', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce(null);
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([
        { id: 'ntfy.app', name: 'ntfy', isInternal: false },
      ]);

      expect(provider.isAvailable()).resolves.toBe(true);
      expect(expoUnifiedPush.saveDistributor).toHaveBeenCalledWith('ntfy.app');
    });

    it('keeps an already-saved distributor untouched', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce('saved-dist');
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([]);

      expect(provider.isAvailable()).resolves.toBe(true);
      expect(expoUnifiedPush.saveDistributor).not.toHaveBeenCalled();
    });

    it('is unavailable when no distributor exists', () => {
      (expoUnifiedPush.getSavedDistributor as jest.Mock).mockReturnValueOnce(null);
      (expoUnifiedPush.getDistributors as jest.Mock).mockReturnValueOnce([]);

      expect(provider.isAvailable()).resolves.toBe(false);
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
          url: 'https://fcm.googleapis.com/fcm/send/tok',
          pubKey: 'pk',
          auth: 'au',
          instance: 'default',
        },
      });

      await expect(pending).resolves.toEqual({
        providerId: 'unifiedpush',
        subscriptionType: 'unifiedpush',
        subscriptionAttributes: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/tok',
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
