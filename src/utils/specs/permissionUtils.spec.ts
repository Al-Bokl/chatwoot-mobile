import { isSuperAdmin, getCurrentAccount, getUserPermissions } from '../permissionUtils';
import { User } from '@/types/User';
import { Account } from '@/types/Account';

const buildAccount = (overrides: Partial<Account> = {}): Account =>
  ({
    id: 123,
    name: 'Test Account',
    role: 'agent',
    permissions: [],
    ...overrides,
  }) as Account;

const buildUser = (overrides: Partial<Record<string, unknown>> = {}): User =>
  ({
    id: 1,
    name: 'Test User',
    account_id: 123,
    email: 'test@example.com',
    type: 'user',
    accounts: [buildAccount()],
    ...overrides,
  }) as unknown as User;

describe('permissionUtils', () => {
  describe('isSuperAdmin', () => {
    it('returns false when there is no user', () => {
      expect(isSuperAdmin(null)).toBe(false);
    });

    it('returns true for an instance-level SuperAdmin user', () => {
      const user = buildUser({ type: 'SuperAdmin' });

      expect(isSuperAdmin(user)).toBe(true);
    });

    it('returns true for an account administrator', () => {
      const user = buildUser({ accounts: [buildAccount({ role: 'administrator' })] });

      expect(isSuperAdmin(user)).toBe(true);
    });

    it('returns false for a plain agent', () => {
      const user = buildUser();

      expect(isSuperAdmin(user)).toBe(false);
    });

    it('returns false when the current account cannot be resolved', () => {
      const user = buildUser({ account_id: 999 });

      expect(isSuperAdmin(user)).toBe(false);
    });
  });

  describe('getCurrentAccount', () => {
    it('finds the account matching the given id', () => {
      const user = buildUser();

      expect(getCurrentAccount(user, 123)?.id).toBe(123);
      expect(getCurrentAccount(user, 456)).toBeUndefined();
    });
  });

  describe('getUserPermissions', () => {
    it('returns the current account permissions', () => {
      const user = buildUser({ accounts: [buildAccount({ permissions: ['administrator'] })] });

      expect(getUserPermissions(user, 123)).toEqual(['administrator']);
    });

    it('returns an empty list when the account has no permissions', () => {
      expect(getUserPermissions(buildUser(), 123)).toEqual([]);
    });
  });
});
