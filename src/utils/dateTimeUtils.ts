import {
  differenceInDays,
  differenceInSeconds,
  format,
  formatDistanceToNow,
  fromUnixTime,
  isSameDay,
} from 'date-fns';
import type { Locale } from 'date-fns';
import { arSA, enUS } from 'date-fns/locale';
import i18n from '@/i18n';
import { isRTLLocale } from '@/utils/rtlUtils';
import { UnixTimestamp } from '@/types';

// Arabic month names and ص/م markers; date-fns v4 interpolates counts as
// raw numbers, so digits stay western in both languages (product convention).
const arabicLocale = arSA;

export const getDateLocale = (): Locale => (isRTLLocale(i18n.locale) ? arabicLocale : enUS);

export const formatRelativeTime = (time: number) => {
  const unixTime = fromUnixTime(time);
  return formatDistanceToNow(unixTime, { addSuffix: true, locale: getDateLocale() });
};

const SHORT_UNITS: [string, number][] = [
  ['TIME.YEAR', 31536000],
  ['TIME.MONTH', 2592000],
  ['TIME.DAY', 86400],
  ['TIME.HOUR', 3600],
  ['TIME.MINUTE', 60],
];

// Compact relative time computed from the actual elapsed seconds — never from
// parsing a formatted string, so it works identically in every locale.
export const formatShortRelativeTime = (time: number, withAgo = false) => {
  const seconds = differenceInSeconds(new Date(Date.now()), fromUnixTime(time));
  if (seconds < 60) return i18n.t('TIME.NOW');
  // Arabic unit suffixes glue to the digit without a space ("3يوم"); Latin short
  // units ("3d") stay tight.
  const separator = i18n.locale?.startsWith('ar') ? ' ' : '';
  for (const [unitKey, unitSeconds] of SHORT_UNITS) {
    if (seconds >= unitSeconds) {
      const shortForm = `${Math.floor(seconds / unitSeconds)}${separator}${i18n.t(unitKey)}`;
      return withAgo ? i18n.t('TIME.SHORT_AGO', { value: shortForm }) : shortForm;
    }
  }
  return i18n.t('TIME.NOW');
};

export const formatDate = (date: UnixTimestamp, dateFormat?: string) => {
  // Arabic abbreviated month names (ينا) read poorly; use wide months there.
  const resolvedFormat =
    dateFormat ?? (isRTLLocale(i18n.locale) ? 'MMMM dd, yyyy' : 'MMM dd, yyyy');
  const dateObj = fromUnixTime(date);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (isSameDay(dateObj, today)) {
    return i18n.t('CONVERSATION.TODAY');
  }
  if (isSameDay(dateObj, yesterday)) {
    return i18n.t('CONVERSATION.YESTERDAY');
  }
  return format(dateObj, resolvedFormat, { locale: getDateLocale() });
};

export const unixTimestampToReadableTime = (unixTimestamp: number) => {
  return format(new Date(unixTimestamp * 1000), 'h:mm a', { locale: getDateLocale() });
};

export const getDayDifferenceFromNow = (now: Date, timestampInSeconds: UnixTimestamp) => {
  return differenceInDays(now, fromUnixTime(timestampInSeconds));
};

export const hasOneDayPassed = (timestamp: UnixTimestamp) => {
  if (!timestamp) return true;
  return getDayDifferenceFromNow(new Date(), timestamp) >= 1;
};

export const messageStamp = ({
  time,
  dateFormat = 'h:mm a',
}: {
  time: number;
  dateFormat?: string;
}) => {
  const unixTime = fromUnixTime(time);
  return format(unixTime, dateFormat, { locale: getDateLocale() });
};
