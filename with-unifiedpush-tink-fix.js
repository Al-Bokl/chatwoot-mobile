const { createRunOncePlugin, withAppBuildGradle } = require('@expo/config-plugins');

// org.unifiedpush.android:connector (pulled in by expo-unified-push) depends on the
// JVM artifact com.google.crypto.tink:tink, whose protobuf-java runtime clashes with
// the protobuf-javalite runtime used by the React Native / GMS ecosystem
// ("Duplicate class com.google.protobuf.*" fails the build). tink-android is the
// same library compiled for Android against protobuf-javalite, so substituting it
// resolves the conflict without altering either dependency tree.
const MARKER = 'with-unifiedpush-tink-fix';

const SUBSTITUTION_BLOCK = `
configurations.all {
    resolutionStrategy.dependencySubstitution {
        substitute(module("com.google.crypto.tink:tink"))
            .using(module("com.google.crypto.tink:tink-android:1.17.0"))
            .because("tink JVM artifact pulls protobuf-java, clashing with protobuf-javalite (React Native/GMS)")
    }
}
`;

const withUnifiedPushTinkFix = config =>
  withAppBuildGradle(config, cfg => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error(`${MARKER}: cannot patch non-groovy app build.gradle`);
    }
    if (!cfg.modResults.contents.includes(MARKER)) {
      cfg.modResults.contents += `\n// >>> ${MARKER}\n${SUBSTITUTION_BLOCK}// <<< ${MARKER}\n`;
    }
    return cfg;
  });

module.exports = createRunOncePlugin(withUnifiedPushTinkFix, MARKER, '1.0.0');
