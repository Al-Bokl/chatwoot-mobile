import axios from 'axios';
import * as SecureStore from 'expo-secure-store';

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
 * Same SecureStore key as `src/utils/deviceIdentity.ts` (which owns writing
 * it). Mirrored read-only here so logout can deregister even when this process
 * never recorded an in-memory registration — the identifier outlives sessions
 * by design, so the backend entry can always be addressed.
 */
const DEVICE_ID_SECURE_STORE_KEY = 'unifiedpush-device-id';

const readPersistedDeviceId = async (): Promise<string | null> => {
  try {
    return await SecureStore.getItemAsync(DEVICE_ID_SECURE_STORE_KEY);
  } catch {
    return null;
  }
};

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
  /** True while {@link registerDevice} is acquiring a registration from the provider. */
  private acquiring = false;
  /** Last identifier successfully deregistered; guards duplicate DELETEs. */
  private lastDeregisteredIdentifier: string | null = null;

  setProvider(provider: NotificationProvider): void {
    this.provider = provider;
  }

  getProviderId(): string {
    return this.provider.id;
  }

  /**
   * Whether a full registration flow is currently in flight. Distributor
   * `registered` events arriving during this window are synced by
   * {@link registerDevice} itself; listeners can use this to avoid posting a
   * duplicate subscription.
   */
  isAcquiringRegistration(): boolean {
    return this.acquiring;
  }

  /**
   * Acquires a registration from the provider (if available) and records it on
   * the backend. Returns the registration, or null when the provider is
   * unavailable — never throws: push is an enhancement, not a requirement.
   */
  async registerDevice(deviceId: string): Promise<PushRegistration | null> {
    this.acquiring = true;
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
    } finally {
      this.acquiring = false;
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
    // A fresh registration supersedes any previous deregistration.
    this.lastDeregisteredIdentifier = null;
  }

  /**
   * Identifier for the backend DELETE: prefer the id recorded by the last sync
   * in this process, fall back to the id persisted in SecureStore so logout
   * deregisters even without an in-memory registration.
   */
  private async resolveDeregistrationIdentifier(): Promise<string | null> {
    if (this.activeDeviceId) {
      return this.activeDeviceId;
    }
    return readPersistedDeviceId();
  }

  /**
   * Deregister this device on the backend (logout / account switch). The
   * DELETE is unconditional: it runs whenever a device identifier is
   * resolvable (in-memory or persisted), whether or not this process holds a
   * live registration object.
   */
  async unregisterDevice(): Promise<void> {
    // Resolve the identifier while the in-memory state is still present.
    const identifier = await this.resolveDeregistrationIdentifier();
    const registration = this.activeRegistration;
    this.activeRegistration = null;
    this.activeDeviceId = null;
    if (!identifier || identifier === this.lastDeregisteredIdentifier) {
      return;
    }
    try {
      // The backend matches on the stable identifier (device id); see
      // NotificationSubscriptionsController#destroy.
      await apiService.delete('notification_subscriptions', {
        data: { identifier },
      });
      this.lastDeregisteredIdentifier = identifier;
      if (registration) {
        await this.provider.releaseRegistration(registration);
      }
    } catch {
      // Best effort: the backend entry expires on its own. The identifier is
      // deliberately NOT recorded, so a retry (next logout call) re-attempts.
    }
  }

  /**
   * Deregistration for the logout/401 path. Credentials are snapshotted BEFORE
   * the logout action clears the auth state and the request is sent directly
   * (bypassing the authenticated interceptor, which reads headers from the store
   * asynchronously and would race the logout reducers). Unconditional like
   * {@link unregisterDevice}: falls back to the persisted device identifier.
   */
  async unregisterDeviceWithCredentials(context: DeregistrationContext): Promise<void> {
    // Resolve the identifier while the in-memory state is still present.
    const identifier = await this.resolveDeregistrationIdentifier();
    const registration = this.activeRegistration;
    this.activeRegistration = null;
    this.activeDeviceId = null;
    if (!context.installationUrl || !identifier || identifier === this.lastDeregisteredIdentifier) {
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
        data: { identifier },
        headers: authHeaders,
      });
      this.lastDeregisteredIdentifier = identifier;
      if (registration) {
        await this.provider.releaseRegistration(registration);
      }
    } catch {
      // Best effort: the backend entry expires on its own.
    }
  }
}

export const notificationRegistrationService = new NotificationRegistrationService();
