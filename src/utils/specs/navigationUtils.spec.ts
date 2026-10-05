import { StackActions } from '@react-navigation/native';

import { isAtRootScreen, navigateToRoot, navigationRef } from '@/utils/navigationUtils';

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

const setNavigation = (rootState: object | null) => {
  (navigationRef as unknown as { current: unknown }).current = rootState
    ? {
        isReady: () => true,
        getRootState: () => rootState,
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
