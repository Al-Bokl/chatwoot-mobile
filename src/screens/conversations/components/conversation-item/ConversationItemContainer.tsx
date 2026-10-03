/* eslint-disable react/display-name */
import React, { memo, useCallback, useMemo, useRef } from 'react';
import { StackActions, useNavigation } from '@react-navigation/native';
import Animated, { SharedValue } from 'react-native-reanimated';

import { useRefsContext } from '@/context';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { Conversation } from '@/types';
import {
  toggleSelection,
  selectSelected,
  selectSingleConversation,
  clearSelection,
} from '@/store/conversation/conversationSelectedSlice';
import { selectCurrentState, setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import { setActionState } from '@/store/conversation/conversationActionSlice';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import { selectContactById } from '@/store/contact/contactSelectors';
import { selectTypingUsersByConversationId } from '@/store/conversation/conversationTypingSlice';
import { conversationActions } from '@/store/conversation/conversationActions';
import { selectAllLabels } from '@/store/label/labelSelectors';
import { selectIsSuperAdmin } from '@/store/auth/authSelectors';

import { isContactTyping, getLastMessage, getTypingUsersText } from '@/utils';
import { Icon, Swipeable } from '@/components-next/common';

import { ConversationItem } from './ConversationItem';
import { MarkAsUnRead, StatusIcon } from '@/svg-icons';
import { tailwind } from '@/theme';
import { MarkAsRead } from '@/svg-icons';
import i18n from '@/i18n';

type ConversationItemContainerProps = {
  conversationItem: Conversation;
  index: number;
  openedRowIndex: SharedValue<number | null>;
};

const ReadComponent = React.memo(() => {
  return (
    <Animated.View style={tailwind.style('flex justify-center items-center')}>
      <Icon icon={<MarkAsRead />} size={24} />
    </Animated.View>
  );
});

const UnreadComponent = React.memo(() => {
  return (
    <Animated.View style={tailwind.style('flex justify-center items-center')}>
      <Icon icon={<MarkAsUnRead />} size={24} />
    </Animated.View>
  );
});

const StatusComponent = React.memo(() => {
  return (
    <Animated.View style={tailwind.style('flex justify-center items-center ')}>
      <Icon icon={<StatusIcon />} size={24} />
      <Animated.Text style={tailwind.style('text-sm font-inter-420-20 pt-[3px] text-snow')}>
        {i18n.t('CONVERSATION.ITEM.STATUS')}
      </Animated.Text>
    </Animated.View>
  );
});

export const ConversationItemContainer = memo((props: ConversationItemContainerProps) => {
  const { conversationItem, index, openedRowIndex } = props;
  // meta.sender is null when the contact is missing (e.g. deleted); destructuring
  // it directly throws inside the render of every list row and blanks the app via
  // the root error boundary.
  const {
    meta: { sender, assignee } = {},
    id,
    priority,
    unreadCount,
    labels,
    timestamp,
    inboxId,
    lastNonActivityMessage,
    slaPolicyId,
    appliedSla,
    firstReplyCreatedAt,
    waitingSince,
    status,
    additionalAttributes,
  } = conversationItem;
  const senderName = sender?.name;
  const senderThumbnail = sender?.thumbnail;
  const contactId = sender?.id;

  // Hooks
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const { actionsModalSheetRef } = useRefsContext();

  // Selectors
  const allLabels = useAppSelector(selectAllLabels);
  const contact = useAppSelector(state => (contactId ? selectContactById(state, contactId) : null));
  const inbox = useAppSelector(state => selectInboxById(state, inboxId));
  // Parameterized (stable) selector: a factory selector returned a fresh instance —
  // and a fresh `[]` fallback reference — per render, re-rendering every row on
  // every store dispatch.
  const typingUsers = useAppSelector(state => selectTypingUsersByConversationId(state, id));
  const selected = useAppSelector(selectSelected);
  const currentState = useAppSelector(selectCurrentState);
  const isSuperAdminUser = useAppSelector(selectIsSuperAdmin);

  // Guards against a double-tap pushing two ChatScreen instances (two mounts,
  // double fetches, double back-press to exit).
  const isNavigatingRef = useRef(false);

  const { availabilityStatus, name: contactName, thumbnail: contactThumbnail } = contact || {};
  const isSelected = useMemo(() => id in selected, [selected, id]);
  const isTyping = useMemo(
    () => (contactId != null ? isContactTyping(typingUsers, contactId) : false),
    [typingUsers, contactId],
  );
  const typingText = useMemo(() => getTypingUsersText({ users: typingUsers }), [typingUsers]);

  const lastMessage = getLastMessage(conversationItem);

  const markMessageReadOrUnread = useCallback(() => {
    if (unreadCount > 0) {
      dispatch(conversationActions.markMessageRead({ conversationId: id }));
    } else {
      dispatch(conversationActions.markMessagesUnread({ conversationId: id }));
    }
  }, [dispatch, id, unreadCount]);

  const onStatusAction = useCallback(() => {
    dispatch(selectSingleConversation(conversationItem));
    dispatch(setActionState('Status'));
    actionsModalSheetRef.current?.present();
  }, [dispatch, conversationItem, actionsModalSheetRef]);

  const onLongPressAction = useCallback(() => {
    // Selection mode is open to every role; ActionTabs decides which bulk actions
    // each role sees (regular users get only the read-status toggle).
    dispatch(clearSelection());
    dispatch(setCurrentState('Select'));
  }, [dispatch]);

  const onPressAction = useCallback(() => {
    if (isNavigatingRef.current) {
      return;
    }
    if (currentState === 'Select') {
      dispatch(toggleSelection({ conversation: conversationItem }));
    } else {
      isNavigatingRef.current = true;
      navigation.dispatch(
        StackActions.push('ChatScreen', {
          conversationId: id,
          isConversationOpenedExternally: false,
        }),
      );
      // The push itself is synchronous; the lock only debounces a double-tap,
      // so release on the next tick rather than on route focus.
      setTimeout(() => {
        isNavigatingRef.current = false;
      }, 600);
    }
  }, [currentState, dispatch, conversationItem, navigation, id]);

  const viewProps = {
    id,
    senderName: contactName || senderName || null,
    senderThumbnail: contactThumbnail || senderThumbnail || null,
    isSelected,
    currentState,
    unreadCount,
    isTyping,
    availabilityStatus: availabilityStatus || 'offline',
    priority,
    labels,
    timestamp,
    inbox: inbox || null,
    lastNonActivityMessage,
    lastMessage,
    inboxId,
    assignee: assignee || null,
    slaPolicyId,
    appliedSla: appliedSla || null,
    appliedSlaConversationDetails: {
      firstReplyCreatedAt,
      waitingSince,
      status,
    },
    additionalAttributes,
    allLabels,
    typingText: typingText as string | undefined,
  };

  // The Status swipe is restricted to Super Admins: omitting the right element disables
  // the right-swipe gesture entirely (Swipeable gates on the element being provided),
  // so agents get no swipe UI and no action path — it is not just visually hidden.
  const rightSwipeElement = isSuperAdminUser ? <StatusComponent /> : undefined;

  return (
    <Swipeable
      spacing={27}
      leftElement={unreadCount > 0 ? <ReadComponent /> : <UnreadComponent />}
      rightElement={rightSwipeElement}
      handleLeftElementPress={markMessageReadOrUnread}
      handleOnLeftOverswiped={markMessageReadOrUnread}
      handleRightElementPress={isSuperAdminUser ? onStatusAction : undefined}
      handleOnRightOverswiped={isSuperAdminUser ? onStatusAction : undefined}
      handleLongPress={onLongPressAction}
      handlePress={onPressAction}
      triggerOverswipeOnFlick
      {...{ index, openedRowIndex }}>
      <ConversationItem {...viewProps} />
    </Swipeable>
  );
});
