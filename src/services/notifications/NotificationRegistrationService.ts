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

/** A registration payload waiting to be recorded on the backend. */
interface PendingSync {
  registration: PushRegistration;
  deviceId: string;
}

/**
 * Registers/unregisters the device for push notifications through the Chatwoot
 * backend's `notification_subscriptions` API, using whatever
 * {@link NotificationProvider} is configured. With the default
 * `nullNotificationProvider` every call is a no-op, so the app can carry this
 * seam today and gain real push by setting a provider — no other code changes.
 *
 * Concurrency model (all state is per-process; dying mid-flow loses it, and the
 * next {@link registerDevice} at bootstrap re-registers from scratch):
 *
 * - At most one full registration flow ({@link registerDevice}) runs at a time
 *   (`acquiring`). A request that arrives while one is in flight (e.g. a
 *   distributor `unregistered`) is coalesced into `pendingReregister` — one
 *   trailing flow runs when the in-flight one settles.
 * - A distributor `registered` event observed during a flow window is handed
 *   over via {@link markPendingResync} into `pendingResync` (COALESCE, never
 *   drop: latest payload wins). At settle, one trailing sync runs with it —
 *   skipped only when the flow itself just successfully recorded the same
 *   endpoint (i.e. the event was the flow's own). Runs on success AND failure.
 * - Listener-driven syncs ({@link requestSync}) are coalesced separately
 *   (`syncInFlight` / `pendingSync`, latest wins); a queued duplicate of the
 *   payload that was just POSTed successfully is dropped, so concurrent
 *   double-dispatch of one event produces exactly one backend POST.
 * - Every registration POST is serialized FIFO through `syncChain`, so at most
 *   one is ever in flight and a trailing resync can never race a newer flow's
 *   POST into last-writer-wins on the backend.
 */
class NotificationRegistrationService {
  private provider: NotificationProvider = nullNotificationProvider;
  private activeRegistration: PushRegistration | null = null;
  private activeDeviceId: string | null = null;
  /** True while {@link registerDevice} is acquiring a registration from the provider. */
  private acquiring = false;
  /** Last identifier successfully deregistered; guards duplicate DELETEs. */
  private lastDeregisteredIdentifier: string | null = null;

  /** Latest `registered` event seen while a flow was in flight (rotation). */
  private pendingResync: PendingSync | null = null;
  /** A full re-register was requested while a flow was in flight; runs once at settle. */
  private pendingReregister = false;
  /** True while a {@link requestSync} POST is executing. */
  private syncInFlight = false;
  /** Sync request coalesced while {@link syncInFlight}; latest wins. */
  private pendingSync: PendingSync | null = null;
  /** FIFO serializer: at most one registration POST in flight, ever. */
  private syncChain: Promise<void> = Promise.resolve();

  setProvider(provider: NotificationProvider): void {
    this.provider = provider;
  }

  getProviderId(): string {
    return this.provider.id;
  }

  /**
   * Whether a full registration flow is currently in flight. Distributor
   * `registered` events arriving during this window must be handed to
   * {@link markPendingResync} (the flow syncs its own event, and any extra one
   * is re-synced once at settle); listeners use this to classify at emit time.
   */
  isAcquiringRegistration(): boolean {
    return this.acquiring;
  }

  /**
   * COALESCE (never drop) a distributor `registered` event that was emitted
   * while a full registration flow was in flight. The in-flight flow re-syncs
   * the latest such payload exactly once when it settles — on success AND on
   * failure (the backend upsert is idempotent on the device id). If the flow
   * already settled while the event's device id was being resolved, the event
   * is handled as a normal sync instead of leaving a stale pending flag.
   */
  markPendingResync(registration: PushRegistration, deviceId: string): void {
    if (!this.acquiring) {
      void this.requestSync(registration, deviceId);
      return;
    }
    this.pendingResync = { registration, deviceId };
  }

  /**
   * Records a registration on the backend without going through the provider
   * again. Used when the distributor hands us a (possibly rotated) endpoint
   * outside of a full registration flow. Idempotent: the backend upserts on
   * the stable device identifier.
   *
   * Serialized through {@link syncChain}: at most one registration POST is in
   * flight at any time, in FIFO order, no matter which caller queued it.
   */
  async syncRegistration(registration: PushRegistration, deviceId: string): Promise<void> {
    const run = this.syncChain.then(() => this.postRegistration(registration, deviceId));
    // Keep the chain alive regardless of failures so later syncs still run.
    this.syncChain = run.then(
      () => undefined,
      () => undefined,
    );
    await run;
  }

  /**
   * Listener-driven entry point for registration syncs: coalesces concurrent
   * requests (latest payload wins, never concurrent) and drops a queued
   * request that duplicates the endpoint that was just POSTed successfully —
   * so a double-dispatched event results in exactly one backend call. A
   * request queued while a sync FAILED is kept and runs as its retry. Never
   * throws: push is an enhancement, and the next event/app start retries.
   */
  async requestSync(registration: PushRegistration, deviceId: string): Promise<void> {
    if (this.syncInFlight) {
      this.pendingSync = { registration, deviceId };
      return;
    }
    this.syncInFlight = true;
    try {
      await this.syncRegistration(registration, deviceId);
      this.dropPendingSyncIfDuplicate(registration, deviceId);
    } catch {
      // Swallowed by design; the coalesced payload (if any) runs as a retry.
    } finally {
      const next = this.pendingSync;
      this.pendingSync = null;
      this.syncInFlight = false;
      if (next) {
        await this.requestSync(next.registration, next.deviceId);
      }
    }
  }

  /** An endpoint already recorded by the sync that just succeeded needs no re-POST. */
  private dropPendingSyncIfDuplicate(registration: PushRegistration, deviceId: string): void {
    const pending = this.pendingSync;
    if (
      pending &&
      pending.deviceId === deviceId &&
      pending.registration.subscriptionAttributes.endpoint ===
        registration.subscriptionAttributes.endpoint
    ) {
      this.pendingSync = null;
    }
  }

  /**
   * Acquires a registration from the provider (if available) and records it on
   * the backend. Returns the registration, or null when the provider is
   * unavailable — never throws: push is an enhancement, not a requirement.
   *
   * A call while another flow is in flight is coalesced into one trailing
   * re-register at settle (returns null immediately) — this is how a
   * distributor `unregistered` event is honored without running two flows
   * concurrently. Every exit path clears the in-flight state in `finally`
   * before dispatching coalesced trailing work, so a failure never leaves the
   * service deduped: the next event always retries.
   */
  async registerDevice(deviceId: string): Promise<PushRegistration | null> {
    if (this.acquiring) {
      this.pendingReregister = true;
      return null;
    }
    this.acquiring = true;
    // Whether this flow's own backend POST succeeded — a trailing resync that
    // merely repeats it is redundant, one after a failure is a retry.
    let flowSynced = false;
    try {
      if (!(await this.provider.isAvailable())) {
        return null;
      }
      const registration = await this.provider.acquireRegistration();
      if (!registration) {
        return null;
      }
      await this.syncRegistration(registration, deviceId);
      flowSynced = true;
      return registration;
    } catch {
      return null;
    } finally {
      // Clear the in-flight state BEFORE any trailing work runs.
      this.acquiring = false;
      this.settleAfterFlow(deviceId, flowSynced);
    }
  }

  /**
   * Settle hook (synchronous) run at the end of every flow, success or failure:
   * a coalesced re-register supersedes any pending resync (it re-acquires fresh
   * key material and re-POSTs anyway); otherwise the pending resync runs once —
   * unless the flow itself just successfully recorded the same endpoint, which
   * means the event that set the flag was the flow's own.
   */
  private settleAfterFlow(flowDeviceId: string, flowSynced: boolean): void {
    const reregister = this.pendingReregister;
    const resync = this.pendingResync;
    this.pendingReregister = false;
    this.pendingResync = null;
    if (reregister) {
      void this.registerDevice(flowDeviceId);
      return;
    }
    if (!resync) {
      return;
    }
    const active = this.activeRegistration;
    const alreadySynced =
      flowSynced &&
      active !== null &&
      this.activeDeviceId === resync.deviceId &&
      active.subscriptionAttributes.endpoint ===
        resync.registration.subscriptionAttributes.endpoint;
    if (!alreadySynced) {
      void this.requestSync(resync.registration, resync.deviceId);
    }
  }

  private async postRegistration(registration: PushRegistration, deviceId: string): Promise<void> {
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

  /** Drops queued (not yet started) registration work; in-flight POSTs are uncancellable. */
  private clearPendingWork(): void {
    this.pendingResync = null;
    this.pendingReregister = false;
    this.pendingSync = null;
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
    // Queued registration work must not fire after the backend entry was
    // deleted (it would re-POST a deregistered device, post-logout).
    this.clearPendingWork();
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
    // Same as {@link unregisterDevice}: nothing queued may outlive the logout.
    this.clearPendingWork();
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
