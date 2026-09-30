import React from 'react';
import { ViewStyle } from 'react-native';

import { useAppSelector } from '@/hooks';
import { selectIsRTL } from '@/store/settings/settingsSelectors';
import { CaretLeft, CaretRight, ChevronLeft, ChevronRight } from '@/svg-icons';

import { Icon } from './icon';

type DirectionalIconProps = {
  size?: number;
  style?: ViewStyle;
};

/**
 * Back-navigation chevron: points toward the visual start in both directions.
 */
export const DirectionalBackIcon = ({ size = 24, style }: DirectionalIconProps) => {
  const isRTL = useAppSelector(selectIsRTL);
  return <Icon icon={isRTL ? <ChevronRight /> : <ChevronLeft />} size={size} style={style} />;
};

/**
 * Row-disclosure caret: points toward the visual end in both directions.
 */
export const DirectionalRowCaret = ({ size = 20, style }: DirectionalIconProps) => {
  const isRTL = useAppSelector(selectIsRTL);
  return <Icon icon={isRTL ? <CaretLeft /> : <CaretRight />} size={size} style={style} />;
};
