import {
  PENDING_DEEP_LINK_MAX_AGE_MS,
  parsePendingDeepLink,
  serializePendingDeepLink,
} from '../deepLinkQueue';

const NOW = 1_700_000_000_000;

describe('deepLinkQueue', () => {
  describe('serializePendingDeepLink', () => {
    it('stores the path with the queue timestamp', () => {
      expect(serializePendingDeepLink('app/accounts/1/conversations/5', NOW)).toBe(
        JSON.stringify({ path: 'app/accounts/1/conversations/5', queuedAt: NOW }),
      );
    });

    it('defaults the timestamp to Date.now()', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      expect(serializePendingDeepLink('app/accounts/1/conversations/5')).toBe(
        JSON.stringify({ path: 'app/accounts/1/conversations/5', queuedAt: NOW }),
      );
      jest.restoreAllMocks();
    });
  });

  describe('parsePendingDeepLink', () => {
    it('round-trips a freshly queued link', () => {
      const stored = serializePendingDeepLink('app/accounts/1/conversations/5', NOW);
      expect(parsePendingDeepLink(stored, NOW)).toBe('app/accounts/1/conversations/5');
    });

    it('accepts a link exactly at the staleness boundary', () => {
      const stored = serializePendingDeepLink('app/accounts/1/conversations/5', NOW);
      expect(parsePendingDeepLink(stored, NOW + PENDING_DEEP_LINK_MAX_AGE_MS)).toBe(
        'app/accounts/1/conversations/5',
      );
    });

    it('drops a link older than the staleness window', () => {
      const stored = serializePendingDeepLink('app/accounts/1/conversations/5', NOW);
      expect(parsePendingDeepLink(stored, NOW + PENDING_DEEP_LINK_MAX_AGE_MS + 1)).toBeNull();
    });

    it('treats a legacy raw-path value (no timestamp) as stale and drops it', () => {
      expect(parsePendingDeepLink('app/accounts/1/conversations/5', NOW)).toBeNull();
    });

    it('drops malformed entries without a path or timestamp', () => {
      expect(parsePendingDeepLink(JSON.stringify({ queuedAt: NOW }), NOW)).toBeNull();
      expect(parsePendingDeepLink(JSON.stringify({ path: 'app/x' }), NOW)).toBeNull();
      expect(parsePendingDeepLink(JSON.stringify({ path: 42, queuedAt: NOW }), NOW)).toBeNull();
    });

    it('returns null for empty or missing slots', () => {
      expect(parsePendingDeepLink(null, NOW)).toBeNull();
      expect(parsePendingDeepLink(undefined, NOW)).toBeNull();
      expect(parsePendingDeepLink('', NOW)).toBeNull();
    });

    it('returns null for corrupt JSON instead of throwing', () => {
      expect(parsePendingDeepLink('{not json', NOW)).toBeNull();
    });
  });
});
