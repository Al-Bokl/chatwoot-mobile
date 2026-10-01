import { notificationRegistrationService } from '../NotificationRegistrationService';
import { nullNotificationProvider, type NotificationProvider } from '../notificationProvider';
import { apiService } from '@/services/APIService';
import axios from 'axios';

jest.mock('@/services/APIService', () => ({
  apiService: { post: jest.fn(), delete: jest.fn() },
}));

jest.mock('axios', () => ({
  __esModule: true,
  default: { delete: jest.fn(async () => ({ status: 200 })) },
}));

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

describe('NotificationRegistrationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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

    await notificationRegistrationService.unregisterDevice();
    await notificationRegistrationService.unregisterDevice();

    expect(apiService.delete).toHaveBeenCalledTimes(1);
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

  it('credential-based deregistration without a registration is a no-op', async () => {
    await notificationRegistrationService.unregisterDeviceWithCredentials({
      authHeaders: { 'access-token': 'tok', uid: 'u@example.com', client: 'cli' },
      installationUrl: 'http://localhost:3001/',
    });

    expect(axios.delete).not.toHaveBeenCalled();
  });

  it('unregister without a prior registration is a no-op', async () => {
    await notificationRegistrationService.unregisterDevice();
    expect(apiService.delete).not.toHaveBeenCalled();
  });
});
