import React, { PropsWithChildren } from 'react';
import { Platform, Pressable, useWindowDimensions } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { BlurView, BlurViewProps } from '@react-native-community/blur';

import { TAB_BAR_HEIGHT } from '@/constants';
import { isDarkModeEnabled, tailwind } from '@/theme';
import { hasAnyUnreadConversation, useHaptic, useScaleAnimation } from '@/utils';
import { Icon } from '../common';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { selectCurrentState, setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import { selectSelectedConversations } from '@/store/conversation/conversationSelectedSlice';
import { conversationActions } from '@/store/conversation/conversationActions';

const ACTION_TAB_HEIGHT = 58;

const tabExitSpringConfig = { damping: 20, stiffness: 360, mass: 1 };
const tabEnterSpringConfig = { damping: 30, stiffness: 360, mass: 1 };

type ActionTabBarBackgroundProps = BlurViewProps & PropsWithChildren;

// Read-status toggle icons, matching the envelope frame of the status Unread icon so the
// pair reads as one action that flips direction: check for "mark as read", dot for unread.
// Strokes use the `ink` token (resolved per render, not at module scope) so they flip
// with the palette — the old literal black vanished against the dark bar background.
const ActionMarkReadIcon = () => {
  const ink = tailwind.color('ink');
  return (
    <Svg width="100%" height="100%" viewBox="0 0 24 24" fill="none">
      <Path
        d="M20.444 9.778V7.111a1.778 1.778 0 0 0-1.777-1.778H4.444a1.778 1.778 0 0 0-1.777 1.778v9.778a1.778 1.778 0 0 0 1.777 1.778h8.889"
        stroke={ink}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="m2.667 7.111 9.333 6.222 6.222-4.148"
        stroke={ink}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="m16.7 17.8 1.8 1.8 3-3.1"
        stroke={ink}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
};

const ActionMarkUnreadIcon = () => {
  const ink = tailwind.color('ink');
  return (
    <Svg width="100%" height="100%" viewBox="0 0 24 24" fill="none">
      <Path
        d="M20.444 9.778V7.111a1.778 1.778 0 0 0-1.777-1.778H4.444a1.778 1.778 0 0 0-1.777 1.778v9.778a1.778 1.778 0 0 0 1.777 1.778h8.889"
        stroke={ink}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="m2.667 7.111 9.333 6.222 6.222-4.148"
        stroke={ink}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="19.111" cy="17.778" r="3.111" fill={ink} stroke="none" />
    </Svg>
  );
};

const ActionTabBarBackground = (props: ActionTabBarBackgroundProps) => {
  const { children, blurAmount, blurType, style } = props;

  const currentState = useAppSelector(selectCurrentState);

  const derivedAnimatedState = useDerivedValue(() =>
    currentState === 'Select'
      ? withSpring(0, tabEnterSpringConfig)
      : withSpring(1, tabExitSpringConfig),
  );

  const animatedTabBarStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          translateY: interpolate(derivedAnimatedState.value, [0, 1], [0, TAB_BAR_HEIGHT]),
        },
      ],
    };
  });

  // Layout and shadow sit on the Animated.View. BlurView fills it as a
  // background, clipped to the corner radius by its own wrapper.
  return Platform.OS === 'ios' ? (
    <Animated.View style={[style, animatedTabBarStyle, listShadowStyle()]}>
      <Animated.View style={tailwind.style('absolute inset-0 rounded-[30px] overflow-hidden')}>
        <BlurView {...{ blurAmount, blurType }} style={tailwind.style('flex-1 bg-overlay')} />
      </Animated.View>
      {children}
    </Animated.View>
  ) : (
    <Animated.View style={[style, animatedTabBarStyle, listShadowStyle()]}>
      {children}
    </Animated.View>
  );
};

type ActionItemProps = {
  actionItem: {
    action: string;
    icon: React.ReactNode;
    onPress: () => void;
  };
};

const ActionItem = (props: ActionItemProps) => {
  const { actionItem } = props;
  const { handlers, animatedStyle } = useScaleAnimation();

  const hapticSelection = useHaptic();

  const handleOnPress = () => {
    actionItem.onPress();
    hapticSelection?.();
  };
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        {...handlers}
        hitSlop={{ left: 10, right: 10, bottom: 8, top: 4 }}
        onPress={handleOnPress}
        key={actionItem.action}>
        <Icon size={28} icon={actionItem.icon} />
      </Pressable>
    </Animated.View>
  );
};

export const ActionTabs = () => {
  const { bottom } = useSafeAreaInsets();
  // Reactive width: a module-level Dimensions read went stale on rotation,
  // keeping the bar centered for the portrait width in landscape.
  const { width: screenWidth } = useWindowDimensions();
  const dispatch = useAppDispatch();
  const selectedConversations = useAppSelector(selectSelectedConversations);

  // The one bulk action every role shares. The selection picks the direction: any
  // unread row targets "mark as read"; an all-read selection flips to "mark as unread".
  const markSelectionAsRead = hasAnyUnreadConversation(selectedConversations);
  const handleBulkToggleReadStatus = async () => {
    // Wait for every conversation's thunk to settle, then close the bar. No
    // spinner — per-request failures already surface through the global API
    // error toast, so an extra summary here would just double-toast.
    await Promise.allSettled(
      selectedConversations.map(({ id }) =>
        dispatch(
          markSelectionAsRead
            ? conversationActions.markMessageRead({ conversationId: id })
            : conversationActions.markMessagesUnread({ conversationId: id }),
        ).unwrap(),
      ),
    );
    dispatch(setCurrentState('none'));
  };

  const bulkSelectActions = [
    {
      action: 'toggle_read_status',
      icon: markSelectionAsRead ? <ActionMarkReadIcon /> : <ActionMarkUnreadIcon />,
      onPress: handleBulkToggleReadStatus,
    },
  ];

  // 58px per icon slot + 46px of chrome, derived from the action count so the
  // bar stays sized to what it holds.
  const actionBarWidth = 58 * bulkSelectActions.length + 46;

  return (
    <ActionTabBarBackground
      blurAmount={25}
      blurType={isDarkModeEnabled() ? 'dark' : 'light'}
      style={Platform.select({
        ios: [
          tailwind.style(
            'flex flex-row rounded-[30px] items-center absolute justify-between px-6 py-[15px]',
            `h-[${ACTION_TAB_HEIGHT}px] w-[${actionBarWidth}px] bottom-[${bottom + 8}px] left-[${
              (screenWidth - actionBarWidth) / 2
            }px]`,
          ),
        ],
        android: [
          tailwind.style(
            'flex flex-row rounded-[30px] items-center absolute justify-between px-6 py-[15px] bg-white',
            `h-[${ACTION_TAB_HEIGHT}px] w-[${actionBarWidth}px] bottom-[${bottom + 8}px] left-[${
              (screenWidth - actionBarWidth) / 2
            }px]`,
          ),
        ],
      })}>
      {bulkSelectActions.map(actionItem => {
        return <ActionItem key={actionItem.action} {...{ actionItem }} />;
      })}
    </ActionTabBarBackground>
  );
};

// Resolved at call time so the values track the active palette — dark mode
// swaps the twrnc instance at runtime, and a module-level StyleSheet would
// freeze the light values for the whole session.
const listShadowStyle = () =>
  Platform.select({
    ios: {
      shadowColor: tailwind.color('black'),
      shadowOffset: { width: 0, height: 8 },
      shadowRadius: 10,
      shadowOpacity: 0.25,
    },
    android: {
      elevation: 4,
      backgroundColor: tailwind.color('surface'),
    },
  }) || {};
