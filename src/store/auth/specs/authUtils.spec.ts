import { getSessionLimitSessions } from '@/store/auth/authUtils';
import type { LimitedSession } from '@/store/auth/authTypes';

const session = {
  id: 41,
  browser_name: 'Chrome',
  browser_version: '126.0',
  device_name: 'iPhone',
  platform_name: 'iOS',
  platform_version: '17.5',
  ip_address: '1.2.3.4',
  city: 'Riyadh',
  country: 'SA',
  last_activity_at: '2026-10-05T10:00:00Z',
  created_at: '2026-10-01T09:00:00Z',
} as LimitedSession;

describe('getSessionLimitSessions', () => {
  it('returns the tracked sessions for the backend 409 session-limit body', () => {
    expect(
      getSessionLimitSessions(409, { sessions_limit_reached: true, sessions: [session] }),
    ).toEqual([session]);
  });

  it('returns an empty list when the 409 body carries no sessions', () => {
    expect(getSessionLimitSessions(409, { sessions_limit_reached: true })).toEqual([]);
  });

  it('returns null for 409 bodies that are not session-limit responses', () => {
    expect(getSessionLimitSessions(409, { errors: ['Something else'] })).toBeNull();
  });

  it('returns null for other status codes', () => {
    expect(
      getSessionLimitSessions(401, { sessions_limit_reached: true, sessions: [session] }),
    ).toBeNull();
    expect(getSessionLimitSessions(undefined, { sessions_limit_reached: true })).toBeNull();
  });
});
