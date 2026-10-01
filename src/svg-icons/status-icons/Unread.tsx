import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

import { IconProps } from '../../types';

export const UnreadIcon = ({ stroke = '#858585', strokeWidth = '1.5' }: IconProps): JSX.Element => {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 24 24" fill="none">
      <Path
        d="M20.444 9.778V7.111a1.778 1.778 0 0 0-1.777-1.778H4.444a1.778 1.778 0 0 0-1.777 1.778v9.778a1.778 1.778 0 0 0 1.777 1.778h8.889"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="m2.667 7.111 9.333 6.222 6.222-4.148"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="19.111" cy="17.778" r="3.111" fill={stroke} stroke="none" />
    </Svg>
  );
};
