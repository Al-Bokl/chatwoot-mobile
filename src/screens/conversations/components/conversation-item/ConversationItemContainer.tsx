/* eslint-disable react/display-name */
import React, { memo, useCallback, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { StackActions, useNavigation } from '@react-navigation/native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  FadeIn,
  LinearTransition,
  SlideInDown,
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
  selectSelected,
  clearSelection,
} from '@/store/conversation/conversationSelectedSlice';
import { selectCurrentState, setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import { selectContactById } from '@/store/contact/contactSelectors';
import { selectTypingUsersByConversationId } from '@/store/conversation/conversationTypingSlice';
import { selectAllLabels } from '@/store/label/labelSelectors';

import { isContactTyping, getLastMessage, getTypingUsersText } from '@/utils';
import { AnimatedNativeView } from '@/components-next/native-components';

import { ConversationItem } from './ConversationItem';
import { tailwind } from '@/theme';

type ConversationItemContainerProps = {
  conversationItem: Conversation;
  index: number;
};

export const ConversationItemContainer = memo((props: ConversationItemContainerProps) => {
  const { conversationItem, index } = props;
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
      <AnimatedNativeView
        entering={
          Platform.OS === 'ios'
            ? SlideInDown.delay(index * 20)
                .springify()
                .mass(1)
                .damping(15)
                .stiffness(70)
            : FadeIn
        }
        layout={LinearTransition.springify().mass(1).damping(21).stiffness(115)}
        style={[tailwind.style('flex-1'), tappedCellStyle]}>
        <ConversationItem {...viewProps} />
      </AnimatedNativeView>
    </GestureDetector>
  );
});
