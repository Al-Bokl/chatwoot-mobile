import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { tailwind } from '@/theme';
import { Icon } from '@/components-next';
import { PlayIcon } from '@/svg-icons/list-icons/Play';
import type { MessageReferral } from '@/types';
import i18n from '@/i18n';
import { openURL } from '@/utils/urlUtils';
import { getReferralMediaUrl, getReferralSourceUrl, isVideoReferral } from '@/utils/referralUtils';

export type ReferralCardProps = {
  referral: MessageReferral;
};

/**
 * Channel-agnostic ad-referral card (web parity with `WhatsappReferral.vue`).
 * Renders above the message bubble for incoming messages carrying
 * `content_attributes.referral` — Facebook Messenger CTM ads today, WhatsApp
 * CTWA referrals unchanged through the same path. Missing fields are simply
 * omitted; an unsafe/missing `sourceUrl` drops the link while text still
 * renders; a failed image hides the media but keeps the card.
 */
export const ReferralCard = (props: ReferralCardProps) => {
  const { referral } = props;
  const [hasMediaError, setHasMediaError] = useState(false);

  const sourceUrl = getReferralSourceUrl(referral);
  const mediaUrl = getReferralMediaUrl(referral);
  const showMedia = !!mediaUrl && !hasMediaError;
  const isVideo = isVideoReferral(referral);

  const handlePress = () => {
    if (sourceUrl) {
      openURL({ URL: sourceUrl });
    }
  };

  return (
    <View
      testID="referral-card"
      style={tailwind.style(
        'w-[300px] max-w-full overflow-hidden rounded-xl border border-blackA-A3 bg-white',
      )}>
      <Pressable
        testID="referral-card-link"
        accessibilityRole={sourceUrl ? 'link' : undefined}
        onPress={sourceUrl ? handlePress : undefined}>
        {showMedia ? (
          <View
            testID="referral-card-media-wrap"
            style={tailwind.style('relative h-[168px] w-full bg-gray-100')}>
            <Image
              testID="referral-card-media"
              source={{ uri: mediaUrl }}
              accessibilityLabel={referral.headline || i18n.t('CONVERSATION.AD_REFERRAL.AD')}
              style={tailwind.style('h-full w-full')}
              resizeMode="cover"
              onError={() => setHasMediaError(true)}
            />
            {isVideo ? (
              <View
                testID="referral-card-play-badge"
                style={tailwind.style('absolute inset-0 items-center justify-center')}>
                <View style={tailwind.style('h-10 w-10 rounded-full bg-white')}>
                  <Icon icon={<PlayIcon />} size={40} />
                </View>
              </View>
            ) : null}
          </View>
        ) : null}
        <View style={tailwind.style('p-2.5')}>
          <Text
            testID="referral-card-label"
            style={tailwind.style('text-cxs font-inter-420-20 tracking-[0.32px] text-gray-700')}>
            {i18n.t('CONVERSATION.AD_REFERRAL.AD')}
          </Text>
          {referral.headline ? (
            <Text
              testID="referral-card-headline"
              style={tailwind.style(
                'pt-1 text-[15px] font-inter-normal-20 leading-[20px] text-gray-950',
              )}>
              {referral.headline}
            </Text>
          ) : null}
          {referral.body ? (
            <Text
              testID="referral-card-body"
              numberOfLines={3}
              style={tailwind.style(
                'pt-1 text-sm font-inter-normal-20 leading-[20px] text-gray-700',
              )}>
              {referral.body}
            </Text>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
};
