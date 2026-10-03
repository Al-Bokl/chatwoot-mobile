import React from 'react';
import { Pressable, Platform } from 'react-native';
import Animated from 'react-native-reanimated';

import { DirectionalRowCaret } from '@/components-next/common/DirectionalIcons';
import { tailwind } from '@/theme';
import { GenericListType } from '@/types';
import { Icon } from '@/components-next/common/icon';

// Logical (start/end) spacing: physical pl-/pr-/ml- classes never mirror,
// which left titles and icons flush against the leading edge in RTL. RN
// resolves these against the layout direction, so LTR rendering is unchanged.
const sectionTitleSpacing = { paddingStart: 16 };
const rowLeadingSpacing = { paddingStart: 12 };
const iconTextGap = { marginStart: 12 };
const rowTrailingSpacing = { paddingEnd: 12 };

type GenericListProps = {
  sectionTitle?: string;
  list: GenericListType[];
};

type ListItemProps = {
  listItem: GenericListType;
  index: number;
  isLastItem: boolean;
};

const ListItem = (props: ListItemProps) => {
  const { listItem, index, isLastItem } = props;

  return (
    <Pressable
      onPress={() => listItem.onPressListItem && listItem.onPressListItem()}
      key={index}
      style={({ pressed }) => [
        tailwind.style(
          pressed ? 'bg-gray-100' : '',
          index === 0 ? 'rounded-t-[13px]' : '',
          isLastItem ? 'rounded-b-[13px]' : '',
        ),
      ]}>
      <Animated.View style={[tailwind.style('flex flex-row items-center'), rowLeadingSpacing]}>
        {listItem.icon ? (
          <Animated.View>
            <Icon icon={listItem.icon} size={24} />
          </Animated.View>
        ) : null}
        <Animated.View
          style={[
            tailwind.style(
              'flex-1 flex-row items-center justify-between py-[11px]',
              !isLastItem ? 'border-b-[1px] border-b-blackA-A3' : '',
            ),
            listItem.icon ? iconTextGap : null,
          ]}>
          <Animated.View>
            <Animated.Text
              style={tailwind.style(
                'text-base font-inter-420-20 leading-[22px] tracking-[0.16px] text-gray-950',
              )}>
              {listItem.title}
            </Animated.Text>
          </Animated.View>
          <Animated.View style={[tailwind.style('flex flex-row items-center'), rowTrailingSpacing]}>
            <Animated.Text
              style={tailwind.style(
                'text-base font-inter-normal-20 leading-[22px] tracking-[0.16px]',
                listItem.subtitleType === 'light' ? 'text-gray-900' : 'text-gray-950',
              )}>
              {listItem.subtitle}
            </Animated.Text>
            {listItem.hasChevron ? <DirectionalRowCaret size={20} /> : null}
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
};

export const SettingsList = (props: GenericListProps) => {
  const { list, sectionTitle } = props;

  return (
    <Animated.View>
      {sectionTitle ? (
        <Animated.View style={[tailwind.style('pb-3'), sectionTitleSpacing]}>
          <Animated.Text
            style={tailwind.style(
              'text-sm font-inter-medium-24 leading-[16px] tracking-[0.32px] text-gray-700',
            )}>
            {sectionTitle}
          </Animated.Text>
        </Animated.View>
      ) : null}
      <Animated.View style={[tailwind.style('rounded-[13px] mx-4 bg-white'), listShadowStyle()]}>
        {list.map(
          (listItem, index) =>
            !listItem.disabled && (
              <ListItem
                key={index}
                {...{ listItem, index }}
                isLastItem={index === list.length - 1}
              />
            ),
        )}
      </Animated.View>
    </Animated.View>
  );
};
// Resolved at call time so the values track the active palette — dark mode
// swaps the twrnc instance at runtime, and a module-level StyleSheet would
// freeze the light values for the whole session.
const listShadowStyle = () =>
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
