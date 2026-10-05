import React from 'react';
import { Pressable } from 'react-native';
import Animated from 'react-native-reanimated';

import { SearchBar } from '@/components-next/common/search';
import { DirectionalBackIcon } from '@/components-next/common/DirectionalIcons';
import { tailwind } from '@/theme';
import { ScreenStatusBar } from '@/components-next/common';
import i18n from 'i18n';

interface SearchHeaderProps {
  searchText: string;
  isLoading: boolean;
  onSearchChange: (text: string) => void;
  onClear: () => void;
  onBackPress: () => void;
}

export function SearchHeader({
  searchText,
  isLoading,
  onSearchChange,
  onClear,
  onBackPress,
}: SearchHeaderProps) {
  return (
    <>
      <ScreenStatusBar />
      <Animated.View style={tailwind.style('pt-2 pb-[12px] border-b border-b-blackA-A3')}>
        <Animated.View
          style={[
            tailwind.style('flex flex-row items-center gap-2'),
            // Logical spacing so the leading/trailing paddings mirror in RTL.
            { paddingStart: 16, paddingEnd: 8 },
          ]}>
          <Pressable
            hitSlop={8}
            style={tailwind.style('h-6 w-6 flex justify-center items-start')}
            onPress={onBackPress}
            accessibilityRole="button"
            accessibilityLabel={i18n.t('A11Y.BACK')}>
            <DirectionalBackIcon size={24} />
          </Pressable>
          <Animated.View style={tailwind.style('flex-1')}>
            <SearchBar
              placeholder={i18n.t('SEARCH.PLACEHOLDER')}
              autoFocus
              value={searchText}
              onChangeText={onSearchChange}
              isLoading={isLoading}
              onClear={onClear}
            />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </>
  );
}
