import { unstable_NativeView } from 'react-native';
import Animated from 'react-native-reanimated';

export const NativeView = unstable_NativeView;

// No cast back down to typeof NativeView: call sites pass reanimated props
// (layout/entering, animated style handles) that only the AnimatedComponent
// type accepts.
export const AnimatedNativeView = Animated.createAnimatedComponent(NativeView);
