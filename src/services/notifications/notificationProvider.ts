/**
 * Provider contract for future push-notification backends (UnifiedPush, ntfy,
 * Gotify, FCM, …). The app talks only to `NotificationRegistrationService`;
 * a provider is plugged in when a push solution is actually chosen.
 *
 * `subscriptionType` and `subscriptionAttributes` map 1:1 onto the Chatwoot
 * backend's `notification_subscriptions` API (`subscription_type` enum +
 * free-form `subscription_attributes`), so any provider can register without
 * backend changes as long as the backend knows its type.
 */
export type NotificationSubscriptionType =
  | 'ntfy'
  | 'gotify'
  | 'unifiedpush'
  | 'fcm'
  | (string & {});

export interface PushRegistration {
  /** Stable provider identifier, e.g. 'ntfy'. */
  providerId: string;
  /** Backend `subscription_type` value for this registration. */
  subscriptionType: NotificationSubscriptionType;
  /** Backend `subscription_attributes` payload (topic, endpoint, device_id, …). */
  subscriptionAttributes: Record<string, string>;
}

export interface NotificationProvider {
  readonly id: string;
  /** Whether this provider can operate on the current device/install. */
  isAvailable(): Promise<boolean>;
  /** Acquire a registration (topic/token) for the signed-in user. */
  acquireRegistration(): Promise<PushRegistration | null>;
  /** Release a previously acquired registration (logout / device deregistration). */
  releaseRegistration(registration: PushRegistration): Promise<void>;
}

/**
 * Default provider until a push solution is chosen: reports unavailable and
 * never registers, so callers can be wired up today without behavior changes.
 */
export const nullNotificationProvider: NotificationProvider = {
  id: 'none',
  async isAvailable() {
    return false;
  },
  async acquireRegistration() {
    return null;
  },
  async releaseRegistration() {
    return undefined;
  },
};
