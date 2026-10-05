import React, { useMemo } from 'react';
import { Alert, Linking, Platform, Pressable, Text } from 'react-native';
import {
  pick,
  types as documentPickerTypes,
  errorCodes as documentPickerErrorCodes,
  isErrorWithCode,
  type DocumentPickerResponse,
} from '@react-native-documents/picker';
import { Asset, launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { PERMISSIONS, request, RESULTS } from 'react-native-permissions';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { updateAttachments } from '@/store/conversation/sendMessageSlice';
import { useChatWindowContext, useRefsContext } from '@/context';
import { AttachFileIcon, CameraIcon, PhotosIcon, WhatsAppMonochromeIcon } from '@/svg-icons';
import { tailwind } from '@/theme';
import { isAWhatsAppChannel, useHaptic, useScaleAnimation } from '@/utils';
import { Icon } from '@/components-next/common';
import { MAXIMUM_FILE_UPLOAD_SIZE } from '@/constants';
import i18n from '@/i18n';
import { showToast } from '@/utils/toastUtils';
import type { AppDispatch } from '@/store';
import { findFileSize } from '@/utils/fileUtils';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { selectInboxById } from '@/store/inbox/inboxSelectors';

export const handleOpenPhotosLibrary = async (dispatch: AppDispatch) => {
  // Single-select: the composer payload carries one file, so letting the picker
  // return more would silently drop every attachment after the first.
  const pickedAssets = await launchImageLibrary({
    quality: 1,
    selectionLimit: 1,
    mediaType: 'mixed',
    presentationStyle: 'formSheet',
  });
  if (pickedAssets.didCancel) {
  } else if (pickedAssets.errorCode) {
    Alert.alert(
      i18n.t('PERMISSIONS.TITLE'),
      pickedAssets.errorMessage || i18n.t('PERMISSIONS.PHOTO_LIBRARY_BODY'),
      [
        {
          text: i18n.t('PERMISSIONS.CANCEL'),
          style: 'cancel',
        },
        {
          text: i18n.t('PERMISSIONS.OPEN_SETTINGS'),
          onPress: () => {
            // Open app settings
            Linking.openSettings();
          },
        },
      ],
      { cancelable: false },
    );
  } else {
    if (pickedAssets.assets && pickedAssets.assets?.length > 0) {
      validateFileAndSetAttachments(dispatch, pickedAssets.assets[0]);
    } else {
      // Picker closed cleanly but handed back nothing usable.
      showToast({ message: i18n.t('ATTACHMENTS.IMAGE_ATTACH_FAILED') });
    }
  }
};

const handleLaunchCamera = async (dispatch: AppDispatch) => {
  request(Platform.OS === 'ios' ? PERMISSIONS.IOS.CAMERA : PERMISSIONS.ANDROID.CAMERA).then(
    async result => {
      if (RESULTS.BLOCKED === result) {
        Alert.alert(
          i18n.t('PERMISSIONS.TITLE'),
          i18n.t('PERMISSIONS.CAMERA_BODY'),
          [
            {
              text: i18n.t('PERMISSIONS.CANCEL'),
              style: 'cancel',
            },
            {
              text: i18n.t('PERMISSIONS.OPEN_SETTINGS'),
              onPress: () => {
                // Open app settings
                Linking.openSettings();
              },
            },
          ],
          { cancelable: false },
        );
      } else if (RESULTS.DENIED === result) {
        // Denied for this launch only — the user tapped "Don't Allow" on the prompt.
        showToast({ message: i18n.t('ATTACHMENTS.CAMERA_PERMISSION_DENIED') });
      } else if (RESULTS.UNAVAILABLE === result) {
        showToast({ message: i18n.t('ATTACHMENTS.CAMERA_UNAVAILABLE') });
      }
      if (RESULTS.GRANTED === result) {
        const imageResult = await launchCamera({
          presentationStyle: 'formSheet',
          mediaType: 'mixed',
        });
        if (imageResult.didCancel) {
        } else if (imageResult.errorCode) {
          showToast({ message: i18n.t('ATTACHMENTS.IMAGE_ATTACH_FAILED') });
        } else {
          if (imageResult.assets && imageResult.assets?.length > 0) {
            validateFileAndSetAttachments(dispatch, imageResult.assets[0]);
          } else {
            showToast({ message: i18n.t('ATTACHMENTS.IMAGE_ATTACH_FAILED') });
          }
        }
      }
    },
  );
};

/**
 * Doing this so that the our Store Object Attachments is of single type - Asset from Image Picker Library
 * The function `mapObject` takes an object of type `DocumentPickerResponse` and returns an array of
 * `Asset` objects with properties `fileName`, `fileSize`, `type`, and `uri`.
 * @param {DocumentPickerResponse} originalObject - The originalObject parameter is of type
 * DocumentPickerResponse.
 * @returns The function `mapObject` is returning an array of `Asset` objects.
 */
const mapObject = (originalObject: DocumentPickerResponse): Asset[] => {
  return [
    {
      fileName: originalObject.name || '',
      fileSize: originalObject.size || 0,
      type: originalObject.type || '',
      uri: originalObject.uri || '',
    },
  ];
};

const handleAttachFile = async (dispatch: AppDispatch) => {
  try {
    const result = await pick({
      type: [
        documentPickerTypes.allFiles,
        documentPickerTypes.images,
        documentPickerTypes.plainText,
        documentPickerTypes.audio,
        documentPickerTypes.pdf,
        documentPickerTypes.zip,
        documentPickerTypes.csv,
        documentPickerTypes.doc,
        documentPickerTypes.docx,
        documentPickerTypes.ppt,
        documentPickerTypes.pptx,
        documentPickerTypes.xls,
        documentPickerTypes.xlsx,
      ],
      presentationStyle: 'formSheet',
    });
    // Single file: the composer payload carries one attachment at a time.
    if (!result || result.length === 0) {
      showToast({ message: i18n.t('ATTACHMENTS.FILE_ATTACH_FAILED') });
      return;
    }
    const file = mapObject(result[0])[0];
    validateFileAndSetAttachments(dispatch, file);
  } catch (err) {
    if (isErrorWithCode(err) && err.code === documentPickerErrorCodes.OPERATION_CANCELED) {
      // User cancelled the picker — not an error, stay quiet.
    } else {
      showToast({ message: i18n.t('ATTACHMENTS.FILE_ATTACH_FAILED') });
    }
  }
};

const ADD_MENU_OPTIONS = [
  {
    id: 'photos',
    icon: <PhotosIcon />,
    titleKey: 'CONVERSATION_ATTACHMENT.OPTIONS.PHOTOS',
    handlePress: handleOpenPhotosLibrary,
  },
  {
    id: 'camera',
    icon: <CameraIcon />,
    titleKey: 'CONVERSATION_ATTACHMENT.OPTIONS.CAMERA',
    handlePress: handleLaunchCamera,
  },
  {
    id: 'attach_file',
    icon: <AttachFileIcon />,
    titleKey: 'CONVERSATION_ATTACHMENT.OPTIONS.ATTACH_FILE',
    handlePress: handleAttachFile,
  },
];

const TEMPLATES_MENU_OPTION = {
  id: 'whatsapp_templates',
  icon: <WhatsAppMonochromeIcon />,
  titleKey: 'CONVERSATION_ATTACHMENT.OPTIONS.WHATSAPP_TEMPLATES',
  handlePress: async () => {},
};

export const validateFileAndSetAttachments = async (dispatch: AppDispatch, attachment: Asset) => {
  const { fileSize } = attachment;
  if (findFileSize(fileSize ?? 0) <= MAXIMUM_FILE_UPLOAD_SIZE) {
    dispatch(updateAttachments([attachment]));
  } else {
    showToast({ message: i18n.t('CONVERSATION.FILE_SIZE_LIMIT') });
  }
};

type MenuOptionProps = {
  index: number;
  menuOption: (typeof ADD_MENU_OPTIONS)[0];
};

const MenuOption = (props: MenuOptionProps) => {
  const { index, menuOption } = props;
  const dispatch = useAppDispatch();
  const { whatsAppTemplatesSheetRef } = useRefsContext();

  const { animatedStyle, handlers } = useScaleAnimation();
  const hapticSelection = useHaptic();

  const handlePress = () => {
    hapticSelection?.();
    menuOption?.handlePress(dispatch);
    if (menuOption.id === 'whatsapp_templates') {
      whatsAppTemplatesSheetRef.current?.present();
    }
  };

  return (
    <Animated.View style={[tailwind.style('mb-3'), animatedStyle]}>
      <Pressable onPress={handlePress} {...handlers}>
        <Animated.View key={index} style={[tailwind.style('flex-row items-center justify-start')]}>
          <Animated.View style={tailwind.style('p-2')}>
            <Icon icon={menuOption.icon} size={24} />
          </Animated.View>
          <Text
            style={tailwind.style(
              'text-base font-inter-normal-20 leading-[18px] tracking-[0.24px] text-gray-950 pl-5',
            )}>
            {i18n.t(menuOption.titleKey)}
          </Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
};

export const CommandOptionsMenu = () => {
  const { bottom } = useSafeAreaInsets();
  const isAndroid = Platform.OS === 'android';
  const { conversationId } = useChatWindowContext();
  const conversation = useAppSelector(state => selectConversationById(state, conversationId));
  const inboxId = conversation?.inboxId;
  const inbox = useAppSelector(state => (inboxId ? selectInboxById(state, inboxId) : undefined));

  const menuOptions = useMemo(() => {
    if (inbox && isAWhatsAppChannel(inbox)) {
      return [...ADD_MENU_OPTIONS, TEMPLATES_MENU_OPTION];
    }
    return ADD_MENU_OPTIONS;
  }, [inbox]);

  const perItemHeight = isAndroid ? 53 : 44;
  const containerHeight = perItemHeight * menuOptions.length + (bottom === 0 ? 16 : bottom);

  return (
    <Animated.View
      entering={SlideInDown.springify().mass(1).damping(29).stiffness(140)}
      exiting={SlideOutDown.springify().mass(1).damping(29).stiffness(140)}
      style={tailwind.style('mx-1 pt-2 items-start', `h-[${containerHeight}px]`)}>
      {menuOptions.map((menuOption, index) => {
        return <MenuOption key={menuOption.id} {...{ menuOption, index }} />;
      })}
    </Animated.View>
  );
};
