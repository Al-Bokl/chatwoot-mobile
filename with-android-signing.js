const { createRunOncePlugin, withAppBuildGradle, withGradleProperties } = require('@expo/config-plugins');

const path = require('path');

// Release signing must survive `expo prebuild`, which regenerates android/ —
// the directory where credentials stored by hand previously lived and were
// lost. This plugin injects a release signingConfig that reads
// `<repo>/signing/keystore.properties` (outside android/, gitignored), so the
// signing identity persists across every regeneration. When the properties
// file is absent (fresh clones, CI), release builds fail loudly — at Gradle
// configuration time when the invocation itself names a release task, and at
// release-task execution time otherwise (umbrella invocations such as
// `build`, `assemble`, `check` or EAS pull in release-variant tasks without
// naming them) — instead of silently falling back to the debug keystore;
// debug builds keep assembling without it. Passwords live only in the
// gitignored properties file and in the generated (gitignored) build.gradle —
// never in source control.
const MARKER = 'with-android-signing';

const PROPS_RELATIVE = path.join('signing', 'keystore.properties');

const withAndroidSigning = config =>
  withAppBuildGradle(config, cfg => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error(`${MARKER}: cannot patch non-groovy app build.gradle`);
    }

    // The existence check deliberately stays OUT of the plugin and lives in the
    // injected Groovy below: prebuild must produce the same build.gradle on
    // machines with and without credentials, and only Gradle knows (at
    // configuration time) whether a release build was actually requested.

    const propsBlock = `// >>> ${MARKER}: release signing from ${PROPS_RELATIVE} (prebuild-safe, gitignored)
def keystorePropsFile = new File(rootProject.projectDir.parentFile, "${PROPS_RELATIVE}")
def keystoreProps = new Properties()
if (keystorePropsFile.exists()) {
    keystorePropsFile.withInputStream { keystoreProps.load(it) }
}
// Release builds must never silently fall back to the debug keystore: fail
// loudly when the credentials file is missing. Debug builds are unaffected.
// Fast path: when the invocation itself names a release task, fail here at
// configuration time, before anything executes.
if (gradle.startParameter.taskNames.any { it.toLowerCase().contains('release') } && !keystorePropsFile.exists()) {
    throw new GradleException(
        "${MARKER}: a release build was requested, but ${PROPS_RELATIVE} is missing. " +
            "Release builds must be signed with the release keystore configured in ${PROPS_RELATIVE} " +
            "(storeFile, storePassword, keyAlias, keyPassword; keystore lives alongside it in signing/). " +
            "Provide that file and retry. Debug builds do not require it."
    )
}
// Umbrella invocations ('gradlew build', 'assemble', 'check', EAS) reach
// release-variant tasks whose top-level names never mention "release", so the
// fast-fail above cannot see them. Guard the tasks themselves instead: every
// assemble*/bundle* task for a release variant re-checks the file just before
// executing and throws when it is missing. The matcher is case-insensitive
// and covers flavored variants (e.g. assembleProdRelease, bundleProdRelease);
// debug tasks are never matched, and with the file present this is a no-op.
afterEvaluate {
    tasks.matching { it.name ==~ /(?i)(assemble|bundle).*release/ }.configureEach { task ->
        task.doFirst {
            if (!keystorePropsFile.exists()) {
                throw new GradleException(
                    "${MARKER}: task \${task.name} would produce a release artifact, but ${PROPS_RELATIVE} is missing. " +
                        "Release builds must be signed with the release keystore configured in ${PROPS_RELATIVE} " +
                        "(storeFile, storePassword, keyAlias, keyPassword; keystore lives alongside it in signing/). " +
                        "Provide that file and retry. Debug builds do not require it."
                )
            }
        }
    }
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
