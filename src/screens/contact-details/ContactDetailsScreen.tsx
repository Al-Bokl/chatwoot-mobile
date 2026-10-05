import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import camelCase from 'camelcase';

import { TAB_BAR_HEIGHT } from '@/constants';
import {
  CallIcon,
  EmailIcon,
  LocationIcon,
  CompanyIcon,
  MessengerFilledIcon,
  XFilledIcon,
  TelegramFilledIcon,
  InstagramFilledIcon,
  GithubIcon,
  LinkedinIcon,
} from '@/svg-icons';
import { tailwind } from '@/theme';
import { useSafeTopInset } from '@/hooks/useSafeTopInset';
import { AttributeListType, CustomAttribute, GenericListType } from '@/types';

import {
  ContactDetailsScreenHeader,
  ContactBasicActions,
  ContactMetaInformation,
} from './components';
import { AttributeList } from '@/components-next';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { TabBarExcludedScreenParamList } from '@/navigation/tabs/AppTabs';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { useAppSelector } from '@/hooks';
import { getContactCustomAttributes } from '@/store/custom-attribute/customAttributeSlice';
import { selectContactById } from '@/store/contact/contactSelectors';
import { fetchContactById } from '@/store/contact/contactSlice';
import { useAppDispatch } from '@/hooks';
import i18n from '@/i18n';

type ContactDetailsScreenProps = NativeStackScreenProps<
  TabBarExcludedScreenParamList,
  'ContactDetails'
>;

const allSocialMediaProfiles: GenericListType[] = [
  {
    icon: <MessengerFilledIcon />,
    subtitle: 'Facebook',
    title: 'Facebook',
    subtitleType: 'dark',
    key: 'facebook',
    link: 'https://fb.com/',
  },
  {
    icon: <XFilledIcon />,
    subtitle: 'Twitter',
    title: 'Twitter',
    subtitleType: 'dark',
    key: 'twitter',
    link: 'https://x.com/',
  },
  {
    icon: <GithubIcon />,
    subtitle: 'Github',
    title: 'Github',
    subtitleType: 'dark',
    key: 'github',
    link: 'https://github.com/',
  },
  {
    icon: <LinkedinIcon />,
    subtitle: 'Linkedin',
    title: 'Linkedin',
    subtitleType: 'dark',
    key: 'linkedin',
    link: 'https://linkedin.com/in/',
  },
  {
    icon: <InstagramFilledIcon />,
    subtitle: 'Instagram',
    title: 'Instagram',
    subtitleType: 'dark',
    key: 'instagram',
    link: 'https://instagram/',
  },
  {
    icon: <TelegramFilledIcon />,
    subtitle: 'Telegram',
    title: 'Telegram',
    subtitleType: 'dark',
    key: 'telegram',
    link: 'https://t.me/',
  },
];

const processContactAttributes = (
  attributes: CustomAttribute[],
  customAttributes: Record<string, string>,
  filterCondition: (key: string, custom: Record<string, string>) => boolean,
) => {
  if (!attributes.length || !customAttributes) {
    return [];
  }

  return attributes.reduce<(CustomAttribute & { value: string })[]>((result, attribute) => {
    const { attributeKey } = attribute;
    const meetsCondition = filterCondition(camelCase(attributeKey), customAttributes);

    if (meetsCondition) {
      result.push({
        ...attribute,
        value: customAttributes[camelCase(attributeKey)] ?? '',
      });
    }

    return result;
  }, []);
};

const ContactDetailsScreen = (props: ContactDetailsScreenProps) => {
  // Clamped top padding instead of SafeAreaView edges=['top']: the native view's
  // padding comes from a draw-gated measure that can cache a transient 0 on
  // Android cold start and never self-corrects while the screen is idle.
  const safeTopInset = useSafeTopInset();
  const { conversationId, contactId: routeContactId } = props.route.params;

  const conversation = useAppSelector(state =>
    conversationId ? selectConversationById(state, conversationId) : null,
  );

  const contactIdFromConversation = conversation?.meta?.sender?.id;
  const contactId = routeContactId || contactIdFromConversation;

  const emailFromConversation = conversation?.meta?.sender?.email;
  const nameFromConversation = conversation?.meta?.sender?.name;
  const thumbnailFromConversation = conversation?.meta?.sender?.thumbnail;

  const contact = useAppSelector(state => (contactId ? selectContactById(state, contactId) : null));

  // The conversation payload only carries a meta.sender snapshot of the
  // contact; refetch the full record on open (the web contact page does the
  // same) so phone/email/custom attributes are not stale. Silent on failure:
  // the snapshot already on screen stays authoritative until an update event.
  const dispatch = useAppDispatch();
  useEffect(() => {
    if (contactId) {
      dispatch(fetchContactById(contactId)).catch(() => {});
    }
  }, [contactId, dispatch]);

  const {
    name: contactName,
    thumbnail: contactThumbnail,
    phoneNumber,
    email: contactEmail,
  } = contact || {};

  const email = emailFromConversation || contactEmail;
  const name = nameFromConversation || contactName;
  const thumbnail = thumbnailFromConversation || contactThumbnail;

  const {
    city,
    country,
    description,
    location = '',
    companyName = '',
    socialProfiles,
    twitterScreenName,
    telegramUsername,
  } = contact?.additionalAttributes || {};

  const contactCustomAttributes = useAppSelector(getContactCustomAttributes);

  const usedContactCustomAttributes = processContactAttributes(
    contactCustomAttributes,
    contact?.customAttributes || {},
    (key, custom) => key in custom,
  );

  const socialMediaProfiles = {
    twitter: twitterScreenName,
    telegram: telegramUsername,
    ...(socialProfiles || {}),
  };

  const hasContactCustomAttributes = usedContactCustomAttributes.length > 0;

  const socialMediaDetails = allSocialMediaProfiles
    .filter(profile => socialMediaProfiles?.[profile.key as keyof typeof socialMediaProfiles])
    .map(profile => ({
      ...profile,
      subtitle: `${profile.link}${socialMediaProfiles?.[profile.key as keyof typeof socialMediaProfiles]}`,
      type: 'link',
    }));

  const fullLocation = location || [city, country].filter(Boolean).join(', ') || null;

  const userDetails: GenericListType[] = [
    {
      icon: <LocationIcon />,
      subtitle: fullLocation || i18n.t('CONTACT_DETAILS.VALUE_UNAVAILABLE'),
      title: i18n.t('CONTACT_DETAILS.LOCATION'),
      subtitleType: 'dark',
    },
    {
      icon: <CallIcon />,
      subtitle: phoneNumber || i18n.t('CONTACT_DETAILS.VALUE_UNAVAILABLE'),
      title: i18n.t('CONTACT_DETAILS.PHONE'),
      subtitleType: 'dark',
    },
    {
      icon: <EmailIcon />,
      subtitle: email || i18n.t('CONTACT_DETAILS.VALUE_UNAVAILABLE'),
      title: i18n.t('CONTACT_DETAILS.EMAIL'),
      subtitleType: 'dark',
    },
    {
      icon: <CompanyIcon />,
      subtitle: companyName || i18n.t('CONTACT_DETAILS.VALUE_UNAVAILABLE'),
      title: i18n.t('CONTACT_DETAILS.COMPANY'),
      subtitleType: 'dark',
    },
  ];

  const allDetails = [...userDetails, ...socialMediaDetails];

  return (
    <View style={[tailwind.style('flex-1 bg-white'), { paddingTop: safeTopInset }]}>
      <ContactDetailsScreenHeader
        name={name || contactName || ''}
        thumbnail={thumbnail || contactThumbnail || ''}
        bio={description || ''}
      />
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={tailwind.style(`pb-[${TAB_BAR_HEIGHT}]`)}>
        {email || phoneNumber ? (
          <Animated.View style={tailwind.style('mt-[23px] px-4')}>
            <ContactBasicActions phoneNumber={phoneNumber || ''} email={email || ''} />
          </Animated.View>
        ) : null}
        <Animated.View style={tailwind.style('pt-10')}>
          <AttributeList list={allDetails as AttributeListType[]} />
        </Animated.View>
        {hasContactCustomAttributes && (
          <Animated.View style={tailwind.style('pt-10')}>
            <ContactMetaInformation attributes={usedContactCustomAttributes} />
          </Animated.View>
        )}
      </Animated.ScrollView>
    </View>
  );
};

export default ContactDetailsScreen;
