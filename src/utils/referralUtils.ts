import { MESSAGE_TYPES } from '@/constants';
import type { Message, MessageReferral } from '@/types';

type RawRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is RawRecord => {
  return !!value && typeof value === 'object' && !Array.isArray(value);
};

const readKey = (raw: RawRecord, camel: string, snake: string): unknown => {
  return raw[camel] ?? raw[snake];
};

const asString = (value: unknown): string | undefined => {
  if (typeof value === 'string' && value !== '') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
};

/**
 * Normalizes the backend `content_attributes.referral` payload into the
 * camelCase shape the UI consumes. The API sends snake_case keys, but every
 * store ingress path deep-camelizes messages (see `transformMessage`), and
 * realtime payloads may arrive either way — so both casings are accepted.
 * Returns null when there is no usable referral content.
 */
export const normalizeMessageReferral = (raw: unknown): MessageReferral | null => {
  if (!isRecord(raw)) {
    return null;
  }
  const referral: MessageReferral = {
    sourceType: asString(readKey(raw, 'sourceType', 'source_type')),
    sourceId: asString(readKey(raw, 'sourceId', 'source_id')),
    ref: asString(readKey(raw, 'ref', 'ref')),
    sourceUrl: asString(readKey(raw, 'sourceUrl', 'source_url')),
    headline: asString(readKey(raw, 'headline', 'headline')),
    body: asString(readKey(raw, 'body', 'body')),
    mediaType: asString(readKey(raw, 'mediaType', 'media_type')),
    thumbnailUrl: asString(readKey(raw, 'thumbnailUrl', 'thumbnail_url')),
    imageUrl: asString(readKey(raw, 'imageUrl', 'image_url')),
    mediaUrl: asString(readKey(raw, 'mediaUrl', 'media_url')),
    videoUrl: asString(readKey(raw, 'videoUrl', 'video_url')),
    mediaContentType: asString(readKey(raw, 'mediaContentType', 'media_content_type')),
  };
  const hasContent = Object.values(referral).some(value => value !== undefined);
  return hasContent ? referral : null;
};

export const getMessageReferral = (message: Message | null | undefined): MessageReferral | null => {
  return normalizeMessageReferral(message?.contentAttributes?.referral);
};

/**
 * Mirrors the web `WhatsappReferral` safeUrl: only http(s) targets are
 * openable. Anything else (including `javascript:`) drops the link while the
 * card text still renders.
 */
export const isSafeHttpUrl = (value: unknown): boolean => {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  try {
    if (typeof URL !== 'undefined') {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
  } catch {
    return false;
  }
  return /^https?:\/\//i.test(trimmed);
};

export const getReferralSourceUrl = (referral: MessageReferral): string => {
  return referral.sourceUrl && isSafeHttpUrl(referral.sourceUrl) ? referral.sourceUrl : '';
};

/**
 * Web parity (`WhatsappReferral.vue`): thumbnail first, then image/media/video
 * fallbacks. Facebook ad referrals only ever set `thumbnailUrl` (+ `videoUrl`
 * for video ads, which per Meta is a thumbnail URL, not a playable file).
 */
export const getReferralMediaUrl = (referral: MessageReferral): string => {
  const candidate =
    referral.thumbnailUrl ?? referral.imageUrl ?? referral.mediaUrl ?? referral.videoUrl;
  return candidate && isSafeHttpUrl(candidate) ? candidate : '';
};

export const isVideoReferral = (referral: MessageReferral): boolean => {
  return referral.mediaType === 'video' || !!referral.mediaContentType?.startsWith('video/');
};

/**
 * Web parity (`Message.vue` shouldShowWhatsappReferral): incoming customer
 * messages carrying referral data. Channel-agnostic on purpose — the same card
 * serves Messenger and WhatsApp referrals without channel branching.
 */
export const shouldShowReferralCard = (message: Message | null | undefined): boolean => {
  if (!message || message.private) {
    return false;
  }
  return message.messageType === MESSAGE_TYPES.INCOMING && !!getMessageReferral(message);
};
