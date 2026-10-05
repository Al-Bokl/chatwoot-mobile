import * as React from 'react';
import { StackActions, NavigationContainerRef } from '@react-navigation/native';

type RootStackParamList = {
  [key: string]: object | undefined;
};

// Define the navigation ref with proper typing
export const navigationRef = React.createRef<NavigationContainerRef<RootStackParamList>>();

// Add type definitions for the navigation functions
export function navigate(name: string, params?: object, key?: string): void {
  navigationRef.current?.navigate({ name, key, params });
}

export function getCurrentRouteName(): string | undefined {
  return navigationRef.current?.getCurrentRoute()?.name;
}

// The application root is the Tab screen showing its initial tab's initial
// screen — Conversations for agents; Settings when the Conversations tab is
// absent (users without conversation permission land on Settings).
export function isAtRootScreen(): boolean {
  const rootState = navigationRef.current?.getRootState();
  const topRoute = rootState?.routes[rootState.index];
  if (topRoute?.name !== 'Tab' || !topRoute.state || topRoute.state.index == null) {
    return false;
  }
  const { index } = topRoute.state;
  const focusedTab = topRoute.state.routes[index];
  return index === 0 && !!focusedTab?.state && focusedTab.state.index === 0;
}

// Backs out of every screen pushed on the root stack (ChatScreen,
// SearchScreen, ContactDetails) and focuses the initial tab again. The tab
// stacks themselves are single-screen, so popping the root stack is all the
// unwinding there is; the navigate focuses Conversations when the user was
// on the Settings tab.
export function navigateToRoot(): void {
  navigationRef.current?.dispatch(StackActions.popToTop());
  navigationRef.current?.navigate('Conversations');
}

// Hardware-back decision for the whole app, logged in or out:
// - a screen pushed above the base route (ChatScreen / ContactDetails over
//   the tabs, ResetPassword over Login) unwinds exactly ONE level, so
//   intermediate context (e.g. ContactDetails opened over ChatScreen)
//   survives instead of being discarded by a teleport to the root;
// - a non-initial tab (Settings) has nothing to pop on the single-route root
//   stack, so it restores the documented "back returns to the root tab"
//   behavior via navigateToRoot();
// - at the very root (initial tab screen when logged in, Login when logged
//   out) nothing can go back and the caller shows the exit dialog.
// Returns true when the press was consumed; false tells the caller to fall
// back to the exit dialog.
export function popBackStack(): boolean {
  const navigation = navigationRef.current;
  if (!navigation?.isReady() || !navigation.canGoBack()) {
    return false;
  }
  const rootState = navigation.getRootState();
  if ((rootState?.routes.length ?? 0) > 1) {
    navigation.dispatch(StackActions.pop());
    return true;
  }
  if (isAtRootScreen()) {
    return false;
  }
  // Single base route but not at the root screen: a non-initial tab is
  // focused (or a defensive in-tab stack depth was hit) — re-focus the root.
  navigateToRoot();
  return true;
}
