import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Pressable,
  RefreshControl,
  StatusBar,
  Text,
} from 'react-native';
import Animated, { LinearTransition, SharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { useIsFocused } from '@react-navigation/native';

import {
  ConversationItemContainer,
  ConversationHeader,
  StatusFilters,
  SortByFilters,
  InboxFilters,
  AssigneeTypeFilters,
} from './components';

import { ActionTabs } from '@/components-next';
import { Sheet } from '@/components-next/common/sheet/Sheet';

import { EmptyStateIcon } from '@/svg-icons';
import { SCREENS, LAST_ACTIVE_TIMESTAMP_KEY, LAST_ACTIVE_TIMESTAMP_THRESHOLD } from '@/constants';
import {
  ConversationListStateProvider,
  useConversationListStateContext,
  useRefsContext,
} from '@/context';

import { tailwind, statusBarStyle } from '@/theme';
import { Conversation } from '@/types';
import { useAppDispatch, useAppSelector } from '@/hooks';
import {
  selectBottomSheetState,
  selectCurrentState,
  setBottomSheetState,
  setCurrentState,
} from '@/store/conversation/conversationHeaderSlice';
import { clearSelection } from '@/store/conversation/conversationSelectedSlice';
import { resetActionState } from '@/store/conversation/conversationActionSlice';
import { conversationActions } from '@/store/conversation/conversationActions';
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
import { selectReconnectCount, selectIsConnected } from '@/store/connection/connectionSlice';
import { clearAllContacts } from '@/store/contact/contactSlice';
import { clearAssignableAgents } from '@/store/assignable-agent/assignableAgentSlice';
import { buildConversationListPayload } from '@/utils/conversationUtils';

import i18n from '@/i18n';
import ActionBottomSheet from '@/navigation/tabs/ActionBottomSheet';
import { getCurrentRouteName } from '@/utils/navigationUtils';
import { useTabBarHeight } from '@/utils';
import AsyncStorage from '@react-native-async-storage/async-storage';

// The screen list thats need to be checked for refreshing the conversations list
const REFRESH_SCREEN_LIST = [SCREENS.CONVERSATION, SCREENS.SETTINGS];

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList);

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

  // This is used to store the index of the item that is currently selected
  const { openedRowIndex } = useConversationListStateContext();

  // This is used to check if the conversations are still loading
  const isConversationsLoading = useAppSelector(selectConversationsLoading);
  // This is used to check if all the conversations are fetched
  const isAllConversationsFetched = useAppSelector(selectIsAllConversationsFetched);

  const handleRender = useCallback(({ item, index }: FlashListRenderItemType) => {
    return (
      <ConversationItemContainer
        index={index}
        conversationItem={item}
        openedRowIndex={openedRowIndex as SharedValue<number | null>}
      />
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filters = useAppSelector(selectFilters);
  const conversationError = useAppSelector(selectConversationError);
  const reconnectCount = useAppSelector(selectReconnectCount);
  const isConnected = useAppSelector(selectIsConnected);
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
      // succeeds. Clearing first turned any failed refresh into a fake "no
      // conversations" state that destroyed a good offline cache. Reference
      // data (contacts/assignable agents) is still cleared here — rows fall
      // back to meta.sender names until the refetch lands.
      await dispatch(clearAllContacts());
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
    const nextPageNumber = pageNumber + 1;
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
    openedRowIndex.value = -1;
    if (!isFlashListReady) {
      setFlashListReady(true);
    }
  }, [isFlashListReady, openedRowIndex]);

  const allConversations = useAppSelector(state =>
    getFilteredConversations(state, filters, userId),
  );

  // Show a loader while the initial fetch is in flight (or pending start) so the empty
  // state never flashes before the first response arrives; after it completes, an empty
  // account shows the real empty state and a failed fetch shows a retryable error
  // instead of masquerading as an empty account.
  const shouldShowEmptyLoader =
    allConversations.length === 0 && (isConversationsLoading || !hasInitialFetchCompleted);
  // The error state is reserved for authenticated sessions: an unauthenticated
  // user is being routed to Login (effect above / 401 interceptor) and must
  // never see the "couldn't load" retry screen.
  const shouldShowError =
    conversationError !== null && !shouldShowEmptyLoader && isLoggedIn && authHeaders !== null;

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

  if (shouldShowError) {
    return (
      <Animated.ScrollView
        style={tailwind.style('flex-1')}
        contentContainerStyle={tailwind.style('flex-1 justify-center', `pb-[${tabBarHeight}px]`)}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}>
        <Animated.View style={tailwind.style('items-center px-8')}>
          <EmptyStateIcon />
          <Animated.Text
            style={tailwind.style('pt-6 text-md tracking-[0.32px] text-gray-800 text-center')}>
            {i18n.t('CONVERSATION.LOAD_ERROR')}
          </Animated.Text>
          <Pressable
            onPress={handleRefresh}
            style={tailwind.style('mt-4 rounded-lg bg-gray-800 py-2 px-6')}>
            <Text style={tailwind.style('text-snow text-sm')}>
              {i18n.t('CONVERSATION.NOT_FOUND.RETRY')}
            </Text>
          </Pressable>
        </Animated.View>
      </Animated.ScrollView>
    );
  }

  const offlineBanner = !isConnected ? (
    <Animated.View
      style={tailwind.style('bg-amber-100 py-2 px-4 flex-row items-center justify-center')}>
      <Text style={tailwind.style('text-xs text-gray-800')}>{i18n.t('CONNECTION.OFFLINE')}</Text>
    </Animated.View>
  ) : null;

  if (offlineBanner && !shouldShowEmptyLoader && allConversations.length > 0) {
    return (
      <Animated.View style={tailwind.style('flex-1')}>
        {offlineBanner}
        <AnimatedFlashList
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          showsVerticalScrollIndicator={false}
          data={allConversations}
          onScrollBeginDrag={handleScrollBeginDrag}
          onEndReached={handleOnEndReached}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            <ConversationsListFooter
              visible={!isAllConversationsFetched && isFlashListReady}
              tabBarHeight={tabBarHeight}
            />
          }
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          renderItem={handleRender}
          contentContainerStyle={tailwind.style(`pb-[${tabBarHeight - 1}px]`)}
        />
      </Animated.View>
    );
  }

  return shouldShowEmptyLoader ? (
    <Animated.View
      style={tailwind.style('flex-1 items-center justify-center', `pb-[${tabBarHeight}px]`)}>
      <ActivityIndicator />
    </Animated.View>
  ) : allConversations.length === 0 ? (
    <Animated.ScrollView
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
      contentContainerStyle={tailwind.style(
        'flex-1 items-center justify-center',
        `pb-[${tabBarHeight}px]`,
      )}>
      <EmptyStateIcon />
      <Animated.Text style={tailwind.style('pt-6 text-md  tracking-[0.32px] text-gray-800')}>
        {i18n.t('CONVERSATION.EMPTY')}
      </Animated.Text>
    </Animated.ScrollView>
  ) : (
    <AnimatedFlashList
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
      showsVerticalScrollIndicator={false}
      data={allConversations}
      onScrollBeginDrag={handleScrollBeginDrag}
      onEndReached={handleOnEndReached}
      onEndReachedThreshold={0.5}
      ListFooterComponent={
        <ConversationsListFooter
          visible={!isAllConversationsFetched && isFlashListReady}
          tabBarHeight={tabBarHeight}
        />
      }
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      renderItem={handleRender}
      contentContainerStyle={tailwind.style(`pb-[${tabBarHeight - 1}px]`)}
    />
  );
};

const ConversationScreen = () => {
  const currentBottomSheet = useAppSelector(selectBottomSheetState);
  const currentState = useAppSelector(selectCurrentState);
  const dispatch = useAppDispatch();
  const isFocused = useIsFocused();

  const { filtersModalSheetRef } = useRefsContext();

  const handleOnDismiss = () => {
    /**
     * Resetting the bottoms sheet state to none with a timeout
     * to avoid flickering of bottom sheet
     */
    dispatch(setBottomSheetState('none'));
    dispatch(resetActionState());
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
      case 'sort_by':
        return 200;
      case 'assignee_type':
        return 200;
      default:
        return 250;
    }
  })();

  return (
    <SafeAreaView edges={['top']} style={tailwind.style('flex-1 bg-white')}>
      <StatusBar
        translucent
        backgroundColor={tailwind.color('bg-white')}
        barStyle={statusBarStyle()}
      />
      <ConversationListStateProvider>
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
              {currentBottomSheet === 'sort_by' ? <SortByFilters /> : null}
              {currentBottomSheet === 'assignee_type' ? <AssigneeTypeFilters /> : null}
            </>
          )}
        </Sheet>
        <ActionBottomSheet />
        <ActionTabs />
      </ConversationListStateProvider>
    </SafeAreaView>
  );
};

export default ConversationScreen;
