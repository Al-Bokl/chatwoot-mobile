import { StackActions } from '@react-navigation/native';

import {
  isAtRootScreen,
  navigateToRoot,
  navigationRef,
  popBackStack,
} from '@/utils/navigationUtils';

// Minimal NavigationState-shaped fixtures; only the fields the helpers read
// (name/index/routes/state) are present.
const screen = (name: string, state?: object) => ({ name, state });

const stack = (index: number, ...children: ReturnType<typeof screen>[]) => ({
  index,
  routes: children,
});

const tabState = (tabIndex: number, conversationsStackIndex = 0) => ({
  index: tabIndex,
  routes: [
    {
      name: 'Conversations',
      state: stack(conversationsStackIndex, screen('ConversationScreen')),
    },
    {
      name: 'Settings',
      state: stack(0, screen('SettingsScreen')),
    },
  ],
});

const setNavigation = (rootState: object | null, canGoBack = true) => {
  (navigationRef as unknown as { current: unknown }).current = rootState
    ? {
        isReady: () => true,
        getRootState: () => rootState,
        canGoBack: () => canGoBack,
        dispatch: jest.fn(),
        navigate: jest.fn(),
      }
    : null;
};

afterEach(() => {
  setNavigation(null);
});

describe('isAtRootScreen', () => {
  it('returns true on the Conversations tab showing its initial screen', () => {
    setNavigation(stack(0, { name: 'Tab', state: tabState(0) }));
    expect(isAtRootScreen()).toBe(true);
  });

  it('returns false with screens pushed on the root stack', () => {
    setNavigation(stack(1, { name: 'Tab', state: tabState(0) }, screen('ChatScreen')));
    expect(isAtRootScreen()).toBe(false);
  });

  it('returns false on the Settings tab', () => {
    setNavigation(stack(0, { name: 'Tab', state: tabState(1) }));
    expect(isAtRootScreen()).toBe(false);
  });

  it('returns false when the focused tab stack is not at its initial screen', () => {
    setNavigation(stack(0, { name: 'Tab', state: tabState(0, 1) }));
    expect(isAtRootScreen()).toBe(false);
  });

  it('returns false while logged out (AuthStack on top)', () => {
    setNavigation(stack(0, screen('Login')));
    expect(isAtRootScreen()).toBe(false);
  });

  it('returns false when the navigator is not mounted', () => {
    setNavigation(null);
    expect(isAtRootScreen()).toBe(false);
  });
});

describe('navigateToRoot', () => {
  it('pops the root stack and focuses the Conversations tab', () => {
    const mockRef = {
      isReady: () => true,
      getRootState: () =>
        stack(
          2,
          { name: 'Tab', state: tabState(0) },
          screen('ChatScreen'),
          screen('ContactDetails'),
        ),
      dispatch: jest.fn(),
      navigate: jest.fn(),
    };
    (navigationRef as unknown as { current: unknown }).current = mockRef;

    navigateToRoot();

    expect(mockRef.dispatch).toHaveBeenCalledWith(StackActions.popToTop());
    expect(mockRef.navigate).toHaveBeenCalledWith('Conversations');
  });
});

describe('popBackStack', () => {
  it('pops exactly one screen when screens are pushed over the tab root', () => {
    const mockRef = {
      isReady: () => true,
      canGoBack: () => true,
      getRootState: () => stack(1, { name: 'Tab', state: tabState(0) }, screen('ChatScreen')),
      dispatch: jest.fn(),
      navigate: jest.fn(),
    };
    (navigationRef as unknown as { current: unknown }).current = mockRef;

    expect(popBackStack()).toBe(true);
    expect(mockRef.dispatch).toHaveBeenCalledWith(StackActions.pop());
    expect(mockRef.navigate).not.toHaveBeenCalled();
  });

  it('pops back toward Login from a pushed auth screen (logged out)', () => {
    const mockRef = {
      isReady: () => true,
      canGoBack: () => true,
      getRootState: () => stack(1, screen('Login'), screen('ResetPassword')),
      dispatch: jest.fn(),
      navigate: jest.fn(),
    };
    (navigationRef as unknown as { current: unknown }).current = mockRef;

    expect(popBackStack()).toBe(true);
    expect(mockRef.dispatch).toHaveBeenCalledWith(StackActions.pop());
  });

  it('returns false at the root screen so the caller shows the exit dialog', () => {
    setNavigation(stack(0, { name: 'Tab', state: tabState(0) }), false);

    expect(popBackStack()).toBe(false);
  });

  it('returns false at Login (initial auth route) so the caller shows the exit dialog', () => {
    setNavigation(stack(0, screen('Login')), false);

    expect(popBackStack()).toBe(false);
  });

  it('re-focuses the initial tab when a non-initial tab is focused (nothing to pop)', () => {
    const mockRef = {
      isReady: () => true,
      canGoBack: () => true,
      getRootState: () => stack(0, { name: 'Tab', state: tabState(1) }),
      dispatch: jest.fn(),
      navigate: jest.fn(),
    };
    (navigationRef as unknown as { current: unknown }).current = mockRef;

    expect(popBackStack()).toBe(true);
    expect(mockRef.dispatch).toHaveBeenCalledWith(StackActions.popToTop());
    expect(mockRef.navigate).toHaveBeenCalledWith('Conversations');
  });

  it('returns false when the navigator is not ready', () => {
    (navigationRef as unknown as { current: unknown }).current = {
      isReady: () => false,
      canGoBack: () => false,
      getRootState: () => null,
      dispatch: jest.fn(),
      navigate: jest.fn(),
    };

    expect(popBackStack()).toBe(false);
  });

  it('returns false when the navigator is not mounted', () => {
    setNavigation(null);

    expect(popBackStack()).toBe(false);
  });
});
