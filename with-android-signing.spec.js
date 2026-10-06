/**
 * Tests for the with-android-signing Expo config plugin (release signing).
 *
 * The plugin is exercised through a stubbed @expo/config-plugins mod
 * interface, fed a stripped-but-faithful RN/Expo app build.gradle template
 * (it contains every anchor the plugin matches on: `^android {`, the
 * `// Caution!` comment pair above the release signingConfig line). All
 * assertions are string-level — no Gradle is executed here.
 */
'use strict';

// Stripped RN/Expo android/app/build.gradle template (anchors preserved).
const mockTemplate = `apply plugin: "com.android.application"
apply plugin: "org.jetbrains.kotlin.android"
apply plugin: "com.facebook.react"

def enableMinifyInReleaseBuilds = (findProperty('android.enableMinifyInReleaseBuilds') ?: false).toBoolean()

android {
    ndkVersion rootProject.ext.ndkVersion

    namespace 'com.albokl.chat'
    defaultConfig {
        applicationId 'com.albokl.chat'
        versionCode 2
    }
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}
`;

// Mutable test inputs consumed by the stubbed mod interface (mock* names keep
// them reachable from the jest.mock factory, which jest hoists).
let mockContents = mockTemplate;
let mockLanguage = 'groovy';
// Captured patched build.gradle from the most recent withAppBuildGradle run.
let mockPatched = '';

jest.mock('@expo/config-plugins', () => ({
  createRunOncePlugin: fn => fn,
  withAppBuildGradle: (config, modifier) => {
    const cfg = modifier({ ...config, modResults: { language: mockLanguage, contents: mockContents } });
    mockPatched = cfg.modResults.contents;
    return cfg;
  },
  withGradleProperties: (config, modifier) =>
    modifier({
      ...config,
      modResults: [{ type: 'property', key: 'org.gradle.jvmargs', value: 'original-jvmargs' }],
    }),
}));

const withAndroidSigning = require('./with-android-signing');

const runPlugin = (contents = mockTemplate, language = 'groovy') => {
  mockContents = contents;
  mockLanguage = language;
  return withAndroidSigning({});
};

// Extracts the Groovy matcher source from `it.name ==~ /<source>/` and returns
// it as a JS RegExp (the `(?i)` Groovy prefix maps to the JS 'i' flag).
const extractTaskMatcher = gradle => {
  const match = gradle.match(/==~ \/(.+)\//);
  if (!match) {
    throw new Error('no ==~ matcher found in injected Gradle');
  }
  const source = match[1].replace(/^\(\?i\)/, '');
  const caseInsensitive = match[1].startsWith('(?i)');
  return { regexp: new RegExp(source, caseInsensitive ? 'i' : ''), source, caseInsensitive };
};

// String-level Groovy balance check: braces/parens/brackets must nest
// correctly, ignoring comments and quoted spans. No Gradle execution.
const checkGroovyBalance = groovy => {
  const stack = [];
  const pairs = { '}': '{', ')': '(', ']': '[' };
  let i = 0;
  while (i < groovy.length) {
    const rest = groovy.slice(i);
    if (rest.startsWith('//')) {
      i += rest.indexOf('\n') === -1 ? rest.length : rest.indexOf('\n');
      continue;
    }
    if (rest.startsWith('/*')) {
      const end = groovy.indexOf('*/', i + 2);
      i = end === -1 ? groovy.length : end + 2;
      continue;
    }
    const ch = groovy[i];
    if (ch === "'" || ch === '"' || ch === '/') {
      let j = i + 1;
      while (j < groovy.length) {
        if (groovy[j] === '\\') {
          j += 2;
          continue;
        }
        if (groovy[j] === ch) break;
        j += 1;
      }
      i = j + 1;
      continue;
    }
    if ('{(['.includes(ch)) stack.push(ch);
    if ('})]'.includes(ch)) {
      if (stack.pop() !== pairs[ch]) {
        return { balanced: false, reason: `unmatched '${ch}' at index ${i}` };
      }
    }
    i += 1;
  }
  return stack.length === 0
    ? { balanced: true }
    : { balanced: false, reason: `unclosed '${stack.pop()}'` };
};

describe('with-android-signing config plugin', () => {
  let gradle;

  beforeEach(() => {
    runPlugin();
    gradle = mockPatched;
  });

  describe('injected release guard (task-level)', () => {
    it('attaches a doFirst failure to assemble*/bundle* release tasks inside afterEvaluate', () => {
      expect(gradle).toContain('afterEvaluate');
      expect(gradle).toContain('tasks.matching');
      expect(gradle).toContain('.configureEach { task ->');
      expect(gradle).toContain('task.doFirst {');

      // Guard order: afterEvaluate -> matching -> configureEach -> doFirst ->
      // missing-file check -> GradleException.
      const afterEvaluate = gradle.indexOf('afterEvaluate');
      const matching = gradle.indexOf('tasks.matching');
      const configureEach = gradle.indexOf('.configureEach');
      const doFirst = gradle.indexOf('task.doFirst');
      const existsCheck = gradle.indexOf('!keystorePropsFile.exists()', doFirst);
      const exception = gradle.indexOf('throw new GradleException', existsCheck);
      expect(afterEvaluate).toBeGreaterThanOrEqual(0);
      expect(matching).toBeGreaterThan(afterEvaluate);
      expect(configureEach).toBeGreaterThan(matching);
      expect(doFirst).toBeGreaterThan(configureEach);
      expect(existsCheck).toBeGreaterThan(doFirst);
      expect(exception).toBeGreaterThan(existsCheck);
    });

    it('throws a GradleException with remediation guidance naming the properties file', () => {
      expect(gradle).toContain('GradleException');
      expect(gradle).toContain('signing/keystore.properties');
      expect(gradle).toContain('storeFile, storePassword, keyAlias, keyPassword');
      // GString interpolation of the offending task name survived the JS
      // template literal (i.e. it was not eaten by JS interpolation).
      expect(gradle).toContain('${task.name}');
    });

    it('matcher is case-insensitive, covers flavor variants, and never matches debug tasks', () => {
      const { regexp, source, caseInsensitive } = extractTaskMatcher(gradle);
      expect(source).toMatch(/^\(assemble\|bundle\)\.\*release$/);
      expect(caseInsensitive).toBe(true);

      // Release-variant assemble/bundle tasks (incl. flavored) are guarded.
      for (const taskName of [
        'assembleRelease',
        'bundleRelease',
        'assembleProdRelease',
        'bundleProdRelease',
        'BUNDLERELEASE',
        'AssembleStagingRelease',
      ]) {
        expect(regexp.test(taskName)).toBe(true);
      }

      // Debug and unrelated tasks are never matched -> the guard is inert for
      // assembleDebug / installDebug and the debug fallback stays intact.
      for (const taskName of [
        'assembleDebug',
        'bundleDebug',
        'installDebug',
        'assembleDebugAndroidTest',
        'check',
        'build',
        'clean',
      ]) {
        expect(regexp.test(taskName)).toBe(false);
      }
    });

    it('fast-fail condition is inert for debug-only invocations (faithful simulation)', () => {
      // Simulates the two injected conditions for a machine WITHOUT
      // keystore.properties:
      //  1. fast-fail: taskNames.some(t => t.toLowerCase().contains('release'))
      //  2. task guard: matcher applied to realized task names
      const fastFail = names => names.some(t => t.toLowerCase().includes('release'));
      const { regexp } = extractTaskMatcher(gradle);
      const taskGuard = names => names.some(t => regexp.test(t));
      const keystoreExists = false;

      expect(fastFail(['assembleDebug']) && !keystoreExists).toBe(false);
      expect(taskGuard(['assembleDebug', 'installDebug']) && !keystoreExists).toBe(false);

      // The same guards DO trip once a release task is involved, however it
      // was requested. For umbrellas the guard sees the REALIZED task names
      // (build -> assemble -> assembleRelease), not the invocation string.
      const umbrellaRealized = ['assembleRelease', 'assembleDebug', 'bundleRelease'];
      expect(fastFail(['assembleRelease']) && !keystoreExists).toBe(true);
      expect(taskGuard(umbrellaRealized) && !keystoreExists).toBe(true);
      // `check` realizes lint/unit-test tasks only — nothing that signs or
      // produces an installable artifact, so no debug-signing risk there.
      expect(taskGuard(['check', 'testReleaseUnitTest']) && !keystoreExists).toBe(false);
    });

    it('keeps the configuration-time fast-fail for explicit release invocations', () => {
      expect(gradle).toContain('gradle.startParameter.taskNames.any');
      expect(gradle).toContain("contains('release')");
      const fastFailIdx = gradle.indexOf('gradle.startParameter.taskNames');
      const fastFailThrow = gradle.indexOf('throw new GradleException', fastFailIdx);
      const afterEvaluateIdx = gradle.indexOf('afterEvaluate');
      expect(fastFailThrow).toBeGreaterThan(fastFailIdx);
      expect(fastFailThrow).toBeLessThan(afterEvaluateIdx);
    });
  });

  describe('signing wiring', () => {
    it('registers the release signingConfig and switches the release build type to it', () => {
      expect(gradle).toContain('signingConfig keystorePropsFile.exists() ? signingConfigs.release : signingConfigs.debug');
      expect(gradle).toContain("storeFile file(keystoreProps['storeFile'])");
      expect(gradle).toContain("storePassword keystoreProps['storePassword']");
      expect(gradle).toContain("keyAlias keystoreProps['keyAlias']");
      expect(gradle).toContain("keyPassword keystoreProps['keyPassword']");
      // Loaded from signing/keystore.properties next to the repo root.
      expect(gradle).toContain('new File(rootProject.projectDir.parentFile, "signing/keystore.properties")');
    });

    it('the debug buildType keeps its plain debug signingConfig', () => {
      expect(gradle).toContain('signingConfig signingConfigs.debug\n');
    });
  });

  it('is idempotent under repeated prebuild (marker-guarded, byte-identical output)', () => {
    runPlugin();
    const patchedOnce = mockPatched;

    // Second prebuild over an already-patched build.gradle.
    const second = runPlugin(patchedOnce);
    expect(mockPatched).toBe(patchedOnce);
    // Marker appears exactly once per injected block region; crucially the
    // afterEvaluate guard must not be duplicated.
    expect(mockPatched.match(/afterEvaluate/g)).toHaveLength(1);
    expect(mockPatched.match(/tasks\.matching/g)).toHaveLength(1);
    expect(second.modResults.find(prop => prop.key === 'org.gradle.jvmargs').value).toBe(
      '-Xmx2048m -XX:MaxMetaspaceSize=1024m',
    );
  });

  it('injected Gradle is structurally balanced Groovy (string-level check)', () => {
    // The injected props/guard block.
    const start = gradle.indexOf('// >>> with-android-signing: release signing');
    const end = gradle.indexOf('// <<< with-android-signing', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const block = gradle.slice(start, end);
    expect(checkGroovyBalance(block)).toEqual({ balanced: true });

    // And the whole patched file stays balanced.
    expect(checkGroovyBalance(gradle)).toEqual({ balanced: true });
  });

  it('still patches gradle.properties jvmargs through the composed chain', () => {
    const out = runPlugin();
    const jvmArgs = out.modResults.find(prop => prop.key === 'org.gradle.jvmargs');
    expect(jvmArgs.value).toBe('-Xmx2048m -XX:MaxMetaspaceSize=1024m');
  });

  it('rejects non-groovy app build.gradle', () => {
    expect(() => runPlugin(mockTemplate, 'kotlin')).toThrow('cannot patch non-groovy app build.gradle');
  });
});
