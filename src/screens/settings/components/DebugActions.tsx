import React from 'react';
import { Pressable, Text, Animated, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';

import { showToast } from '@/utils/toastUtils';
import { tailwind } from '@/theme';
import { useHaptic } from '@/utils';
import { useAppSelector } from '@/hooks';
import {
  selectChatwootVersion,
  selectInstallationUrl,
  selectWebSocketUrl,
} from '@/store/settings/settingsSelectors';

import i18n from '@/i18n';

type DebugActionCellProps = {
  item: DebugAction;
  index: number;
  isLastItem: boolean;
};

interface DebugAction {
  key: string;
  label: string;
  value?: string;
}

const DEBUG_ACTIONS: DebugAction[] = [
  {
    key: 'chatwoot_version',
    label: i18n.t('DEBUG.SERVER_VERSION'),
    value: '',
  },
  {
    key: 'installation_url',
    label: i18n.t('DEBUG.INSTALLATION_URL'),
    value: '',
  },
  {
    key: 'web_socket_url',
    label: i18n.t('DEBUG.WEB_SOCKET_URL'),
    value: '',
  },
];

const DebugActionCell = ({ item, index, isLastItem }: DebugActionCellProps) => {
  const installationUrl = useAppSelector(selectInstallationUrl);
  const webSocketUrl = useAppSelector(selectWebSocketUrl);
  const version = useAppSelector(selectChatwootVersion);

  const hapticSelection = useHaptic();

  const handlePress = (item: DebugAction) => {
    const value = debugValue(item.key);
    hapticSelection?.();
    if (value) {
      Clipboard.setString(value);
      showToast({ message: i18n.t('COMMON.COPIED_TO_CLIPBOARD', { value: item.label }) });
    }
  };

  const debugValue = (key: string) => {
    switch (key) {
      case 'installation_url':
        return installationUrl;
      case 'web_socket_url':
        return webSocketUrl;
      case 'chatwoot_version':
        return version;
      default:
        return '';
    }
  };

  return (
    <Pressable onPress={() => handlePress(item)}>
      <Animated.View style={tailwind.style('flex flex-row items-center')}>
        <Animated.View
          style={tailwind.style(
            'flex-1 ml-3 flex-row justify-between py-[11px] pr-3',
            !isLastItem && 'border-b-[1px] border-blackA-A3',
          )}>
          <View>
            <Text
              style={tailwind.style(
                'text-base  text-gray-950 font-inter-420-20 leading-[21px] tracking-[0.16px]',
              )}>
              {item.label}
            </Text>
            <Text
              numberOfLines={2}
              style={tailwind.style(
                'text-sm text-gray-900 font-inter-420-20 leading-[18px] tracking-[0.16px] italic',
              )}>
              {debugValue(item.key)}
            </Text>
          </View>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
};

export const DebugActions = () => (
  <Animated.View style={tailwind.style('py-1 pl-3')}>
    {DEBUG_ACTIONS.map((item, index) => (
      <DebugActionCell
        key={item.key}
        item={item}
        index={index}
        isLastItem={index === DEBUG_ACTIONS.length - 1}
      />
    ))}
  </Animated.View>
);
