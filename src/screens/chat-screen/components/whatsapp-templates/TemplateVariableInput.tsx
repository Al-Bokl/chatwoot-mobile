import React from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';

import { TextField } from '@/components-next';
import { tailwind } from '@/theme';

type TemplateVariableInputProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  isFocused: boolean;
  onFocus: () => void;
  onBlur: () => void;
};

const TemplateVariableInput = ({
  label,
  value,
  onChangeText,
  isFocused,
  onFocus,
  onBlur,
}: TemplateVariableInputProps) => (
  <View style={tailwind.style('flex-row items-center mb-4')}>
    <Animated.Text
      style={tailwind.style(
        'w-8 text-[15px] font-inter-medium-24 tracking-[0.225px] text-gray-800',
      )}>
      {label}
    </Animated.Text>
    <TextField
      variant="outline"
      isFocused={isFocused}
      containerClassName="flex-1"
      value={value}
      onChangeText={onChangeText}
      onFocus={onFocus}
      onBlur={onBlur}
      autoCapitalize="none"
      autoCorrect={false}
      placeholder={label}
      placeholderTextColor={tailwind.color('text-gray-500')}
    />
  </View>
);

export default TemplateVariableInput;
