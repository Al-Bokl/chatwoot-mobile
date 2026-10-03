import React from 'react';
import { Pressable } from 'react-native';
import Animated from 'react-native-reanimated';

import { Icon } from '@/components-next/common';
import { TickIcon } from '@/svg-icons';
import { tailwind } from '@/theme';
import i18n from '@/i18n';
import { Theme } from '@/types';

const THEME_OPTIONS: { key: Theme; labelKey: string }[] = [
  { key: 'system', labelKey: 'SETTINGS.THEME_SYSTEM' },
  { key: 'light', labelKey: 'SETTINGS.THEME_LIGHT' },
  { key: 'dark', labelKey: 'SETTINGS.THEME_DARK' },
];

export const ThemeList = ({
  currentTheme,
  onChangeTheme,
}: {
  currentTheme: Theme;
  onChangeTheme: (theme: Theme) => void;
}) => (
  <Animated.View style={tailwind.style('pt-1 pb-4 pl-2')}>
    {THEME_OPTIONS.map(option => {
      const isSelected = option.key === currentTheme;
      return (
        <Pressable
          key={option.key}
          onPress={() => onChangeTheme(option.key)}
          style={tailwind.style('flex flex-row items-center justify-between py-3 pr-4')}>
          <Animated.View style={tailwind.style('flex flex-row items-center flex-1')}>
            <Animated.Text style={tailwind.style('text-base text-gray-950')}>
              {i18n.t(option.labelKey)}
            </Animated.Text>
          </Animated.View>
          {isSelected && <Icon icon={<TickIcon />} size={20} />}
        </Pressable>
      );
    })}
  </Animated.View>
);
