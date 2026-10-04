import { StatusBar } from 'react-native';

import { statusBarStyle, tailwind } from '@/theme';

/**
 * The single StatusBar configuration for full-screen screens: translucent
 * (edge-to-edge) with the themed surface color behind the system bar and the
 * themed icon style. Every full-screen render branch mounts one, so the system
 * bar styling never depends on which branch (loading/error/content) happens to
 * be visible.
 */
export const ScreenStatusBar = () => (
  <StatusBar translucent backgroundColor={tailwind.color('bg-white')} barStyle={statusBarStyle()} />
);
