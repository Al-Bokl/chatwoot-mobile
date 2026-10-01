const { createRunOncePlugin, withAppBuildGradle, withGradleProperties } = require('@expo/config-plugins');

const fs = require('fs');
const path = require('path');

// Release signing must survive `expo prebuild`, which regenerates android/ —
// the directory where credentials stored by hand previously lived and were
// lost. This plugin injects a release signingConfig that reads
// `<repo>/signing/keystore.properties` (outside android/, gitignored), so the
// signing identity persists across every regeneration. When the properties
// file is absent (fresh clones, CI), the template's debug-keystore fallback
// still applies. Passwords live only in the gitignored properties file and in
// the generated (gitignored) build.gradle — never in source control.
const MARKER = 'with-android-signing';

const PROPS_RELATIVE = path.join('signing', 'keystore.properties');

const withAndroidSigning = config =>
  withAppBuildGradle(config, cfg => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error(`${MARKER}: cannot patch non-groovy app build.gradle`);
    }

    const propsFile = path.join(cfg.modRequest.projectRoot, PROPS_RELATIVE);
    if (!fs.existsSync(propsFile)) {
      // No credentials on this machine: leave the debug fallback untouched so
      // fresh clones still assemble.
      return cfg;
    }

    const propsBlock = `// >>> ${MARKER}: release signing from ${PROPS_RELATIVE} (prebuild-safe, gitignored)
def keystorePropsFile = new File(rootProject.projectDir.parentFile, "${PROPS_RELATIVE}")
def keystoreProps = new Properties()
if (keystorePropsFile.exists()) {
    keystorePropsFile.withInputStream { keystoreProps.load(it) }
}
// <<< ${MARKER}`;

    const signingConfigBlock = `// >>> ${MARKER}
        if (keystorePropsFile.exists()) {
            signingConfigs {
                release {
                    storeFile file(keystoreProps['storeFile'])
                    storePassword keystoreProps['storePassword']
                    keyAlias keystoreProps['keyAlias']
                    keyPassword keystoreProps['keyPassword']
                }
            }
        }
// <<< ${MARKER}`;

    const releaseSignLine =
        `            signingConfig keystorePropsFile.exists() ? signingConfigs.release : signingConfigs.debug // ${MARKER}`;

    if (!cfg.modResults.contents.includes(MARKER)) {
      // 1. Load the properties before the android {} block.
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /^android \{/m,
        `${propsBlock}\n\nandroid {`,
      );
      // 2. Register the release signing config inside android {}.
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /^android \{/m,
        `android {\n${signingConfigBlock}\n`,
      );
      // 3. Use it for the release build type. Anchor on the template's own
      // Caution comment inside buildTypes.release — a plain "first occurrence"
      // match would hit the debug buildType instead.
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /(release \{\n\s*\/\/ Caution![^\n]*\n\s*\/\/ see [^\n]*\n)            signingConfig signingConfigs\.debug/,
        `$1${releaseSignLine}`,
      );
      // 4. Skip lintVital on release builds: AGP's lint crashes analyzing a
      // third-party library source (lodev09/react-native-true-sheet), which
      // stalls or OOMs every release build. R8/shrinking are unaffected.
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /^android \{/m,
        `android {\n    lint {\n        checkReleaseBuilds false // ${MARKER}\n    }\n`,
      );
    }

    return cfg;
  });

// R8 on this dependency graph can exhaust the daemon's Metaspace after many
// daemon-reuse cycles; give it explicit headroom. The mod wraps the whole
// ModConfig: the properties array lives on `mod.modResults`.
const withGradleMemory = config =>
  withGradleProperties(config, mod => {
    const jvmArgs = mod.modResults.find(
      prop => prop.type === 'property' && prop.key === 'org.gradle.jvmargs',
    );
    if (jvmArgs) {
      jvmArgs.value = '-Xmx2048m -XX:MaxMetaspaceSize=1024m';
    }
    return mod;
  });

module.exports = createRunOncePlugin(
  (config) => withGradleMemory(withAndroidSigning(config)),
  MARKER,
  '1.0.0',
);
