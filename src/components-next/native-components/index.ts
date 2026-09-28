// A Function from TamagUI - Open Source Library
// Credit goes to the Author
import { unstable_NativeView, unstable_TextAncestorContext } from 'react-native';

export function getBaseViews() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
  const native = require('react-native');

  let View;
  let TextAncestor;

  if (process.env.NODE_ENV !== 'test') {
    // Package-root exports; the old `react-native/Libraries/...` deep imports
    // they replace are deprecated and warn at bundle time.
    View = unstable_NativeView;
    // `react-native/Libraries/Text/TextAncestor` re-exports this context as-is.
    TextAncestor = unstable_TextAncestorContext;
  }

  if (!View) {
    View = native.View || native.default.View;
  }

  return {
    View,
    Text: native.Text || native.default.Text,
    StyleSheet: native.StyleSheet || native.default.StyleSheet,
    TextAncestor,
    Pressable: native.Pressable || native.default.Pressable,
  };
}

export * from './NText';
export * from './NView';
