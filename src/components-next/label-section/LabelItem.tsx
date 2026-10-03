import React from 'react';
import { Platform } from 'react-native';
import Animated from 'react-native-reanimated';

import { tailwind } from '@/theme';
import { Label } from '@/types';

type LabelItemProps = {
  item: Label;
  index: number;
};

export const LabelItem = (props: LabelItemProps) => {
  const { item } = props;
  return (
    <Animated.View
      style={[
        labelShadowStyle(),
        tailwind.style('flex flex-row items-center bg-white px-3 py-[7px] rounded-lg mr-2 mt-3'),
      ]}>
      <Animated.View style={tailwind.style('h-2 w-2 rounded-full', `bg-[${item.color}]`)} />
      <Animated.Text
        style={tailwind.style(
          'text-md font-inter-normal-20 leading-[17px] tracking-[0.32px] pl-1.5 text-gray-950',
        )}>
        {item.title}
      </Animated.Text>
    </Animated.View>
  );
};

// Resolved at call time so the values track the active palette — dark mode
// swaps the twrnc instance at runtime, and a module-level StyleSheet would
// freeze the light values for the whole session.
const labelShadowStyle = () =>
  Platform.select({
    ios: {
      shadowColor: tailwind.color('shadow'),
      shadowOffset: { width: 0, height: 0.15 },
      shadowRadius: 2,
      shadowOpacity: 0.35,
      elevation: 2,
    },
    android: {
      elevation: 4,
      backgroundColor: tailwind.color('surface'),
    },
  }) || {};
