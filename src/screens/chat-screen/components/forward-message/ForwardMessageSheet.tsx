import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Sheet, type SheetRef } from '@/components-next/common/sheet/Sheet';
import { BottomSheetHeader, Button, Icon, SearchBar } from '@/components-next';
import { TickIcon } from '@/svg-icons';
import { tailwind } from '@/theme';
import { useAppDispatch, useAppSelector } from '@/hooks';
import {
  selectAllConversations,
  selectConversationsLoading,
} from '@/store/conversation/conversationSelectors';
import { conversationActions } from '@/store/conversation/conversationActions';
import { showToast } from '@/utils/toastUtils';
import {
  getForwardDestinations,
  shouldFetchForwardDestinations,
} from '@/utils/forwardMessageUtils';
import { SearchService } from '@/store/search/searchService';
import { SEARCH_SECTIONS } from '@/screens/search/config';
import i18n from '@/i18n';
import type { Conversation, Message } from '@/types';

// Mirrors the server-side limit in Messages::ForwardService.
const MAX_FORWARD_DESTINATIONS = 10;

// The server-side conversation search (search/conversations) matches contact name,
// phone number, email and display id across every inbox the current user can access,
// so destinations are not limited to the page of conversations the store has loaded.
const CONVERSATIONS_SEARCH_SECTION = SEARCH_SECTIONS.find(
  section => section.id === 'conversations',
);

type ForwardMessageSheetProps = {
  message: Message;
  sourceConversationId: number;
  onClose: () => void;
};

type DestinationCellProps = {
  conversation: Conversation;
  isSelected: boolean;
  onToggle: (conversation: Conversation) => void;
};

const getDestinationLabel = (conversation: Conversation) => {
  const senderName = conversation.meta?.sender?.name;
  return senderName ? `${senderName} #${conversation.id}` : `#${conversation.id}`;
};

const DestinationCell = ({ conversation, isSelected, onToggle }: DestinationCellProps) => {
  return (
    <Pressable
      onPress={() => onToggle(conversation)}
      style={tailwind.style('flex flex-row items-center')}>
      <Animated.View
        style={tailwind.style(
          'flex-1 ml-3 flex-row justify-between py-[11px] pr-3',
          'border-b-[1px] border-blackA-A3',
        )}>
        <Animated.Text
          numberOfLines={1}
          style={tailwind.style(
            'flex-1 mr-2 text-base text-gray-950 font-inter-420-20 leading-[21px] tracking-[0.16px]',
          )}>
          {getDestinationLabel(conversation)}
        </Animated.Text>
        {isSelected ? <Icon icon={<TickIcon />} size={20} /> : null}
      </Animated.View>
    </Pressable>
  );
};

export const ForwardMessageSheet = ({
  message,
  sourceConversationId,
  onClose,
}: ForwardMessageSheetProps) => {
  const sheetRef = useRef<SheetRef>(null);
  const dispatch = useAppDispatch();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [isForwarding, setIsForwarding] = useState(false);
  const [isFetchingDestinations, setIsFetchingDestinations] = useState(false);
  const [hasFetchError, setHasFetchError] = useState(false);
  const [searchResults, setSearchResults] = useState<Conversation[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchRequestIdRef = useRef(0);

  const conversations = useAppSelector(selectAllConversations);
  const isStoreFetching = useAppSelector(selectConversationsLoading);

  const hasAttachments = !!(message.attachments && message.attachments.length > 0);

  useEffect(() => {
    sheetRef.current?.present();
  }, []);

  const fetchDestinations = useCallback(async () => {
    setIsFetchingDestinations(true);
    setHasFetchError(false);
    try {
      // Same endpoint/params the conversations list uses with its default filters; the
      // reducer upserts, so this can never clobber existing entries.
      await dispatch(
        conversationActions.fetchConversations({
          status: 'all',
          assigneeType: 'all',
          page: 1,
          sortBy: 'last_activity_at_desc',
          inboxId: 0,
        }),
      ).unwrap();
    } catch {
      setHasFetchError(true);
    } finally {
      setIsFetchingDestinations(false);
    }
  }, [dispatch]);

  // Deep links and direct navigation reach the chat without the conversations list having
  // ever loaded, so the store can be empty here. Always fetch when it is: the upsert reducer
  // makes a duplicate in-flight list request harmless, while waiting on `isStoreFetching`
  // could deadlock on a stale persisted loading flag (nothing else would clear it).
  useEffect(() => {
    if (shouldFetchForwardDestinations(conversations.length)) {
      fetchDestinations();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Server search across every accessible inbox and customer whenever the term changes.
  // Debounced and stale-response guarded; failures keep the local matches as-is.
  useEffect(() => {
    const term = searchTerm.trim();
    if (!term || !CONVERSATIONS_SEARCH_SECTION) {
      setSearchResults([]);
      setIsSearching(false);
      return undefined;
    }
    setIsSearching(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const requestId = searchRequestIdRef.current + 1;
      searchRequestIdRef.current = requestId;
      SearchService.searchSection(
        CONVERSATIONS_SEARCH_SECTION.apiEndpoint,
        CONVERSATIONS_SEARCH_SECTION.transformResponse,
        { q: term },
        controller.signal,
      )
        .then(({ items }) => {
          if (searchRequestIdRef.current === requestId) {
            setSearchResults(items as Conversation[]);
          }
        })
        .catch(() => {
          // Best-effort: keep whatever local matches exist when the search fails.
        })
        .finally(() => {
          if (searchRequestIdRef.current === requestId) {
            setIsSearching(false);
          }
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchTerm]);

  const destinations = useMemo(() => {
    const localMatches = getForwardDestinations(conversations, sourceConversationId, searchTerm);
    if (!searchTerm.trim()) {
      return localMatches;
    }
    // Server results cover all inboxes/customers; dedupe them against the local page.
    const seen = new Set(localMatches.map(conversation => conversation.id));
    const serverMatches = searchResults.filter(
      conversation => conversation.id !== sourceConversationId && !seen.has(conversation.id),
    );
    return [...localMatches, ...serverMatches];
  }, [conversations, searchResults, searchTerm, sourceConversationId]);

  const isDestinationsLoading =
    isFetchingDestinations ||
    (isStoreFetching && conversations.length === 0) ||
    (isSearching && searchTerm.trim() !== '' && destinations.length === 0);

  const handleToggleDestination = (conversation: Conversation) => {
    setSelectedIds(previousIds => {
      if (previousIds.includes(conversation.id)) {
        return previousIds.filter(id => id !== conversation.id);
      }
      if (previousIds.length >= MAX_FORWARD_DESTINATIONS) {
        return previousIds;
      }
      return [...previousIds, conversation.id];
    });
  };

  const handleToggleAttachments = () => {
    setIncludeAttachments(previousValue => !previousValue);
  };

  const handleForward = async () => {
    if (selectedIds.length === 0 || isForwarding) {
      return;
    }
    setIsForwarding(true);
    try {
      const result = await dispatch(
        conversationActions.forwardMessage({
          conversationId: sourceConversationId,
          messageId: message.id,
          destinationConversationIds: selectedIds,
          includeAttachments: hasAttachments && includeAttachments,
          asPrivate: false,
        }),
      ).unwrap();
      if (result.failed.length > 0) {
        showToast({ message: i18n.t('CONVERSATION.FORWARD_MESSAGE.PARTIAL_FAILURE') });
      } else {
        showToast({ message: i18n.t('CONVERSATION.FORWARD_MESSAGE.SUCCESS') });
      }
    } catch {
      showToast({ message: i18n.t('CONVERSATION.FORWARD_MESSAGE.ERROR') });
    } finally {
      setIsForwarding(false);
      sheetRef.current?.dismiss();
    }
  };

  return (
    <Sheet ref={sheetRef} detents={[0.9]} scrollable onDismiss={onClose}>
      {/* Column that fills the sheet: the list flexes, the action footer stays pinned and
          visible for any number of destinations and with the keyboard open. */}
      <View style={tailwind.style('flex-1')}>
        <BottomSheetHeader headerText={i18n.t('CONVERSATION.FORWARD_MESSAGE.TITLE')} />
        <SearchBar
          onChangeText={setSearchTerm}
          placeholder={i18n.t('CONVERSATION.FORWARD_MESSAGE.SEARCH_PLACEHOLDER')}
        />
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={tailwind.style('flex-1 my-1 pl-3')}
          contentContainerStyle={tailwind.style('pb-2')}
          keyboardShouldPersistTaps="handled">
          {isDestinationsLoading ? (
            <ActivityIndicator style={tailwind.style('py-6')} />
          ) : hasFetchError && destinations.length === 0 ? (
            <View style={tailwind.style('items-center py-4')}>
              <Animated.Text
                style={tailwind.style(
                  'text-sm text-gray-700 font-inter-420-20 tracking-[0.16px] text-center',
                )}>
                {i18n.t('CONVERSATION.FORWARD_MESSAGE.FETCH_ERROR')}
              </Animated.Text>
              <View style={tailwind.style('px-8 pt-3')}>
                <Button
                  variant="secondary"
                  text={i18n.t('CONVERSATION.FORWARD_MESSAGE.RETRY')}
                  handlePress={fetchDestinations}
                />
              </View>
            </View>
          ) : destinations.length === 0 ? (
            <Animated.Text
              style={tailwind.style(
                'py-6 text-center text-sm text-gray-700 font-inter-420-20 tracking-[0.16px]',
              )}>
              {i18n.t('CONVERSATION.FORWARD_MESSAGE.EMPTY')}
            </Animated.Text>
          ) : (
            destinations.map(conversation => (
              <DestinationCell
                key={conversation.id}
                {...{
                  conversation,
                  isSelected: selectedIds.includes(conversation.id),
                  onToggle: handleToggleDestination,
                }}
              />
            ))
          )}
        </ScrollView>
        <View style={tailwind.style('px-4 pb-2 pt-1 border-t-[1px] border-blackA-A3')}>
          {hasAttachments ? (
            <Pressable
              onPress={handleToggleAttachments}
              style={tailwind.style('flex flex-row items-center justify-between py-[11px] pr-3')}>
              <Animated.Text
                style={tailwind.style(
                  'text-base text-gray-950 font-inter-420-20 leading-[21px] tracking-[0.16px]',
                )}>
                {i18n.t('CONVERSATION.FORWARD_MESSAGE.INCLUDE_ATTACHMENTS')}
              </Animated.Text>
              {includeAttachments ? <Icon icon={<TickIcon />} size={20} /> : null}
            </Pressable>
          ) : null}
          <View style={tailwind.style('pt-1')}>
            {isForwarding ? (
              <ActivityIndicator />
            ) : (
              <Button
                text={i18n.t('CONVERSATION.FORWARD_MESSAGE.ACTION')}
                handlePress={handleForward}
                disabled={selectedIds.length === 0}
              />
            )}
          </View>
        </View>
      </View>
    </Sheet>
  );
};
