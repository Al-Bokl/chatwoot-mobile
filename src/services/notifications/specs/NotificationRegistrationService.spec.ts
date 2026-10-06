import * as SecureStore from 'expo-secure-store';

import { notificationRegistrationService } from '../NotificationRegistrationService';
import {
  nullNotificationProvider,
  type NotificationProvider,
  type PushRegistration,
} from '../notificationProvider';
import { apiService } from '@/services/APIService';
import axios from 'axios';

jest.mock('@/services/APIService', () => ({
  apiService: { post: jest.fn(), delete: jest.fn() },
}));

jest.mock('axios', () => ({
  __esModule: true,
  default: { delete: jest.fn(async () => ({ status: 200 })) },
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
}));

const setPersistedDeviceId = (deviceId: string | null) => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(deviceId);
};

const makeProvider = (overrides: Partial<NotificationProvider> = {}): NotificationProvider => ({
  id: 'ntfy',
  isAvailable: jest.fn(async () => true),
  acquireRegistration: jest.fn(async () => ({
    providerId: 'ntfy',
    subscriptionType: 'ntfy',
    subscriptionAttributes: { topic: 'chatw-1-secret', endpoint: 'https://ntfy.example.com' },
  })),
  releaseRegistration: jest.fn(async () => undefined),
  ...overrides,
});

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const reg = (endpoint: string): PushRegistration => ({
  providerId: 'unifiedpush',
  subscriptionType: 'unifiedpush',
  subscriptionAttributes: { endpoint, p256dh: 'k', auth: 'a' },
});

/** Provider whose acquireRegistration hangs until the test resolves it. */
const makeGatedProvider = () => {
  const resolvers: ((value: PushRegistration | null) => void)[] = [];
  const provider = makeProvider({
    acquireRegistration: jest.fn(
      () =>
        new Promise<PushRegistration | null>(resolve => {
          resolvers.push(resolve);
        }),
    ),
  });
  return {
    provider,
    settle: (index: number, registration: PushRegistration | null) => {
      const resolve = resolvers[index];
      if (resolve) {
        resolve(registration);
      }
    },
  };
};

const postEndpoints = (): string[] =>
  (apiService.post as jest.Mock).mock.calls.map(
    call =>
      (call[1] as { subscription_attributes: { endpoint: string } }).subscription_attributes
        .endpoint,
  );

describe('NotificationRegistrationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setPersistedDeviceId(null);
    notificationRegistrationService.setProvider(nullNotificationProvider);
  });

  it('is a no-op with the default null provider', async () => {
    await expect(notificationRegistrationService.registerDevice('dev-1')).resolves.toBeNull();
    expect(apiService.post).not.toHaveBeenCalled();
    await expect(notificationRegistrationService.unregisterDevice()).resolves.toBeUndefined();
    expect(apiService.delete).not.toHaveBeenCalled();
  });

  it('registers the device on the backend through the provider', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);

    const registration = await notificationRegistrationService.registerDevice('dev-1');

    expect(registration).toEqual(
      expect.objectContaining({ providerId: 'ntfy', subscriptionType: 'ntfy' }),
    );
    expect(apiService.post).toHaveBeenCalledWith('notification_subscriptions', {
      subscription_type: 'ntfy',
      subscription_attributes: {
        device_id: 'dev-1',
        topic: 'chatw-1-secret',
        endpoint: 'https://ntfy.example.com',
      },
    });
  });

  it('returns null without touching the backend when the provider is unavailable', async () => {
    notificationRegistrationService.setProvider(makeProvider({ isAvailable: async () => false }));

    await expect(notificationRegistrationService.registerDevice('dev-1')).resolves.toBeNull();
    expect(apiService.post).not.toHaveBeenCalled();
  });

  it('swallows backend failures: push is an enhancement, not a requirement', async () => {
    notificationRegistrationService.setProvider(makeProvider());
    (apiService.post as jest.Mock).mockRejectedValueOnce(new Error('offline'));

    await expect(notificationRegistrationService.registerDevice('dev-1')).resolves.toBeNull();
  });

  it('marks the acquisition window while registerDevice is in flight', async () => {
    let resolveAcquire: (
      value: Awaited<ReturnType<NotificationProvider['acquireRegistration']>>,
    ) => void;
    const provider = makeProvider({
      acquireRegistration: jest.fn(
        () =>
          new Promise(resolve => {
            resolveAcquire = resolve;
          }),
      ),
    });
    notificationRegistrationService.setProvider(provider);

    const pending = notificationRegistrationService.registerDevice('dev-1');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(notificationRegistrationService.isAcquiringRegistration()).toBe(true);

    resolveAcquire!({
      providerId: 'ntfy',
      subscriptionType: 'ntfy',
      subscriptionAttributes: { topic: 't' },
    });
    await pending;

    expect(notificationRegistrationService.isAcquiringRegistration()).toBe(false);
  });

  describe('coalescing and in-flight state', () => {
    it('re-syncs exactly once with the rotated endpoint when a `registered` event lands mid-flow', async () => {
      const { provider, settle } = makeGatedProvider();
      notificationRegistrationService.setProvider(provider);

      const flow = notificationRegistrationService.registerDevice('dev-1');
      await tick(); // flow is now awaiting acquireRegistration
      expect(notificationRegistrationService.isAcquiringRegistration()).toBe(true);

      // Distributor rotates mid-flight; the persistent listener hands it over.
      notificationRegistrationService.markPendingResync(reg('https://up.example/rotated'), 'dev-1');

      settle(0, reg('https://up.example/original'));
      await flow;
      await tick(); // let the fire-and-forget trailing sync run

      expect(postEndpoints()).toEqual([
        'https://up.example/original',
        'https://up.example/rotated',
      ]);
      expect(apiService.post).toHaveBeenCalledTimes(2);
      expect(notificationRegistrationService.isAcquiringRegistration()).toBe(false);
    });

    it('keeps only the latest rotation when several arrive during one flow', async () => {
      const { provider, settle } = makeGatedProvider();
      notificationRegistrationService.setProvider(provider);

      const flow = notificationRegistrationService.registerDevice('dev-1');
      await tick();
      notificationRegistrationService.markPendingResync(reg('https://up.example/rot-1'), 'dev-1');
      notificationRegistrationService.markPendingResync(reg('https://up.example/rot-2'), 'dev-1');

      settle(0, reg('https://up.example/original'));
      await flow;
      await tick();

      expect(postEndpoints()).toEqual(['https://up.example/original', 'https://up.example/rot-2']);
    });

    it('does not post a trailing sync when the flow just recorded the same endpoint', async () => {
      const { provider, settle } = makeGatedProvider();
      notificationRegistrationService.setProvider(provider);

      const flow = notificationRegistrationService.registerDevice('dev-1');
      await tick();
      // The flow's own event, as seen by the persistent listener: same payload.
      notificationRegistrationService.markPendingResync(
        reg('https://up.example/original'),
        'dev-1',
      );

      settle(0, reg('https://up.example/original'));
      await flow;
      await tick();

      // Exactly one POST: the flow's own — no redundant trailing sync.
      expect(apiService.post).toHaveBeenCalledTimes(1);
      expect(postEndpoints()).toEqual(['https://up.example/original']);
    });

    it('clears the in-flight state on failure and still re-syncs the pending rotation', async () => {
      const { provider, settle } = makeGatedProvider();
      notificationRegistrationService.setProvider(provider);
      (apiService.post as jest.Mock).mockRejectedValueOnce(new Error('offline'));

      const flow = notificationRegistrationService.registerDevice('dev-1');
      await tick();
      notificationRegistrationService.markPendingResync(reg('https://up.example/rotated'), 'dev-1');

      settle(0, reg('https://up.example/original'));
      await expect(flow).resolves.toBeNull();

      // Failure cleared the flow state immediately (nothing stuck deduped)…
      expect(notificationRegistrationService.isAcquiringRegistration()).toBe(false);
      // …and the trailing resync still ran (retry after the failed POST).
      await tick();
      expect(postEndpoints()).toEqual([
        'https://up.example/original',
        'https://up.example/rotated',
      ]);
      expect(apiService.post).toHaveBeenCalledTimes(2);
    });

    it('retries on the next event after a failed flow (nothing permanently deduped)', async () => {
      notificationRegistrationService.setProvider(makeProvider());
      (apiService.post as jest.Mock).mockRejectedValueOnce(new Error('offline'));

      await expect(notificationRegistrationService.registerDevice('dev-1')).resolves.toBeNull();
      expect(notificationRegistrationService.isAcquiringRegistration()).toBe(false);

      await expect(
        notificationRegistrationService.requestSync(reg('https://up.example/next'), 'dev-1'),
      ).resolves.toBeUndefined();

      expect(apiService.post).toHaveBeenCalledTimes(2);
      expect(postEndpoints()[1]).toBe('https://up.example/next');
    });

    it('coalesces concurrent duplicate syncs into a single backend POST', async () => {
      let resolvePost: (() => void) | undefined;
      (apiService.post as jest.Mock).mockImplementationOnce(
        () =>
          new Promise<void>(resolve => {
            resolvePost = resolve;
          }),
      );

      const first = notificationRegistrationService.requestSync(
        reg('https://up.example/x'),
        'dev-1',
      );
      const second = notificationRegistrationService.requestSync(
        reg('https://up.example/x'),
        'dev-1',
      );
      // The POST promise is created on a later microtask (sync chain) — let it
      // exist before releasing it.
      await tick();
      expect(apiService.post).toHaveBeenCalledTimes(1);

      resolvePost?.();
      await Promise.all([first, second]);
      await tick();

      // Double dispatch of one event: the duplicate is dropped after the
      // identical payload was recorded successfully.
      expect(apiService.post).toHaveBeenCalledTimes(1);
    });

    it('never runs two registration POSTs concurrently (FIFO, latest wins)', async () => {
      let inFlight = 0;
      let maxInFlight = 0;
      const track = async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await tick();
        inFlight -= 1;
        return { data: {} };
      };
      (apiService.post as jest.Mock).mockImplementationOnce(track).mockImplementationOnce(track);

      await Promise.all([
        notificationRegistrationService.requestSync(reg('https://up.example/a'), 'dev-1'),
        notificationRegistrationService.requestSync(reg('https://up.example/b'), 'dev-1'),
      ]);

      expect(maxInFlight).toBe(1);
      expect(postEndpoints()).toEqual(['https://up.example/a', 'https://up.example/b']);
    });

    it('coalesces a re-register requested during a flow into one trailing flow', async () => {
      const { provider, settle } = makeGatedProvider();
      notificationRegistrationService.setProvider(provider);

      const first = notificationRegistrationService.registerDevice('dev-1');
      await tick();
      expect(notificationRegistrationService.isAcquiringRegistration()).toBe(true);

      // e.g. a distributor `unregistered` fired mid-flow: no second concurrent
      // flow — one trailing re-register is coalesced for after the settle.
      const second = notificationRegistrationService.registerDevice('dev-1');
      await expect(second).resolves.toBeNull();
      expect(provider.acquireRegistration).toHaveBeenCalledTimes(1);

      settle(0, reg('https://up.example/first'));
      await expect(first).resolves.toEqual(expect.objectContaining({ providerId: 'unifiedpush' }));

      // The settle dispatched the trailing re-register.
      expect(notificationRegistrationService.isAcquiringRegistration()).toBe(true);
      await tick();
      expect(provider.acquireRegistration).toHaveBeenCalledTimes(2);
      settle(1, reg('https://up.example/second'));
      await tick();

      expect(apiService.post).toHaveBeenCalledTimes(2);
      expect(notificationRegistrationService.isAcquiringRegistration()).toBe(false);
    });

    it('drops pending coalesced work on deregistration', async () => {
      // 'dev-1' throughout: in production the in-memory and persisted device
      // ids are the same stable identifier, and later tests in this file start
      // with a registerDevice POST that resets the singleton's dedupe guard.
      setPersistedDeviceId('dev-1');
      const { provider, settle } = makeGatedProvider();
      notificationRegistrationService.setProvider(provider);

      const flow = notificationRegistrationService.registerDevice('dev-1');
      await tick();
      notificationRegistrationService.markPendingResync(reg('https://up.example/rotated'), 'dev-1');

      await notificationRegistrationService.unregisterDevice();
      expect(apiService.delete).toHaveBeenCalledWith('notification_subscriptions', {
        data: { identifier: 'dev-1' },
      });

      // The mid-flight POST itself is uncancellable, but nothing queued may
      // re-register the device after the logout DELETE.
      settle(0, reg('https://up.example/original'));
      await flow;
      await tick();

      expect(apiService.post).toHaveBeenCalledTimes(1);
    });
  });

  it('unregisters on logout and releases the provider registration', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);
    await notificationRegistrationService.registerDevice('dev-1');

    await notificationRegistrationService.unregisterDevice();

    expect(apiService.delete).toHaveBeenCalledWith('notification_subscriptions', {
      data: { identifier: 'dev-1' },
    });
    expect(provider.releaseRegistration).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 'ntfy' }),
    );
  });

  it('unregisters repeatedly without duplicate backend calls', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);
    await notificationRegistrationService.registerDevice('dev-1');
    setPersistedDeviceId('dev-1'); // the id survives the process in SecureStore

    await notificationRegistrationService.unregisterDevice();
    await notificationRegistrationService.unregisterDevice();

    expect(apiService.delete).toHaveBeenCalledTimes(1);
  });

  it('deregisters with the persisted device id even without an in-memory registration', async () => {
    setPersistedDeviceId('dev-persisted');
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);

    await notificationRegistrationService.unregisterDevice();

    expect(apiService.delete).toHaveBeenCalledWith('notification_subscriptions', {
      data: { identifier: 'dev-persisted' },
    });
    // Nothing was acquired in this process, so there is nothing to release.
    expect(provider.releaseRegistration).not.toHaveBeenCalled();
  });

  it('re-attempts the backend delete when it failed earlier', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);
    await notificationRegistrationService.registerDevice('dev-1');
    setPersistedDeviceId('dev-1'); // the id survives the process in SecureStore
    (apiService.delete as jest.Mock).mockRejectedValueOnce(new Error('offline'));

    await notificationRegistrationService.unregisterDevice();
    await notificationRegistrationService.unregisterDevice();

    expect(apiService.delete).toHaveBeenCalledTimes(2);
    expect(provider.releaseRegistration).not.toHaveBeenCalled();
  });

  it('syncs a rotated registration onto the backend without re-acquiring', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);
    const rotated = {
      providerId: 'unifiedpush',
      subscriptionType: 'unifiedpush' as const,
      subscriptionAttributes: { endpoint: 'https://up.example/rotated', p256dh: 'k', auth: 'a' },
    };

    await notificationRegistrationService.syncRegistration(rotated, 'dev-9');

    expect(apiService.post).toHaveBeenCalledWith('notification_subscriptions', {
      subscription_type: 'unifiedpush',
      subscription_attributes: {
        device_id: 'dev-9',
        endpoint: 'https://up.example/rotated',
        p256dh: 'k',
        auth: 'a',
      },
    });
    await notificationRegistrationService.unregisterDevice();
    expect(apiService.delete).toHaveBeenCalledWith('notification_subscriptions', {
      data: { identifier: 'dev-9' },
    });
  });

  it('deregisters again after a re-registration following an earlier deregistration', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);
    await notificationRegistrationService.registerDevice('dev-1');
    await notificationRegistrationService.unregisterDevice();
    await notificationRegistrationService.syncRegistration(
      {
        providerId: 'ntfy',
        subscriptionType: 'ntfy',
        subscriptionAttributes: { topic: 't' },
      },
      'dev-1',
    );

    await notificationRegistrationService.unregisterDevice();

    expect(apiService.delete).toHaveBeenCalledTimes(2);
  });

  it('does not release a provider registration when the backend delete fails', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);
    await notificationRegistrationService.registerDevice('dev-1');
    (apiService.delete as jest.Mock).mockRejectedValueOnce(new Error('offline'));

    await expect(notificationRegistrationService.unregisterDevice()).resolves.toBeUndefined();
    expect(provider.releaseRegistration).not.toHaveBeenCalled();
  });

  it('credential-based deregistration sends a self-contained request after logout', async () => {
    const provider = makeProvider();
    notificationRegistrationService.setProvider(provider);
    await notificationRegistrationService.registerDevice('dev-1');
    (axios.delete as jest.Mock).mockClear();

    await notificationRegistrationService.unregisterDeviceWithCredentials({
      authHeaders: { 'access-token': 'tok', uid: 'u@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    });

    // Raw axios with snapshotted credentials: the store is already cleared at
    // this point, so the authenticated interceptor would send no headers.
    expect(axios.delete).toHaveBeenCalledWith(
      'http://localhost:3001/api/v1/notification_subscriptions',
      {
        data: { identifier: 'dev-1' },
        headers: { 'access-token': 'tok', uid: 'u@example.com', client: 'cli' },
      },
    );
    expect(provider.releaseRegistration).toHaveBeenCalled();
  });

  it('credential-based deregistration falls back to the persisted device id', async () => {
    setPersistedDeviceId('dev-persisted');

    await notificationRegistrationService.unregisterDeviceWithCredentials({
      authHeaders: { 'access-token': 'tok', uid: 'u@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    });

    expect(axios.delete).toHaveBeenCalledWith(
      'http://localhost:3001/api/v1/notification_subscriptions',
      {
        data: { identifier: 'dev-persisted' },
        headers: { 'access-token': 'tok', uid: 'u@example.com', client: 'cli' },
      },
    );
  });

  it('credential-based deregistration without any device identifier is a no-op', async () => {
    await notificationRegistrationService.unregisterDeviceWithCredentials({
      authHeaders: { 'access-token': 'tok', uid: 'u@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    });

    expect(axios.delete).not.toHaveBeenCalled();
  });

  it('unregister without any resolvable device identifier is a no-op', async () => {
    await notificationRegistrationService.unregisterDevice();
    expect(apiService.delete).not.toHaveBeenCalled();
  });
});
