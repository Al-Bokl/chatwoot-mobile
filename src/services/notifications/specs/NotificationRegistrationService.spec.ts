import { notificationRegistrationService } from '../NotificationRegistrationService';
import { nullNotificationProvider, type NotificationProvider } from '../notificationProvider';
import { apiService } from '@/services/APIService';

jest.mock('@/services/APIService', () => ({
  apiService: { post: jest.fn(), delete: jest.fn() },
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

    expect(apiService.delete).toHaveBeenCalled();
    expect(provider.releaseRegistration).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 'ntfy' }),
    );
  });

  it('unregister without a prior registration is a no-op', async () => {
    await notificationRegistrationService.unregisterDevice();
    expect(apiService.delete).not.toHaveBeenCalled();
  });
});
