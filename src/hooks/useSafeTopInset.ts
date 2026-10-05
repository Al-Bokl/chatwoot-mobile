import { Platform, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Android cold-start floor for the top inset. The provider's context inset is
 * the product of a draw-gated native measure that can transiently read 0 on
 * the first launch (edge-to-edge + splash settling), and an idle app never
 * redraws to correct it — the title bar would then sit under the transparent
 * status bar until the next navigation. The status bar is permanently visible
 * in this app, so its static resource height is a safe floor; a valid measured
 * inset (>= the floor) always wins.
 */
export const computeSafeTopInset = (
  topInset: number,
  platformOS: string,
  androidStatusBarHeight?: number,
): number => {
  if (platformOS !== 'android') {
    return topInset;
  }
  return Math.max(topInset, androidStatusBarHeight ?? 0);
};

export const useSafeTopInset = (): number => {
  const { top } = useSafeAreaInsets();
  return computeSafeTopInset(top, Platform.OS, StatusBar.currentHeight);
};
