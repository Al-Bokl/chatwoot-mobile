import React from 'react';
import Svg, { Path } from 'react-native-svg';

type ForwardIconProps = {
  stroke?: string;
};

export const ForwardIcon = ({ stroke = '#858585' }: ForwardIconProps) => {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 6L20 11L15 16M20 11H9C6.7909 11 5 12.7909 5 15V18"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
};
