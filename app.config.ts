import { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  return {
    name: 'Albokl Chat',
    slug: process.env.EXPO_PUBLIC_APP_SLUG || 'chatwoot-mobile',
    version: '4.9.6',
    // Release versioning single source of truth (C4): bump android.versionCode
    // and ios.buildNumber together for every store release. Expo prebuild
    // writes versionCode into android/app/build.gradle and buildNumber into
    // CFBundleVersion in Info.plist.
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    scheme: 'chatwootapp',
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.albokl.chat',
      // Monotonic per-release bump (must be >= previous; see C4 note above).
      buildNumber: '2',
      infoPlist: {
        NSCameraUsageDescription:
          'This app requires access to the camera to upload images and videos.',
        NSPhotoLibraryUsageDescription:
          'This app requires access to the photo library to upload images.',
        NSMicrophoneUsageDescription: 'This app requires access to the microphone to record audio.',
        NSAppleMusicUsageDescription:
          'This app does not use Apple Music, but a system API may require this permission.',
        UIBackgroundModes: ['fetch', 'remote-notification'],
        ITSAppUsesNonExemptEncryption: false,
      },
      entitlements: {},
      // No 'aps-environment' entitlement (H6): iOS push is not implemented —
      // the UnifiedPush module is Android-only — so the entitlement was
      // misleading. Keep associatedDomains for https universal links.
      associatedDomains: ['applinks:chat.albokl.com'],
    },
    android: {
      adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#ffffff' },
      package: 'com.albokl.chat',
      // Monotonic per-release bump, integer, must be >= previous (C4).
      versionCode: 2,
      // C2: disables Android auto-backup. Must live in the top-level android
      // block — @expo/config-plugins' AllowBackup mod reads
      // `config.android?.allowBackup` and ignores expo-build-properties props.
      allowBackup: false,
      permissions: [
        'android.permission.CAMERA',
        'android.permission.RECORD_AUDIO',
        'android.permission.POST_NOTIFICATIONS',
      ],
      // Overlay access is unused (upstream Chatwoot legacy) and is a classic
      // tapjacking surface: strip it from the merged manifest.
      blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'],
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: [
            // H1: attributes on ONE <data> element are AND'd by Android, so the
            // previous combined entry matched nothing. Sibling <data> elements
            // inside one filter are OR'd — split the two patterns.
            {
              scheme: 'https',
              host: 'chat.albokl.com',
              pathPrefix: '/app/accounts/',
            },
            {
              scheme: 'https',
              host: 'chat.albokl.com',
              pathPattern: '/*/conversations/*',
            },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
        {
          action: 'VIEW',
          data: [
            {
              scheme: 'chatwootapp',
            },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
    extra: {
      eas: {
        projectId: process.env.EXPO_PUBLIC_PROJECT_ID,
      },
    },
    owner: 'chatwoot',
    plugins: [
      'expo-font',
      'expo-image',
      [
        'expo-splash-screen',
        {
          // Logo-only square asset (tight crop of splash.png). The old
          // full-screen splash.png canvas made the splash icon draw its logo
          // at ~8% of the screen width on Android 12+.
          image: './assets/splash-logo.png',
          resizeMode: 'contain',
          backgroundColor: '#ffffff',
          enableFullScreenImage_legacy: true,
        },
      ],
      [
        'react-native-permissions',
        { iosPermissions: ['Camera', 'PhotoLibrary', 'MediaLibrary', 'Notifications'] },
      ],
      [
        '@sentry/react-native',
        {
          url: 'https://sentry.io/',
          // Non-secret identifiers from android/sentry.properties; the auth
          // token stays env-only (SENTRY_AUTH_TOKEN).
          project: 'albokl-chat',
          organization: 'bokl-a985490d6',
        },
      ],
      'expo-web-browser',
      [
        'expo-build-properties',
        {
          // compileSdk/targetSdk 36 = Expo SDK 54 / RN 0.81 default (Android 16).
          // notifee (issue #808) needs compileSdk >= 35, satisfied by 36.
          // minSdk 31 = Android 12, the minimum version this deployment supports.
          android: {
            minSdkVersion: 31,
            compileSdkVersion: 36,
            targetSdkVersion: 36,
            enableProguardInReleaseBuilds: true,
          },
        },
      ],
      './with-ffmpeg-pod.js',
      './with-android-notification-channel.js',
      './with-notifee-maven-repo.js',
      './with-async-storage-db-size.js',
      'expo-unified-push',
      './with-unifiedpush-tink-fix.js',
      './with-android-signing.js',
    ],
  };
};
