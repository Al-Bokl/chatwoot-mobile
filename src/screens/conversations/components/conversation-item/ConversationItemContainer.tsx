/* eslint-disable react/display-name */
import React, { memo, useCallback, useMemo, useRef } from 'react';
import { StackActions, useNavigation } from '@react-navigation/native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useAppDispatch, useAppSelector } from '@/hooks';
import { Conversation } from '@/types';
import {
  toggleSelection,
  selectIsConversationSelected,
  clearSelection,
} from '@/store/conversation/conversationSelectedSlice';
import { selectCurrentState, setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import { selectContactById } from '@/store/contact/contactSelectors';
import { selectTypingUsersByConversationId } from '@/store/conversation/conversationTypingSlice';

import { isContactTyping, getLastMessage, getTypingUsersText } from '@/utils';
import { resolveConversationActivityAt } from '@/utils/conversationUtils';
import { AnimatedNativeView } from '@/components-next/native-components';
import i18n from '@/i18n';

import { ConversationItem } from './ConversationItem';
import { tailwind } from '@/theme';

type ConversationItemContainerProps = {
  conversationItem: Conversation;
};

export const ConversationItemContainer = memo((props: ConversationItemContainerProps) => {
  const { conversationItem } = props;
  // meta.sender is null when the contact is missing (e.g. deleted); destructuring
  // it directly throws inside the render of every list row and blanks the app via
  // the root error boundary.
  const {
    meta: { sender, assignee } = {},
    id,
    priority,
    unreadCount,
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

  // Selectors
  const contact = useAppSelector(state => (contactId ? selectContactById(state, contactId) : null));
  const inbox = useAppSelector(state => selectInboxById(state, inboxId));
  // Parameterized (stable) selector: a factory selector returned a fresh instance —
  // and a fresh `[]` fallback reference — per render, re-rendering every row on
  // every store dispatch.
  const typingUsers = useAppSelector(state => selectTypingUsersByConversationId(state, id));
  // Boolean projection: subscribing to the whole selection map re-rendered every
  // row whenever any conversation was toggled.
  const isSelected = useAppSelector(state => selectIsConversationSelected(state, id));
  const currentState = useAppSelector(selectCurrentState);

  // Guards against a double-tap pushing two ChatScreen instances (two mounts,
  // double fetches, double back-press to exit).
  const isNavigatingRef = useRef(false);

  const { availabilityStatus, name: contactName, thumbnail: contactThumbnail } = contact || {};
  const isTyping = useMemo(
    () => (contactId != null ? isContactTyping(typingUsers, contactId) : false),
    [typingUsers, contactId],
  );
  const typingText = useMemo(() => getTypingUsersText({ users: typingUsers }), [typingUsers]);

  const lastMessage = getLastMessage(conversationItem);

  const onLongPressAction = useCallback(() => {
    // Selection mode is open to every role; the action bar shows the single
    // read/unread toggle for everyone.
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
    timestamp: resolveConversationActivityAt(conversationItem) ?? timestamp ?? 0,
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
    typingText: typingText as string | undefined,
  };

  const isTapped = useSharedValue(0);
  const tappedBgStyle = tailwind.color('bg-gray-200') as string;
  // Row resting background: theme-aware (dark mode remaps bg-white to the dark
  // surface). Captured at render time — the worklet only sees the resolved string.
  const restBgStyle = tailwind.color('bg-white') as string;

  const tapGesture = Gesture.Tap()
    .onStart(() => (isTapped.value = withTiming(1, { duration: 100 })))
    .onEnd(() => scheduleOnRN(onPressAction))
    .onFinalize(() => (isTapped.value = withTiming(0, { duration: 150 })));

  const longPressGesture = Gesture.LongPress()
    .minDuration(250)
    .maxDistance(20)
    .onStart(() => scheduleOnRN(onLongPressAction))
    .onFinalize(() => (isTapped.value = withSpring(0, { damping: 25, stiffness: 120 })));

  const tappedCellStyle = useAnimatedStyle(() => {
    return {
      backgroundColor: interpolateColor(isTapped.value, [0, 1], [restBgStyle, tappedBgStyle]),
    };
  });

  return (
    <GestureDetector gesture={Gesture.Race(tapGesture, longPressGesture)}>
      {/* Entry/layout transitions intentionally omitted: on a recycled list they
      fire for every scrolled-in or reordered row, dominate frame time and let
      stale (pre-recycling) content stay visible mid-animation. The tap
      feedback below is the preserved row animation. */}
      <AnimatedNativeView
        style={[tailwind.style('flex-1'), tappedCellStyle]}
        accessibilityRole="checkbox"
        accessibilityLabel={i18n.t('A11Y.CONVERSATION_ROW', {
          name: contactName || senderName || '',
        })}
        accessibilityState={{ checked: isSelected }}>
        <ConversationItem {...viewProps} />
      </AnimatedNativeView>
    </GestureDetector>
  );
});
