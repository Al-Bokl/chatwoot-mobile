import axios from 'axios';

import { apiService } from '@/services/APIService';
import {
  nullNotificationProvider,
  type NotificationProvider,
  type PushRegistration,
} from './notificationProvider';

/** Credentials snapshotted before the logout reducers clear the auth state. */
export interface DeregistrationContext {
  authHeaders: Record<string, string> | null | undefined;
  installationUrl: string | null | undefined;
}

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
  private activeDeviceId: string | null = null;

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
      await this.syncRegistration(registration, deviceId);
      return registration;
    } catch {
      return null;
    }
  }

  /**
   * Records a registration on the backend without going through the provider
   * again. Used when the distributor hands us a (possibly rotated) endpoint
   * outside of a full registration flow. Idempotent: the backend upserts on
   * the stable device identifier.
   */
  async syncRegistration(registration: PushRegistration, deviceId: string): Promise<void> {
    await apiService.post('notification_subscriptions', {
      subscription_type: registration.subscriptionType,
      subscription_attributes: {
        device_id: deviceId,
        ...registration.subscriptionAttributes,
      },
    });
    this.activeRegistration = registration;
    this.activeDeviceId = deviceId;
  }

  /** Deregister this device on the backend (logout / account switch). */
  async unregisterDevice(): Promise<void> {
    const registration = this.activeRegistration;
    const deviceId = this.activeDeviceId;
    this.activeRegistration = null;
    this.activeDeviceId = null;
    if (!registration) {
      return;
    }
    try {
      // The backend matches on the stable identifier (device id); see
      // NotificationSubscriptionsController#destroy.
      await apiService.delete('notification_subscriptions', {
        data: { identifier: deviceId },
      });
      await this.provider.releaseRegistration(registration);
    } catch {
      // Best effort: the backend entry expires on its own.
    }
  }

  /**
   * Deregistration for the logout/401 path. Credentials are snapshotted BEFORE
   * the logout action clears the auth state and the request is sent directly
   * (bypassing the authenticated interceptor, which reads headers from the store
   * asynchronously and would race the logout reducers).
   */
  async unregisterDeviceWithCredentials(context: DeregistrationContext): Promise<void> {
    const registration = this.activeRegistration;
    const deviceId = this.activeDeviceId;
    this.activeRegistration = null;
    this.activeDeviceId = null;
    if (!registration) {
      return;
    }
    try {
      const authHeaders: Record<string, string> = {};
      if (context.authHeaders) {
        authHeaders['access-token'] = context.authHeaders['access-token'];
        authHeaders.uid = context.authHeaders.uid;
        authHeaders.client = context.authHeaders.client;
      }
      await axios.delete(`${context.installationUrl}api/v1/notification_subscriptions`, {
        data: { identifier: deviceId },
        headers: authHeaders,
      });
      await this.provider.releaseRegistration(registration);
    } catch {
      // Best effort: the backend entry expires on its own.
    }
  }
}

export const notificationRegistrationService = new NotificationRegistrationService();
