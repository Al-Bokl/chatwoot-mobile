import React from 'react';
import { Animated, View } from 'react-native';
import { TextInput, TextInputProps } from 'react-native';

import { tailwind } from '@/theme';

export type TextFieldVariant = 'filled' | 'outline' | 'plain';

type TextFieldProps = TextInputProps & {
  /** Label rendered above the field. Omit for label-less or side-label layouts. */
  label?: string;
  /** Replaces the default label classes (e.g. the muted template-form label). */
  labelClassName?: string;
  /** Validation message rendered below the field in the ruby error tone. */
  error?: string | null;
  /**
   * filled: the raised inputBg pill used by the auth forms. outline: the
   * bordered template-form input with the parent-driven focus ring. plain:
   * the borderless inline input (email-head rows) — size it from the parent
   * via containerClassName.
   */
  variant?: TextFieldVariant;
  /** Controls the outline focus ring; ignored by the filled variant. */
  isFocused?: boolean;
  /** Absolute trailing element inside the field (e.g. the password eye). */
  rightAccessory?: React.ReactNode;
  /** Extra classes for the outer wrapper (margins, gaps). */
  containerClassName?: string;
};

// Shared field typography. Each variant keeps the exact font family/leading its
// screens shipped with, so consolidating them changes no light-mode pixels.
const FILLED_TYPOGRAPHY =
  'text-base font-inter-normal-20 tracking-[0.24px] leading-[20px] android:leading-[18px]';

const fieldClasses = (
  variant: TextFieldVariant,
  hasRightAccessory: boolean,
  isFocused: boolean,
): ReturnType<typeof tailwind.style> => {
  if (variant === 'outline') {
    return tailwind.style(
      'px-3 py-2 rounded-[10px] border text-base font-inter-420-20 text-gray-950',
      isFocused ? 'border-blue-700' : 'border-blackA-A4',
    );
  }
  if (variant === 'plain') {
    // These rows shipped with RN's stock text colour, so `text-black` keeps
    // light byte-exact while flipping to the high-contrast dark step.
    return tailwind.style('rounded-t-md pl-0 py-2 pr-2 text-black');
  }
  return tailwind.style(
    FILLED_TYPOGRAPHY,
    // The accessory zone (e.g. the password eye) takes the place of the right
    // padding so text never runs underneath it.
    hasRightAccessory
      ? 'py-2 pl-3 pr-10 rounded-xl text-gray-950 bg-inputBg h-10'
      : 'py-2 px-3 rounded-xl text-gray-950 bg-inputBg h-10',
  );
};

/**
 * The app's standard text input. Consolidates the duplicated field
 * implementations (login / change-URL / forgot-password / template forms)
 * around one component that always sets a theme-token text colour — raw
 * inputs without one render RN's stock near-black, which is unreadable on the
 * dark surfaces the tokens swap in.
 */
export const TextField = (props: TextFieldProps) => {
  const {
    label,
    labelClassName,
    error,
    variant = 'filled',
    isFocused = false,
    rightAccessory,
    containerClassName,
    style,
    placeholderTextColor,
    ...inputProps
  } = props;

  return (
    <View style={tailwind.style(containerClassName)}>
      {label ? (
        <Animated.Text style={tailwind.style(labelClassName ?? 'font-inter-420-20 text-gray-950')}>
          {label}
        </Animated.Text>
      ) : null}
      <View style={tailwind.style('relative')}>
        <TextInput
          {...inputProps}
          style={[fieldClasses(variant, !!rightAccessory, isFocused), style]}
          placeholderTextColor={placeholderTextColor ?? tailwind.color('text-gray-900')}
        />
        {rightAccessory ? (
          <View style={tailwind.style('absolute right-4 top-2.5')}>{rightAccessory}</View>
        ) : null}
      </View>
      {error ? (
        <Animated.Text style={tailwind.style('font-inter-normal-20 text-ruby-900')}>
          {error}
        </Animated.Text>
      ) : null}
    </View>
  );
};
