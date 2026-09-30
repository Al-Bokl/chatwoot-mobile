import { apiService } from '@/services/APIService';
import {
  nullNotificationProvider,
  type NotificationProvider,
  type PushRegistration,
} from './notificationProvider';

/**
 * Registers/unregisters the device for push notifications through the Chatwoot
 * backend's `notification_subscriptions` API, using whatever
 * {@link NotificationProvider} is configured. With the default
 * `nullNotificationProvider` every call is a no-op, so the app can carry this
 * seam today and gain real push by setting a provider — no other code changes.
 */
class NotificationRegistrationService {
  private provider: NotificationProvider = nullNotificationProvider;
  private activeRegistration: PushRegistration | null = null;

  setProvider(provider: NotificationProvider): void {
    this.provider = provider;
  }

  getProviderId(): string {
    return this.provider.id;
  }

  /**
   * Acquires a registration from the provider (if available) and records it on
   * the backend. Returns the registration, or null when the provider is
   * unavailable — never throws: push is an enhancement, not a requirement.
   */
  async registerDevice(deviceId: string): Promise<PushRegistration | null> {
    try {
      if (!(await this.provider.isAvailable())) {
        return null;
      }
      const registration = await this.provider.acquireRegistration();
      if (!registration) {
        return null;
      }
      await apiService.post('notification_subscriptions', {
        subscription_type: registration.subscriptionType,
        subscription_attributes: {
          device_id: deviceId,
          ...registration.subscriptionAttributes,
        },
      });
      this.activeRegistration = registration;
      return registration;
    } catch {
      return null;
    }
  }

  /** Deregisters the current device on the backend (logout / account switch). */
  async unregisterDevice(): Promise<void> {
    const registration = this.activeRegistration;
    this.activeRegistration = null;
    if (!registration) {
      return;
    }
    try {
      await apiService.delete('notification_subscriptions', {
        data: { subscription_attributes: registration.subscriptionAttributes },
      });
      await this.provider.releaseRegistration(registration);
    } catch {
      // Best effort: the backend entry expires on its own.
    }
  }
}

export const notificationRegistrationService = new NotificationRegistrationService();
