/**
 * Storage format for the queued logged-out conversation deep link (the
 * AsyncStorage slot `PENDING_DEEP_LINK_KEY` from @/constants).
 *
 * A queued link is a momentary intent ("open this conversation right after you
 * sign in"), so entries carry the queue time and the post-login flush drops
 * anything older than the staleness window below — previously a queued link
 * could replay days later.
 *
 * Backward compatibility (chosen behavior): entries written before
 * timestamping stored the raw path string. Their age is unknowable — replaying
 * them is exactly the days-later-replay bug this module fixes — so
 * `parsePendingDeepLink` treats a value without a timestamp as stale and
 * drops it. The flush clears the slot either way, so a legacy entry never
 * lingers.
 */
export const PENDING_DEEP_LINK_MAX_AGE_MS = 2 * 60 * 1000;

type PendingDeepLink = { path: string; queuedAt: number };

export const serializePendingDeepLink = (path: string, now: number = Date.now()): string =>
  JSON.stringify({ path, queuedAt: now });

/**
 * Returns the queued path when it is fresh, or null when nothing usable is
 * queued: empty slot, value without a timestamp (legacy/corrupt), or older
 * than the staleness window.
 */
export const parsePendingDeepLink = (
  stored: string | null | undefined,
  now: number = Date.now(),
): string | null => {
  if (!stored) {
    return null;
  }
  try {
    const parsed = JSON.parse(stored) as Partial<PendingDeepLink> | null;
    if (parsed && typeof parsed.path === 'string' && typeof parsed.queuedAt === 'number') {
      return now - parsed.queuedAt <= PENDING_DEEP_LINK_MAX_AGE_MS ? parsed.path : null;
    }
  } catch {
    // Legacy raw-path value (or corrupt data): dropped as stale, see above.
  }
  return null;
};
