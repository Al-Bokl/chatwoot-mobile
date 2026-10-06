import fs from 'fs';
import path from 'path';

import en from '../en.json';

type LocaleTree = Record<string, unknown>;

/**
 * Orphan-key guard: statically scans src/ for i18n key usage and diffs it
 * against en.json's leaf keys. Keys defined in en.json but never referenced
 * from app code are "orphans" — dead weight that drifts out of translation
 * parity and misleads the next reader.
 *
 * Usage patterns the scanner understands:
 *
 * 1. Direct literals — `i18n.t('SOME.KEY')` / `I18n.t('SOME.KEY')`, including
 *    ternaries and multiline calls (any key-shaped quoted string within 200
 *    characters after the call opening is credited).
 *
 * 2. labelKey/titleKey-style constant indirection — `labelKey: 'SOME.KEY'`
 *    (plus `label:` / `title:`) object fields whose values are passed to
 *    `i18n.t(option.labelKey)` elsewhere.
 *
 * 3. Dynamic-prefix allowlist — key families whose literals are assembled at
 *    runtime with template literals; every key under these prefixes is treated
 *    as used:
 *      - `AVAILABILITY.*`                  (AvailabilityStatusList.tsx)
 *      - `SLA.*`                           (SLAIndicator.tsx, ChatHeaderContainer.tsx)
 *      - `NOTIFICATION_PREFERENCE.*`       (NotificationPreferences.tsx)
 *      - `CONVERSATION.FILTERS.*`          (FilterBar, Status/AssigneeType/SortByFilters)
 *      - `CONVERSATION.ATTACHMENTS.*`      (ConversationLastMessage.tsx)
 *
 * 4. Constant-array allowlist — key-shaped arrays that are not named
 *    labelKey/titleKey:
 *      - src/utils/dateTimeUtils.ts SHORT_UNITS -> `TIME.*`
 *
 * The zero-orphan assertion below is active. The ~146 orphans it used to
 * flag — dead keys left behind by removed features (conversation actions,
 * participants, snooze, the notification inbox, the legacy FILTER.* screen)
 * — were deleted from en.json/ar.json in the 2026-10 cleanup PR, and the
 * KNOWN_ORPHANS baseline was emptied to record that the debt is resolved.
 * If this assertion fails, either a key was deleted from use or a new dead
 * key was added; remove the key from en.json/ar.json, not the assertion.
 */
const SKIP = /node_modules|stories|specs|__tests__|__mocks__|\.storybook|\.spec\.|\.test\./;

const DYNAMIC_PREFIXES = [
  'AVAILABILITY.',
  'SLA.',
  'NOTIFICATION_PREFERENCE.',
  'CONVERSATION.FILTERS.',
  'CONVERSATION.ATTACHMENTS.',
];

const INDIRECT_ALLOWLIST: { file: string; prefixes: string[] }[] = [
  { file: 'src/utils/dateTimeUtils.ts', prefixes: ['TIME.'] },
];

const collectLeafKeys = (tree: LocaleTree, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) => {
    const keyPath = prefix ? `${prefix}.${key}` : key;
    return value !== null && typeof value === 'object'
      ? collectLeafKeys(value as LocaleTree, keyPath)
      : [keyPath];
  });

const collectUsedKeys = (): Set<string> => {
  const used = new Set<string>();
  const walk = (dir: string) => {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(entry => {
      const filePath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.test(filePath)) walk(filePath);
        return;
      }
      if (!/\.(tsx?|js)$/.test(entry.name) || SKIP.test(filePath)) return;
      const source = fs.readFileSync(filePath, 'utf8');
      for (const call of source.matchAll(/\b[Ii]18n\.t\(/g)) {
        const callWindow = source.slice(call.index, call.index + 200);
        for (const literal of callWindow.matchAll(/['"]([A-Z][A-Z0-9_]*(?:\.[A-Z0-9_]+)+)['"]/g)) {
          used.add(literal[1]);
        }
      }
      for (const literal of source.matchAll(
        /(?:labelKey|titleKey|label|title)\s*:\s*['"]([A-Z][A-Z0-9_]*(?:\.[A-Z0-9_]+)+)['"]/g,
      )) {
        used.add(literal[1]);
      }
    });
  };
  walk(path.join(__dirname, '..', '..'));
  return used;
};

const computeOrphans = (): string[] => {
  const used = collectUsedKeys();
  const prefixAllowed = (key: string) =>
    DYNAMIC_PREFIXES.some(prefix => key.startsWith(prefix)) ||
    INDIRECT_ALLOWLIST.some(entry => entry.prefixes.some(prefix => key.startsWith(prefix)));
  return collectLeafKeys(en as LocaleTree).filter(key => !used.has(key) && !prefixAllowed(key));
};

// Baseline of the 2026-10 debt snapshot, fully resolved by the cleanup PR
// that deleted all 146 recorded keys from en.json/ar.json. Kept (empty) so
// the regression assertion below can still prove it stays resolved.
const KNOWN_ORPHANS: string[] = [];

describe('i18n orphan keys', () => {
  it('scanner resolves direct, indirection and dynamic usage', () => {
    const used = collectUsedKeys();
    // A directly referenced key and one consumed via a labelKey constant.
    expect(used.has('A11Y.SEND_MESSAGE')).toBe(true);
    expect(used.has('SEARCH.SECTIONS.CONTACTS')).toBe(true);
    expect(used.size).toBeGreaterThan(0);
  });

  it('en.json has no orphaned keys', () => {
    expect(computeOrphans()).toEqual([]);
    // The recorded debt baseline must stay fully resolved — a non-empty
    // baseline means dead keys were reintroduced; delete the keys, not this.
    expect(KNOWN_ORPHANS).toEqual([]);
  });
});
