const { withMainApplication, createRunOncePlugin } = require('@expo/config-plugins');

const MARKER = 'CW-unifiedpush-notification-channels';
// Marker of the superseded block written by v1.0.0 of this plugin; stripped on
// incremental prebuilds so the old "default" channel creation does not linger
// next to the real channels below.
const LEGACY_MARKER = 'CW-3883 default notification channel';

// expo-unified-push's ExpoUPService posts every notification to the channel
// `"$packageName:unified_push_channel:$type"` where `type` is the (optional)
// `type` field of the push payload JSON. The backend currently sends no `type`,
// so Kotlin's null interpolation yields the literal id
// `<applicationId>:unified_push_channel:null`. The service creates that channel
// itself at IMPORTANCE_DEFAULT — but Android keeps the importance of an
// existing channel, so pre-creating the same ids at IMPORTANCE_HIGH is what
// makes pushes audible/vibrating (and heads-up) instead of silent.
const CHANNEL_TYPES = [
  'null', // the no-`type` payload case the backend actually produces
  'conversation_creation',
  'conversation_assignment',
];

/** Removes the v1.0.0 "default" channel block, if the generated file has it. */
function stripLegacyChannelBlock(contents) {
  const lines = contents.split('\n');
  const startIndex = lines.findIndex(line => line.includes(LEGACY_MARKER));
  if (startIndex === -1) {
    return contents;
  }
  // The legacy block is a single `if (…) { … }` statement indented like the
  // marker comment; its closing brace is the first line matching that indent.
  const indent = lines[startIndex].match(/^\s*/)[0];
  let endIndex = startIndex + 1;
  while (endIndex < lines.length && lines[endIndex].trim() !== '}') {
    endIndex += 1;
  }
  lines.splice(startIndex, Math.min(endIndex, lines.length - 1) - startIndex + 1);
  return lines.join('\n');
}

function withChannelCreation(config) {
  return withMainApplication(config, cfg => {
    if (cfg.modResults.language !== 'kt') {
      return cfg;
    }
    if (cfg.modResults.contents.includes(MARKER)) {
      return cfg;
    }
    const applicationId = config.android?.package;
    if (!applicationId) {
      throw new Error(
        `${MARKER}: config.android.package is required to compute the UnifiedPush channel ids`,
      );
    }
    const channelIds = CHANNEL_TYPES.map(
      type => `${applicationId}:unified_push_channel:${type}`,
    );
    const channelList = channelIds.map(id => `        "${id}"`).join(',\n');

    cfg.modResults.contents = stripLegacyChannelBlock(cfg.modResults.contents);

    const anchor = 'ApplicationLifecycleDispatcher.onApplicationCreate(this)';
    const channelCode = `${anchor}
    // ${MARKER}
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
      val notificationManager = getSystemService(android.app.NotificationManager::class.java)
      // Legacy channel created by earlier app versions; nothing posts to it anymore.
      notificationManager?.deleteNotificationChannel("default")
      // Ids must match ExpoUPService: "<applicationId>:unified_push_channel:<payload type ?: \\"null\\">".
      val unifiedPushChannelIds = listOf(
${channelList}
      )
      for (unifiedPushChannelId in unifiedPushChannelIds) {
        val unifiedPushChannel = android.app.NotificationChannel(
          unifiedPushChannelId,
          "${config.name ?? 'Notifications'}",
          android.app.NotificationManager.IMPORTANCE_HIGH
        )
        unifiedPushChannel.enableVibration(true)
        unifiedPushChannel.enableLights(true)
        notificationManager?.createNotificationChannel(unifiedPushChannel)
      }
    }`;
    if (!cfg.modResults.contents.includes(anchor)) {
      throw new Error(`${MARKER}: could not find injection anchor in MainApplication.kt`);
    }
    cfg.modResults.contents = cfg.modResults.contents.replace(anchor, channelCode);
    return cfg;
  });
}

function withAndroidNotificationChannel(config) {
  return withChannelCreation(config);
}

module.exports = createRunOncePlugin(
  withAndroidNotificationChannel,
  'with-android-notification-channel',
  '2.0.0',
);
