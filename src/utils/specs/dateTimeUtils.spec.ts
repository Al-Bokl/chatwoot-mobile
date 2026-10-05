import i18n from '@/i18n';
import {
  formatDate,
  formatShortRelativeTime,
  unixTimestampToReadableTime,
} from '@/utils/dateTimeUtils';

const NOW = new Date(Date.UTC(2023, 1, 14)).valueOf();

describe('formatShortRelativeTime', () => {
  beforeEach(() => {
    // eslint-disable-next-line no-undef
    Date.now = jest.fn(() => NOW);
    i18n.locale = 'en';
  });

  it.each([
    // [secondsAgo, en, enWithAgo, ar, arWithAgo]
    [30, 'now', 'now', 'الآن', 'الآن'],
    [90, '1m', '1m ago', '1 د', 'منذ 1 د'],
    [2 * 3600, '2h', '2h ago', '2 س', 'منذ 2 س'],
    [3 * 86400, '3d', '3d ago', '3 يوم', 'منذ 3 يوم'],
    [6 * 2592000, '6mo', '6mo ago', '6 شهر', 'منذ 6 شهر'],
    [2 * 31536000, '2y', '2y ago', '2 سنة', 'منذ 2 سنة'],
  ])('%ss ago: en "%s"/"%s", ar "%s"/"%s"', (secondsAgo, en, enAgo, ar, arAgo) => {
    const timestamp = NOW / 1000 - secondsAgo;
    expect(formatShortRelativeTime(timestamp)).toBe(en);
    expect(formatShortRelativeTime(timestamp, true)).toBe(enAgo);
    i18n.locale = 'ar';
    expect(formatShortRelativeTime(timestamp)).toBe(ar);
    expect(formatShortRelativeTime(timestamp, true)).toBe(arAgo);
    i18n.locale = 'en';
  });
});

describe('locale-aware formatting', () => {
  afterEach(() => {
    i18n.locale = 'en';
  });

  it('formats dates with English months in en', () => {
    i18n.locale = 'en';
    // 2023-01-05 12:00 UTC
    expect(formatDate(1672915200)).toBe('Jan 05, 2023');
  });

  it('formats dates with Arabic months and western numerals in ar', () => {
    i18n.locale = 'ar';
    const value = formatDate(1672915200);
    expect(value).toContain('05');
    expect(value).toMatch(/2023/);
    expect(value).not.toMatch(/[٠-٩]/);
    expect(value).toContain('يناير');
  });

  it('formats time with localized meridiem', () => {
    // 21:05 local time on 2023-01-01
    const timestamp = new Date(2023, 0, 1, 21, 5).getTime() / 1000;
    i18n.locale = 'en';
    expect(unixTimestampToReadableTime(timestamp)).toBe('9:05 PM');
    i18n.locale = 'ar';
    expect(unixTimestampToReadableTime(timestamp)).toBe('9:05 م');
  });
});
