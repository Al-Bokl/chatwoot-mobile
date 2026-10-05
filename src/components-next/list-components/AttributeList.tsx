import React, { useMemo } from 'react';
import { Platform, Pressable } from 'react-native';
import Animated from 'react-native-reanimated';
import Clipboard from '@react-native-clipboard/clipboard';
import * as Sentry from '@sentry/react-native';

import { tailwind } from '@/theme';
import { AttributeListType } from '@/types';
import { Icon } from '@/components-next/common';
import { DirectionalRowCaret } from '@/components-next/common/DirectionalIcons';
import { showToast } from '@/utils/toastUtils';
import { formatAttributeValue } from '@/utils/attributeUtils';
import { formatDateTime } from '@/utils/dateTimeUtils';

import i18n from '@/i18n';

type AttributeItemProps = {
  listItem: AttributeListType;
  index: number;
  isLastItem: boolean;
};

const AttributeItem = (props: AttributeItemProps) => {
  const { listItem, index, isLastItem } = props;

  const handlePress = () => {
    if (formattedValue) {
      try {
        Clipboard.setString(formattedValue);
        showToast({ message: i18n.t('COMMON.COPIED_TO_CLIPBOARD', { value: listItem.title }) });
      } catch (error) {
        Sentry.captureException(error);
      }
    }
  };

  const formattedDate = useMemo(() => {
    return listItem.subtitle ? formatDateTime(listItem.subtitle, 'date') : '';
  }, [listItem.subtitle]);

  const formattedValue = useMemo(() => {
    if (listItem.type === 'date') {
      return formattedDate;
    }
    if (listItem.type === 'checkbox') {
      return i18n.t(listItem.subtitle ? 'COMMON.YES' : 'COMMON.NO');
    }
    return formatAttributeValue(listItem.subtitle);
  }, [listItem.type, listItem.subtitle, formattedDate]);

  return (
    <Pressable
      onPress={handlePress}
      key={index}
      style={({ pressed }) => [
        tailwind.style(
          pressed ? 'bg-gray-100' : '',
          index === 0 ? 'rounded-t-[13px]' : '',
          isLastItem ? 'rounded-b-[13px]' : '',
        ),
      ]}>
      <Animated.View style={tailwind.style('flex flex-row items-center px-3')}>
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
            listItem.icon ? { marginStart: 12 } : null,
          ]}>
          <Animated.View>
            <Animated.Text
              style={tailwind.style(
                'text-base font-inter-420-20 leading-[22px] tracking-[0.16px] text-gray-950',
              )}>
              {listItem.title}
            </Animated.Text>
          </Animated.View>
          <Animated.View style={tailwind.style('flex flex-row items-center max-w-[200px]')}>
            <Animated.Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={tailwind.style(
                'text-base font-inter-normal-20 leading-[22px] tracking-[0.16px] overflow-hidden',
                listItem.subtitleType === 'light' ? 'text-gray-900' : 'text-gray-950',
                listItem.type === 'link' ? 'text-blue-800 underline' : '',
              )}>
              {formattedValue}
            </Animated.Text>
            {listItem.hasChevron ? <DirectionalRowCaret size={20} /> : null}
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
};

type AttributeListProps = {
  sectionTitle?: string;
  list: AttributeListType[];
};
export const AttributeList = (props: AttributeListProps) => {
  const { list, sectionTitle } = props;

  return (
    <Animated.View>
      {sectionTitle ? (
        <Animated.View style={[tailwind.style('pb-3'), { paddingStart: 16 }]}>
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
            !listItem.disabled &&
            listItem.subtitle !== undefined &&
            listItem.subtitle !== null && (
              <AttributeItem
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
