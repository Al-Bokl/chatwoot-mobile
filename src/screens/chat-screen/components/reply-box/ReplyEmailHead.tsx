import React, { useState } from 'react';
import { Animated, Text, Pressable } from 'react-native';
import i18n from '@/i18n';

import { TextField } from '@/components-next';
import { isDarkModeEnabled, tailwind } from '@/theme';

type EmailMetaProps = {
  ccEmails: string;
  bccEmails: string;
  toEmails: string;
  onUpdateCC: (ccEmails: string) => void;
  onUpdateBCC: (bccEmails: string) => void;
  onUpdateTo: (toEmails: string) => void;
};

export const ReplyEmailHead = (props: EmailMetaProps) => {
  const { ccEmails, bccEmails, toEmails, onUpdateCC, onUpdateBCC, onUpdateTo } = props;

  const [showBcc, setShowBcc] = useState(false);

  // The stock placeholder step (gray-300) resolves to ~21% lightness in dark —
  // under 2:1 against the reply surface. Gray-600's dark step keeps it legible;
  // light keeps the exact original gray-300.
  const placeholderColor = isDarkModeEnabled()
    ? tailwind.color('text-gray-600')
    : tailwind.color('text-gray-300');

  return (
    <Animated.View style={tailwind.style('flex flex-col mb-2')}>
      <Animated.View
        style={tailwind.style('flex flex-col gap-1 px-3 py-1 border-b border-b-blackA-A3')}>
        {toEmails && (
          <Animated.View style={tailwind.style('flex flex-row items-center gap-1 ')}>
            <Text
              style={tailwind.style(
                'text-md text-gray-950 font-inter-normal-20 tracking-[0.16px] min-w-[30px]',
              )}>
              {i18n.t('CONVERSATION.EMAIL_HEAD.TO')}
            </Text>
            <TextField
              variant="plain"
              containerClassName="flex-1"
              value={toEmails}
              onChangeText={onUpdateTo}
              placeholder={i18n.t('CONVERSATION.EMAILS_PLACEHOLDER')}
              placeholderTextColor={placeholderColor}
            />
          </Animated.View>
        )}
      </Animated.View>
      <Animated.View
        style={tailwind.style(
          'flex flex-row items-center gap-1 py-1 px-3 border-b border-b-blackA-A3',
        )}>
        <Text
          style={tailwind.style(
            'text-md text-gray-950 font-inter-normal-20 tracking-[0.16px] min-w-[30px]',
          )}>
          {i18n.t('CONVERSATION.EMAIL_HEAD.CC')}
        </Text>
        <TextField
          variant="plain"
          containerClassName="flex-1"
          value={ccEmails}
          onChangeText={onUpdateCC}
          placeholder={i18n.t('CONVERSATION.EMAILS_PLACEHOLDER')}
          placeholderTextColor={placeholderColor}
        />
        <Pressable style={tailwind.style('')} onPress={() => setShowBcc(!showBcc)}>
          <Animated.Text style={tailwind.style('text-blue-800')}>
            {i18n.t('CONVERSATION.EMAIL_HEAD.BCC')}
          </Animated.Text>
        </Pressable>
      </Animated.View>
      {showBcc && (
        <Animated.View
          style={tailwind.style(
            'flex flex-row items-center gap-1 px-3 border-b py-1 border-b-blackA-A3',
          )}>
          <Text
            style={tailwind.style(
              'text-md text-gray-950 font-inter-normal-20 tracking-[0.16px] min-w-[30px]',
            )}>
            {i18n.t('CONVERSATION.EMAIL_HEAD.BCC')}
          </Text>
          <TextField
            variant="plain"
            containerClassName="flex-1"
            value={bccEmails}
            onChangeText={onUpdateBCC}
            placeholder={i18n.t('CONVERSATION.EMAILS_PLACEHOLDER')}
            placeholderTextColor={placeholderColor}
          />
        </Animated.View>
      )}
    </Animated.View>
  );
};
