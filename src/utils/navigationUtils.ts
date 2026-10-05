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
