import React from 'react';
import { ImageSourcePropType, Keyboard, Pressable } from 'react-native';
import Animated from 'react-native-reanimated';

import { Avatar, Icon } from '@/components-next';
import { SLAIcon } from '@/svg-icons';
import { DirectionalBackIcon } from '@/components-next/common/DirectionalIcons';
import { Sheet } from '@/components-next/common/sheet/Sheet';
import { tailwind } from '@/theme';
import { SLAEvent } from '@/types/common';
import { useRefsContext } from '@/context';
import { SlaEvents } from './SlaEvents';

type ChatHeaderProps = {
  name: string;
  imageSrc: ImageSourcePropType;
  isSlaMissed?: boolean;
  hasSla?: boolean;
  slaEvents?: SLAEvent[];
  statusText?: string;
  onBackPress: () => void;
  onContactDetailsPress: () => void;
};

export const ChatHeader = ({
  name,
  imageSrc,
  slaEvents,
  isSlaMissed,
  hasSla,
  statusText,
  onBackPress,
  onContactDetailsPress,
}: ChatHeaderProps) => {
  const { slaEventsSheetRef } = useRefsContext();

  const toggleSlaEventsSheet = () => {
    if (slaEvents?.length) {
      Keyboard.dismiss();
      slaEventsSheetRef.current?.present();
    }
  };

  return (
    <Animated.View style={[tailwind.style('border-b-[1px] border-b-blackA-A3')]}>
      <Animated.View style={tailwind.style('flex flex-row justify-between items-center px-4 py-2')}>
        <Animated.View style={tailwind.style('flex-1 flex-row gap-2 items-center justify-center')}>
          <Pressable
            hitSlop={8}
            style={tailwind.style('h-8 w-8 flex  justify-center items-start')}
            onPress={onBackPress}>
            <DirectionalBackIcon size={24} />
          </Pressable>
          <Pressable
            onPress={onContactDetailsPress}
            style={tailwind.style('flex flex-row items-center flex-1')}>
            <Avatar size="xl" src={imageSrc} name={name} />
            <Animated.View style={tailwind.style('pl-2')}>
              <Animated.Text
                numberOfLines={1}
                style={tailwind.style(
                  'text-[17px] font-inter-medium-24 tracking-[0.32px] text-gray-950',
                )}>
                {name}
              </Animated.Text>
            </Animated.View>
          </Pressable>
        </Animated.View>

        <Animated.View
          style={tailwind.style('flex flex-row flex-1 justify-end items-center gap-4')}>
          {hasSla && (
            <Pressable hitSlop={8} onPress={toggleSlaEventsSheet}>
              <Icon
                icon={
                  <SLAIcon
                    color={
                      (isSlaMissed
                        ? tailwind.color('slaMissed')
                        : tailwind.color('slaNeutral')) as string
                    }
                  />
                }
                size={24}
              />
            </Pressable>
          )}
        </Animated.View>
      </Animated.View>
      <Sheet ref={slaEventsSheetRef} detents={[0.36]}>
        <SlaEvents slaEvents={slaEvents} statusText={statusText ?? ''} />
      </Sheet>
    </Animated.View>
  );
};
