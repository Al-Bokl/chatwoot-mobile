// Type declarations for the `unstable_*` exports that react-native's runtime
// (index.js) provides but its bundled legacy type shim (`types/index.d.ts`)
// predates — the exact signatures live in the package's `types_generated/`
// and only resolve under the `react-native-strict-api` condition.
import type { Context } from 'react';
import type { HostComponent, TextProps, ViewProps } from 'react-native';

declare module 'react-native' {
  // HostComponent<ViewProps> — the raw native view, bypassing the `View` wrapper.
  export const unstable_NativeView: HostComponent<ViewProps>;
  // HostComponent<TextProps> — the raw native text (generated type narrows to
  // NativeTextProps, which only extends TextProps with internals the app doesn't use).
  export const unstable_NativeText: HostComponent<TextProps>;
  export const unstable_TextAncestorContext: Context<boolean>;
}
