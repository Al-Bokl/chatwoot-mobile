import * as Sentry from '@sentry/react-native';
import { User } from '@/types/User';
import { Account } from '@/types/Account';

export const getCurrentAccount = (
  user: User | null = {} as User,
  accountId: number | null = null,
): Account | undefined => {
  const accounts = user?.accounts || [];
  return accounts.find(account => Number(account.id) === Number(accountId));
};

export const getUserPermissions = (user: User | null, accountId: number | null): string[] => {
  try {
    const currentAccount = getCurrentAccount(user, accountId) || {};
    return (currentAccount as Account).permissions || [];
  } catch (error) {
    Sentry.captureException(error, {
      extra: {
        user,
        accountId,
        functionName: 'getUserPermissions',
      },
    });
    return [];
  }
};

// Super Admin is the instance-level `SuperAdmin` user type or an account `administrator`.
// Single source of truth for gating the Inbox tab, admin conversation filters and bulk selection.
export const isSuperAdmin = (user: User | null): boolean => {
  if (!user) {
    return false;
  }
  if (user.type === 'SuperAdmin') {
    return true;
  }
  const currentAccount = getCurrentAccount(user, user.account_id);
  return currentAccount?.role === 'administrator';
};
