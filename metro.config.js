const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const withStorybook = require('@storybook/react-native/metro/withStorybook');

/** @type {import('expo/metro-config').MetroConfig} */
const defaultConfig = getDefaultConfig(__dirname);
const sentryConfig = getSentryExpoConfig(__dirname);

// Merge Sentry config with default config
const config = {
  ...defaultConfig,
  ...sentryConfig,
};

// Use watchman and block build output directories from file watchers to avoid ENOSPC
config.resolver.useWatchman = true;
config.resolver.blockList = [
  ...(Array.isArray(config.resolver?.blockList) ? config.resolver.blockList : []),
  /.*[\\/]android[\\/]build([\\/].*)?$/,
  /.*[\\/]ios[\\/]Pods([\\/].*)?$/,
  /.*[\\/]\.gradle([\\/].*)?$/,
  /.*[\\/]\.git([\\/].*)?$/,
];

// Storybook must stay out of production bundles: only widen the module graph
// when Storybook is explicitly enabled for this session.
const isStorybookEnabled = process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true';

module.exports = withStorybook(config, {
  enabled: isStorybookEnabled,
  configPath: path.resolve(__dirname, './.storybook'),
});
