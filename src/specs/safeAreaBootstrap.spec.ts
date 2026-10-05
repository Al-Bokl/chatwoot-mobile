import fs from 'fs';
import path from 'path';

/**
 * Regression guards for the Safe Area bootstrap. The first-frame layout flicker
 * (content rendering under the status bar, then jumping into place) had three
 * root causes over time, each fixed once and each easy to reintroduce:
 *
 * 1. An unseeded SafeAreaProvider: without `initialMetrics` the provider reports
 *    zero insets until its async native measure lands, so every cold start — and
 *    every DirectionGate keyed remount on a theme flip, which remounts the
 *    provider too — renders one or more frames with the wrong layout.
 * 2. RN-core SafeAreaView (`from 'react-native'`): it does not pad the Android
 *    edge-to-edge status bar; only the safe-area-context version must be used.
 * 3. Duplicated per-screen StatusBar blocks drifting from the shared themed
 *    configuration.
 *
 * These source-level assertions pin the corrected invariants, mirroring the
 * static-scanner approach of the i18n specs.
 */
const SRC_ROOT = path.join(__dirname, '..');

const SKIP = /node_modules|stories|__tests__|__mocks__|\.storybook/;

type SourceFile = { relativePath: string; content: string };

const readAllSource = (): SourceFile[] => {
  const files: SourceFile[] = [];
  const walk = (dir: string) => {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(entry => {
      const filePath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.test(filePath)) walk(filePath);
        return;
      }
      if (/\.(tsx|ts)$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)) {
        files.push({
          relativePath: path.relative(SRC_ROOT, filePath),
          content: fs.readFileSync(filePath, 'utf8'),
        });
      }
    });
  };
  walk(SRC_ROOT);
  return files;
};

describe('Safe Area bootstrap invariants', () => {
  const sources = readAllSource();
  const appSource = sources.find(f => f.relativePath === 'app.tsx');

  it('seeds SafeAreaProvider with initialWindowMetrics (no first-frame zero-insets flicker)', () => {
    expect(appSource).toBeDefined();
    expect(appSource!.content).toMatch(
      /import\s*\{\s*SafeAreaProvider,\s*initialWindowMetrics\s*\}\s*from\s*'react-native-safe-area-context';/,
    );
    expect(appSource!.content).toContain('initialMetrics={initialWindowMetrics}');
  });

  it('mounts exactly one SafeAreaProvider (nested providers re-measure and flicker)', () => {
    const providerMounts = sources.reduce(
      (count, f) => count + (f.content.match(/<SafeAreaProvider\b/g)?.length ?? 0),
      0,
    );
    expect(providerMounts).toBe(1);
  });

  it('never uses the RN-core SafeAreaView (it ignores the Android edge-to-edge status bar)', () => {
    const offenders = sources.filter(f =>
      /import\s*\{[^}]*\bSafeAreaView\b[^}]*\}\s*from\s*'react-native'\s*;/.test(f.content),
    );
    expect(offenders.map(f => f.relativePath)).toEqual([]);
  });

  it('keeps statusBarStyle() confined to the shared ScreenStatusBar component', () => {
    const callers = sources
      .filter(f => /statusBarStyle\(\)/.test(f.content))
      .map(f => f.relativePath);
    expect(callers).toEqual(['components-next/common/ScreenStatusBar.tsx']);
  });
});
