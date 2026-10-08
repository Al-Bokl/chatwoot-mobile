import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { shallowEqual } from 'react-redux';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { useIsFocused } from '@react-navigation/native';

import {
  ConversationItemContainer,
  ConversationHeader,
  StatusFilters,
  InboxFilters,
  AssigneeTypeFilters,
} from './components';

import { ActionTabs } from '@/components-next';
import { Sheet } from '@/components-next/common/sheet/Sheet';

import { EmptyStateIcon } from '@/svg-icons';
import { SCREENS, LAST_ACTIVE_TIMESTAMP_KEY, LAST_ACTIVE_TIMESTAMP_THRESHOLD } from '@/constants';
import { useRefsContext } from '@/context';

import { tailwind } from '@/theme';
import { ScreenStatusBar } from '@/components-next/common';
import { Conversation } from '@/types';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { useSafeTopInset } from '@/hooks/useSafeTopInset';
import {
  selectBottomSheetState,
  selectCurrentState,
  setBottomSheetState,
  setCurrentState,
} from '@/store/conversation/conversationHeaderSlice';
import { clearSelection } from '@/store/conversation/conversationSelectedSlice';
import { conversationActions } from '@/store/conversation/conversationActions';
import { CONVERSATIONS_PER_PAGE } from '@/store/conversation/conversationSlice';
import {
  selectConversationsLoading,
  selectIsAllConversationsFetched,
  selectConversationError,
  getFilteredConversations,
} from '@/store/conversation/conversationSelectors';
import {
  selectFilters,
  setSafeFilters,
  FilterState,
} from '@/store/conversation/conversationFilterSlice';
import {
  selectUserId,
  selectCurrentUserAccountId,
  selectIsSuperAdmin,
  selectLoggedIn,
  selectAuthHeaders,
} from '@/store/auth/authSelectors';
import { logout } from '@/store/auth/authSlice';
import {
  selectReconnectCount,
  selectIsConnected,
  selectIsOnline,
} from '@/store/connection/connectionSlice';
import { clearAssignableAgents } from '@/store/assignable-agent/assignableAgentSlice';
import { buildConversationListPayload } from '@/utils/conversationUtils';

import i18n from '@/i18n';
import { getCurrentRouteName } from '@/utils/navigationUtils';
import { useTabBarHeight } from '@/utils';
import AsyncStorage from '@react-native-async-storage/async-storage';

// The screen list thats need to be checked for refreshing the conversations list
const REFRESH_SCREEN_LIST = [SCREENS.CONVERSATION, SCREENS.SETTINGS];

type FlashListRenderItemType = {
  item: Conversation;
  index: number;
};

// Module-level footer: an inline component identity changes every render, which
// remounts the footer (and restarts its spinner) on every store update.
type ListFooterProps = {
  visible: boolean;
  tabBarHeight: number;
};
const ConversationsListFooter = memo(({ visible, tabBarHeight }: ListFooterProps) => {
  if (!visible) return null;
  return (
    <Animated.View
      style={tailwind.style('flex-1 items-center justify-center pt-8', `pb-[${tabBarHeight}px]`)}>
      <ActivityIndicator size="small" />
    </Animated.View>
  );
});

ConversationsListFooter.displayName = 'ConversationsListFooter';

const ConversationList = () => {
  const dispatch = useAppDispatch();
  const tabBarHeight = useTabBarHeight();
  const [appState, setAppState] = useState(AppState.currentState);

  // This is used to prevent the infinite scrolling before the list is ready
  const [isFlashListReady, setFlashListReady] = useState(false);
  // Distinguishes "first fetch of the session still running" (show a loader) from
  // "fetch completed and the account genuinely has no conversations" (show empty state).
  const [hasInitialFetchCompleted, setHasInitialFetchCompleted] = useState(false);
  // This is used for pull to refresh
  const [isRefreshing, setIsRefreshing] = useState(false);
  // This is used for pagination
  const [pageNumber, setPageNumber] = useState(1);
  const userId = useAppSelector(selectUserId);
  const accountId = useAppSelector(selectCurrentUserAccountId);

  // This is used to check if the conversations are still loading
  const isConversationsLoading = useAppSelector(selectConversationsLoading);
  // This is used to check if all the conversations are fetched
  const isAllConversationsFetched = useAppSelector(selectIsAllConversationsFetched);

  const handleRender = useCallback(({ item }: FlashListRenderItemType) => {
    return <ConversationItemContainer conversationItem={item} />;
  }, []);

  // Stable per-conversation keys are what keep a recycled row's component
  // identity tied to its conversation; FlashList otherwise falls back to the
  // row's position, which swaps row contents on every reorder.
  const handleKeyExtractor = useCallback((item: Conversation) => item.id.toString(), []);

  const filters = useAppSelector(selectFilters);
  const conversationError = useAppSelector(selectConversationError);
  const reconnectCount = useAppSelector(selectReconnectCount);
  const isConnected = useAppSelector(selectIsConnected);
  // True offline (NetInfo) — independent of the websocket state.
  const isOnline = useAppSelector(selectIsOnline);
  // A load error is only a retryable failure for a session that can actually
  // retry: a logged-out or credential-less session must route to Login instead.
  const isLoggedIn = useAppSelector(selectLoggedIn);
  const authHeaders = useAppSelector(selectAuthHeaders);

  // A fetch that failed while the session is unusable (logged out, or a stale
  // session whose credentials never made it back from secure storage) is an
  // authentication failure, not a network problem: the 401 interceptor usually
  // logs the session out already, but a request that dies before reaching the
  // server (missing credentials, empty URL) lands here with no 401 to react to.
  // Logout resets the store, which swaps the tree to AuthStack → Login.
  useEffect(() => {
    if (conversationError && (!isLoggedIn || !authHeaders)) {
      dispatch(logout());
    }
  }, [conversationError, isLoggedIn, authHeaders, dispatch]);

  // Reset last active timestamp when the conversation screen is opened
  useEffect(() => {
    AsyncStorage.removeItem(LAST_ACTIVE_TIMESTAMP_KEY);
  }, []);

  // Validate persisted filters once the inbox list is available: a deleted
  // inbox or a role-restricted status from a previous session must reset to
  // defaults instead of producing requests that fail.
  const inboxes = useAppSelector(state => state.inboxes?.ids ?? []);
  const isSuperAdminUser = useAppSelector(selectIsSuperAdmin);
  useEffect(() => {
    if (!inboxes.length) return;
    dispatch(setSafeFilters(inboxes.map(Number), isSuperAdminUser));
  }, [inboxes, isSuperAdminUser, dispatch]);

  const clearAndFetchConversations = useCallback(
    async (currentFilters: FilterState) => {
      setPageNumber(1);
      // The conversations list itself is NOT cleared upfront: page 1 carries
      // replaceExisting and the slice swaps the list only when the fetch
      // succeeds. Reference data (contacts) is also left in place — the fetch
      // upserts fresh copies of every row's contact, and clearing first used to
      // blank every row's name/thumbnail mid-refresh.
      await dispatch(clearAssignableAgents());
      await fetchConversations(currentFilters, 1, { replaceExisting: true });
      setHasInitialFetchCompleted(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Fetch on mount and whenever the account or filters change (single effect so a
  // switch that also resets filters doesn't fire two fetches). A sort-only change
  // skips the refetch entirely — sorting is applied client-side on the cached pool.
  const prevFiltersKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const prevKey = prevFiltersKeyRef.current;
    const nextKey = `${accountId}|${filters.status}|${filters.assignee_type}|${filters.inbox_id}`;
    prevFiltersKeyRef.current = nextKey;
    if (prevKey === nextKey) {
      return;
    }
    clearAndFetchConversations(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, filters]);

  // Realtime reconcile after a websocket outage: on each reconnect (the first
  // connect is excluded), re-fetch page 1 of the current filter and merge it, so
  // events missed while disconnected are recovered without wiping the cache.
  const prevReconnectCountRef = useRef(reconnectCount);
  useEffect(() => {
    if (reconnectCount > prevReconnectCountRef.current) {
      fetchConversations(filters, 1);
    }
    prevReconnectCountRef.current = reconnectCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconnectCount]);

  const handleRefresh = useCallback(() => {
    setFlashListReady(false);
    setIsRefreshing(true);
    clearAndFetchConversations(filters).finally(() => {
      setIsRefreshing(false);
    });
  }, [clearAndFetchConversations, filters]);

  const allConversations = useAppSelector(
    state => getFilteredConversations(state, filters, userId),
    // Every store dispatch that touches any conversation entity produces a fresh
    // array here; the content-compare keeps unrelated updates (presence, typing,
    // labels, an unchanged-order entity edit) from re-rendering the list. Rows
    // are individually memoized and update through their own subscriptions.
    shallowEqual,
  );

  const checkAppStateAndFetchConversations = useCallback(async () => {
    const lastActiveTimestamp = await AsyncStorage.getItem(LAST_ACTIVE_TIMESTAMP_KEY);
    if (lastActiveTimestamp) {
      const currentTimestamp = Date.now();
      const difference = currentTimestamp - parseInt(lastActiveTimestamp);
      if (difference > LAST_ACTIVE_TIMESTAMP_THRESHOLD) {
        clearAndFetchConversations(filters);
      }
    }
  }, [clearAndFetchConversations, filters]);

  // Update conversations when app comes to foreground from background
  useEffect(() => {
    const appStateListener = AppState.addEventListener('change', nextAppState => {
      if (appState.match(/inactive|background/) && nextAppState === 'active') {
        const routeName = getCurrentRouteName();
        if (routeName && REFRESH_SCREEN_LIST.includes(routeName)) {
          checkAppStateAndFetchConversations();
        }
      }

      if (appState === 'active' && nextAppState.match(/inactive|background/)) {
        // App is going to background
        const currentTimestamp = Date.now();
        AsyncStorage.setItem(LAST_ACTIVE_TIMESTAMP_KEY, currentTimestamp.toString());
      }

      setAppState(nextAppState);
    });
    return () => {
      appStateListener?.remove();
    };
  }, [appState, checkAppStateAndFetchConversations, clearAndFetchConversations, filters]);

  const fetchConversations = useCallback(
    async (
      currentFilters: FilterState,
      page: number = 1,
      options?: { replaceExisting?: boolean },
    ) => {
      const conversationFilters = buildConversationListPayload(currentFilters, page, options);

      return dispatch(conversationActions.fetchConversations(conversationFilters));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Synchronous in-flight guard: two onEndReached events before a re-render both
  // derived the same next page from their closures and fetched it twice.
  const isLoadingPageRef = useRef(false);
  const onChangePageNumber = () => {
    if (isLoadingPageRef.current) {
      return;
    }
    isLoadingPageRef.current = true;
    // The next page is derived from the boundary of the loaded pool (web's
    // list does the same): realtime inserts/reorders shift rows between server
    // pages, so a blind page+1 can skip a conversation entirely.
    const nextPageNumber = Math.max(
      pageNumber,
      Math.floor(allConversations.length / CONVERSATIONS_PER_PAGE) + 1,
    );
    setPageNumber(nextPageNumber);
    fetchConversations(filters, nextPageNumber).finally(() => {
      isLoadingPageRef.current = false;
    });
  };

  const handleOnEndReached = () => {
    const shouldLoadMoreConversations =
      isFlashListReady && !isAllConversationsFetched && !isConversationsLoading;
    if (shouldLoadMoreConversations) {
      onChangePageNumber();
    }
  };

  const handleScrollBeginDrag = useCallback(() => {
    if (!isFlashListReady) {
      setFlashListReady(true);
    }
  }, [isFlashListReady]);

  // Show a loader while the initial fetch is in flight (or pending start) so the empty
  // state never flashes before the first response arrives; after it completes, an empty
  // account shows the real empty state and a failed fetch shows a retryable error
  // instead of masquerading as an empty account.
  const shouldShowEmptyLoader =
    allConversations.length === 0 && (isConversationsLoading || !hasInitialFetchCompleted);

  const handlePullRefresh = useCallback(() => {
    if (shouldShowEmptyLoader) {
      return;
    }
    handleRefresh();
  }, [shouldShowEmptyLoader, handleRefresh]);

  // An unusable session (logged out, or credentials missing) has no meaningful
  // content here — the logout effect is swapping the tree to AuthStack → Login.
  // Hold the neutral loader so no empty state or error flashes in the meantime.
  if (!isLoggedIn || authHeaders === null) {
    return (
      <Animated.View
        style={tailwind.style('flex-1 items-center justify-center', `pb-[${tabBarHeight}px]`)}>
        <ActivityIndicator size="small" />
      </Animated.View>
    );
  }

  // Everything below renders ONE stable tree: the FlashList is always mounted for
  // a usable session, and loader/empty/error are overlays. Swapping top-level
  // branches used to unmount the whole list on every connection flip, refresh or
  // filter change, blanking it and resetting the scroll position.
  // Banner shows on true offline (network-level, NetInfo) or when realtime is
  // disconnected with the network up (existing behavior, preserved).
  const offlineBanner =
    !isOnline || !isConnected ? (
      <View style={tailwind.style('bg-amber-100 py-2 px-4 flex-row items-center justify-center')}>
        <Text style={tailwind.style('text-xs text-gray-800')}>{i18n.t('CONNECTION.OFFLINE')}</Text>
      </View>
    ) : null;

  const showEmptyState = !shouldShowEmptyLoader && allConversations.length === 0;
  // The error state is reserved for authenticated sessions (guaranteed past the
  // early return above). With cached rows on screen the list stays up — the
  // failure is retried through pull-to-refresh — the full-screen retry state is
  // for an empty pool only.
  const showEmptyError = showEmptyState && conversationError !== null;

  // A failed refresh with cached rows used to be fully silent (the full-screen
  // error above is reserved for an empty pool), so the list could sit on a
  // days-old persisted snapshot with no hint — reported as "recent
  // conversations not appearing". Surface it on the existing banner row;
  // the offline banner already covers the network-down cause.
  const staleDataBanner =
    conversationError !== null && allConversations.length > 0 && !offlineBanner ? (
      <View style={tailwind.style('bg-amber-100 py-2 px-4 flex-row items-center justify-center')}>
        <Text style={tailwind.style('text-xs text-gray-800')}>
          {i18n.t('CONNECTION.STALE_LIST')}
        </Text>
      </View>
    ) : null;

  return (
    <View style={tailwind.style('flex-1')}>
      {offlineBanner}
      {staleDataBanner}
      <FlashList
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handlePullRefresh} />}
        showsVerticalScrollIndicator={false}
        data={allConversations}
        keyExtractor={handleKeyExtractor}
        onScrollBeginDrag={handleScrollBeginDrag}
        onEndReached={handleOnEndReached}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          <ConversationsListFooter
            visible={!isAllConversationsFetched && isFlashListReady}
            tabBarHeight={tabBarHeight}
          />
        }
        renderItem={handleRender}
        contentContainerStyle={tailwind.style(`pb-[${tabBarHeight - 1}px]`)}
      />
      {shouldShowEmptyLoader ? (
        <View
          pointerEvents="none"
          style={tailwind.style(
            'absolute inset-0 items-center justify-center bg-white',
            `pb-[${tabBarHeight}px]`,
          )}>
          <ActivityIndicator />
        </View>
      ) : null}
      {showEmptyState ? (
        <View
          pointerEvents="box-none"
          style={tailwind.style(
            'absolute inset-0 items-center justify-center bg-white',
            `pb-[${tabBarHeight}px]`,
          )}>
          <EmptyStateIcon />
          <Animated.Text
            style={tailwind.style('pt-6 text-md tracking-[0.32px] text-gray-800 text-center px-8')}>
            {showEmptyError ? i18n.t('CONVERSATION.LOAD_ERROR') : i18n.t('CONVERSATION.EMPTY')}
          </Animated.Text>
          {showEmptyError ? (
            <Pressable
              onPress={handleRefresh}
              style={tailwind.style('mt-4 rounded-lg bg-gray-800 py-2 px-6')}>
              <Text style={tailwind.style('text-snow text-sm')}>
                {i18n.t('CONVERSATION.NOT_FOUND.RETRY')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const ConversationScreen = () => {
  const currentBottomSheet = useAppSelector(selectBottomSheetState);
  const currentState = useAppSelector(selectCurrentState);
  const dispatch = useAppDispatch();
  const isFocused = useIsFocused();
  // Clamped top padding instead of SafeAreaView edges=['top']: the native view's
  // padding comes from a draw-gated measure that can cache a transient 0 on
  // Android cold start and never self-corrects while the screen is idle.
  const safeTopInset = useSafeTopInset();

  const { filtersModalSheetRef } = useRefsContext();

  const handleOnDismiss = () => {
    /**
     * Resetting the bottoms sheet state to none with a timeout
     * to avoid flickering of bottom sheet
     */
    dispatch(setBottomSheetState('none'));
  };

  // In selection mode the tab bar is hidden and becomes untappable, so a hardware back would
  // otherwise bubble to the tab router and switch tabs while the bar stays hidden. Back must
  // leave selection mode instead, restoring the bottom navigation shell.
  useEffect(() => {
    if (currentState !== 'Select') {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // Screens in a tab navigator stay mounted, so only handle back when this tab is focused.
      if (!isFocused) {
        return false;
      }
      dispatch(clearSelection());
      dispatch(setCurrentState('none'));
      return true;
    });
    return () => subscription.remove();
  }, [currentState, isFocused, dispatch]);

  const isInbox = currentBottomSheet === 'inbox_id';

  const filterHeight = (() => {
    switch (currentBottomSheet) {
      case 'status':
        return 290;
      case 'assignee_type':
        return 200;
      default:
        return 250;
    }
  })();

  return (
    <View style={[tailwind.style('flex-1 bg-white'), { paddingTop: safeTopInset }]}>
      <ScreenStatusBar />
      <ConversationHeader />
      <Animated.View
        style={tailwind.style('flex-1')}
        layout={LinearTransition.springify().damping(22).stiffness(180)}>
        <ConversationList />
      </Animated.View>
      <Sheet
        ref={filtersModalSheetRef}
        height={isInbox ? undefined : filterHeight}
        detents={isInbox ? [0.7] : undefined}
        scrollable={isInbox}
        onDismiss={handleOnDismiss}>
        {isInbox ? (
          <InboxFilters />
        ) : (
          <>
            {currentBottomSheet === 'status' ? <StatusFilters /> : null}
            {currentBottomSheet === 'assignee_type' ? <AssigneeTypeFilters /> : null}
          </>
        )}
      </Sheet>
      <ActionTabs />
    </View>
  );
};

export default ConversationScreen;
