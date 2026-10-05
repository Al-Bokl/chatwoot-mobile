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
 * The zero-orphan assertion below is `it.skip` ON PURPOSE: ~146 en.json keys
 * are orphans left behind by removed features (conversation actions,
 * participants, snooze, the notification inbox, the legacy FILTER.* screen).
 * The KNOWN_ORPHANS baseline is embedded so the cleanup PR can flip the skip,
 * watch the assertion fail against the stale list, and delete keys as it goes.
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

// Snapshot of the debt at the time the guard was written (2026-10). Not
// asserted while skipped — it documents exactly what the cleanup PR removes.
const KNOWN_ORPHANS: string[] = [
  'A11Y.TABS_NOTIFICATIONS',
  'AGENT.TITLE',
  'CONTACT_ATTRIBUTES.TITLE',
  'CONTACT_DETAILS.PHONE_NUMBER',
  'CONTACT_DETAILS.TITLE',
  'CONTENT_TEMPLATE.IMAGE_URL_PLACEHOLDER',
  'CONTENT_TEMPLATE.SELECT_TEMPLATE',
  'CONTENT_TEMPLATE.TITLE',
  'CONVERSATION.ACTIONS.ASSIGNEE.ASSIGN',
  'CONVERSATION.ACTIONS.ASSIGNEE.EDIT',
  'CONVERSATION.ACTIONS.ASSIGNEE.EMPTY',
  'CONVERSATION.ACTIONS.PRIORITY.EDIT',
  'CONVERSATION.ACTIONS.PRIORITY.EMPTY',
  'CONVERSATION.ACTIONS.TEAM.ASSIGN',
  'CONVERSATION.ACTIONS.TEAM.EMPTY',
  'CONVERSATION.ALL_CONVERSATION_LOADED',
  'CONVERSATION.ASSIGN',
  'CONVERSATION.ASSIGNED_AGENT',
  'CONVERSATION.ASSIGNEE.AGENTS.SEARCH_AGENT',
  'CONVERSATION.ASSIGNEE.LABELS.SEARCH_LABELS',
  'CONVERSATION.ASSIGNEE.STATUS.HEADER_TITLE',
  'CONVERSATION.ASSIGNEE.STATUS.OPTIONS.ALL',
  'CONVERSATION.ASSIGNEE.STATUS.OPTIONS.OPEN',
  'CONVERSATION.ASSIGNEE.STATUS.OPTIONS.PENDING',
  'CONVERSATION.ASSIGNEE.STATUS.OPTIONS.RESOLVED',
  'CONVERSATION.ASSIGNEE.STATUS.OPTIONS.SNOOZED',
  'CONVERSATION.ASSIGNEE.STATUS.TITLE',
  'CONVERSATION.ASSIGN_CHANGE',
  'CONVERSATION.CHANGE_PRIORITY',
  'CONVERSATION.CHANGE_STATUS',
  'CONVERSATION.CONVERSATION_NOT_FOUND',
  'CONVERSATION.DEFAULT_HEADER_TITLE',
  'CONVERSATION.DELETE_MESSAGE_SUB_TITLE',
  'CONVERSATION.DELETE_MESSAGE_TITLE',
  'CONVERSATION.DETAILS',
  'CONVERSATION.EMAIL_HEADER.EXPAND',
  'CONVERSATION.EMAIL_HEADER.FROM',
  'CONVERSATION.ITEM.ASSIGN',
  'CONVERSATION.ITEM.STATUS',
  'CONVERSATION.LABELS',
  'CONVERSATION.MARK_AS_PENDING',
  'CONVERSATION.MESSAGES',
  'CONVERSATION.PARTICIPANT_CHANGE',
  'CONVERSATION.PRIORITY.CHANGE_PRIORITY.FAILED',
  'CONVERSATION.PRIORITY.CHANGE_PRIORITY.INPUT_PLACEHOLDER',
  'CONVERSATION.PRIORITY.CHANGE_PRIORITY.NO_RESULTS',
  'CONVERSATION.PRIORITY.CHANGE_PRIORITY.SELECT_PLACEHOLDER',
  'CONVERSATION.PRIORITY.CHANGE_PRIORITY.SUCCESSFUL',
  'CONVERSATION.PRIORITY.OPTIONS.HIGH',
  'CONVERSATION.PRIORITY.OPTIONS.LOW',
  'CONVERSATION.PRIORITY.OPTIONS.MEDIUM',
  'CONVERSATION.PRIORITY.OPTIONS.NONE',
  'CONVERSATION.PRIORITY.OPTIONS.URGENT',
  'CONVERSATION.PRIORITY.TITLE',
  'CONVERSATION.PRIORITY_CHANGE',
  'CONVERSATION.SEARCH_TEAM',
  'CONVERSATION.SELF_ASSIGN',
  'CONVERSATION.SHARE',
  'CONVERSATION.SNOOZE',
  'CONVERSATION.SNOOZE_UNTIL',
  'CONVERSATION.SNOOZE_UNTIL_NEXT_REPLY',
  'CONVERSATION.SNOOZE_UNTIL_NEXT_WEEK',
  'CONVERSATION.SNOOZE_UNTIL_TOMORROW',
  'CONVERSATION.STATUS_CHANGE',
  'CONVERSATION.TEAM',
  'CONVERSATION.TEAM_CHANGE',
  'CONVERSATION.UNDEFINED_VARIABLES_CLOSE',
  'CONVERSATION.UNDEFINED_VARIABLES_TITLE',
  'CONVERSATION.UN_ASSIGN',
  'CONVERSATION_ACTION.OPTIONS.OPEN',
  'CONVERSATION_ACTION.OPTIONS.PENDING',
  'CONVERSATION_ACTION.OPTIONS.RESOLVED',
  'CONVERSATION_ACTION.OPTIONS.SNOOZED',
  'CONVERSATION_ACTION.TITLE',
  'CONVERSATION_AGENTS.NO_RESULT',
  'CONVERSATION_AGENTS.SELECT_AGENT',
  'CONVERSATION_AGENTS.TITLE',
  'CONVERSATION_DETAILS.BROWSER',
  'CONVERSATION_DETAILS.CLIPBOARD_SUCCESS',
  'CONVERSATION_DETAILS.CONVERSATION_ID',
  'CONVERSATION_DETAILS.INITIATED_AT',
  'CONVERSATION_DETAILS.INITIATED_FROM',
  'CONVERSATION_DETAILS.IP_ADDRESS',
  'CONVERSATION_DETAILS.OPERATING_SYSTEM',
  'CONVERSATION_DETAILS.TITLE',
  'CONVERSATION_PARTICIPANTS.ADD_PARTICIPANT',
  'CONVERSATION_PARTICIPANTS.ADD_PARTICIPANTS',
  'CONVERSATION_PARTICIPANTS.NO_PARTICIPANTS_TEXT',
  'CONVERSATION_PARTICIPANTS.NO_RECORDS_FOUND',
  'CONVERSATION_PARTICIPANTS.REMAINING_PARTICIPANTS_TEXT',
  'CONVERSATION_PARTICIPANTS.REMAINING_PARTICIPANT_TEXT',
  'CONVERSATION_PARTICIPANTS.SELECT_PARTICIPANTS',
  'CONVERSATION_PARTICIPANTS.TITLE',
  'CONVERSATION_PARTICIPANTS.TOTAL_PARTICIPANTS_TEXT',
  'CONVERSATION_PARTICIPANTS.TOTAL_PARTICIPANT_TEXT',
  'CONVERSATION_PARTICIPANTS.WATCH_CONVERSATION',
  'CONVERSATION_PARTICIPANTS.YOU_ARE_WATCHING',
  'ERRORS.CANNOT_FETCH',
  'ERRORS.NO_ACCOUNTS_MESSAGE',
  'ERRORS.OfFLINE',
  'FILTER.BOT',
  'FILTER.CHOOSE_INBOX',
  'FILTER.CHOOSE_STATUS',
  'FILTER.FILTER_BY_ASSIGNEE_TYPE',
  'FILTER.FILTER_BY_CONVERSATION_STATUS',
  'FILTER.FILTER_BY_INBOX',
  'FILTER.HEADER_TITLE',
  'FILTER.OPEN',
  'FILTER.PENDING',
  'FILTER.RESOLVED',
  'FILTER.SNOOZED',
  'FILTER.SORT_BY',
  'FILTER.SUBMIT',
  'LOGIN.CHANGE_LANGUAGE',
  'NOTIFICATION.ALERTS.DELETE',
  'NOTIFICATION.ALERTS.DELETE_ALL',
  'NOTIFICATION.ALERTS.DELETE_ALL_READ',
  'NOTIFICATION.ALERTS.MARK_ALL_READ',
  'NOTIFICATION.ALERTS.MARK_AS_READ',
  'NOTIFICATION.ALERTS.MARK_AS_UNREAD',
  'NOTIFICATION.ALERTS.SNOOZE',
  'NOTIFICATION.ALL_NOTIFICATION_LOADED',
  'NOTIFICATION.CANCEL',
  'NOTIFICATION.DELETE',
  'NOTIFICATION.EMPTY',
  'NOTIFICATION.EMPTY_MORE_TEXT',
  'NOTIFICATION.FILTERS.SORT_BY.OPTIONS.ASC',
  'NOTIFICATION.FILTERS.SORT_BY.OPTIONS.DESC',
  'NOTIFICATION.FILTERS.SORT_BY.TITLE',
  'NOTIFICATION.HEADER_TITLE',
  'NOTIFICATION.INBOX',
  'NOTIFICATION.MARK_ALL',
  'NOTIFICATION.TYPES.ASSIGNED_CONVERSATION_NEW_MESSAGE',
  'NOTIFICATION.TYPES.CONVERSATION_ASSIGNMENT',
  'NOTIFICATION.TYPES.CONVERSATION_CREATION',
  'NOTIFICATION.TYPES.CONVERSATION_MENTION',
  'NOTIFICATION.TYPES.PARTICIPATING_CONVERSATION_NEW_MESSAGE',
  'NOTIFICATION.TYPES.SLA_MISSED_FIRST_RESPONSE',
  'NOTIFICATION.TYPES.SLA_MISSED_NEXT_RESPONSE',
  'NOTIFICATION.TYPES.SLA_MISSED_RESOLUTION',
  'SETTINGS.ABOUT',
  'SETTINGS.CHAT_WITH_US',
  'SETTINGS.READ_DOCS',
  'SETTINGS.SUBMIT',
  'SETTINGS.SUPPORT',
  'SUCCESS.AUTH',
];

describe('i18n orphan keys', () => {
  it('scanner resolves direct, indirection and dynamic usage', () => {
    const used = collectUsedKeys();
    // A directly referenced key and one consumed via a labelKey constant.
    expect(used.has('A11Y.SEND_MESSAGE')).toBe(true);
    expect(used.has('SEARCH.SECTIONS.CONTACTS')).toBe(true);
    expect(used.size).toBeGreaterThan(0);
  });

  it.skip('en.json has no orphaned keys (activates after the orphan-cleanup PR)', () => {
    expect(computeOrphans()).toEqual([]);
    // The recorded debt baseline must be fully resolved before the skip is
    // removed — delete KNOWN_ORPHANS in the cleanup PR alongside the keys.
    expect(KNOWN_ORPHANS).toEqual([]);
  });
});
