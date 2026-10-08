import { MESSAGE_TYPES } from '@/constants';
import type { Message } from '@/types';
import {
  getMessageReferral,
  getReferralMediaUrl,
  getReferralSourceUrl,
  isSafeHttpUrl,
  isVideoReferral,
  normalizeMessageReferral,
  shouldShowReferralCard,
} from '../referralUtils';

const imageAdSnakeCase = {
  source_type: 'ad',
  source_id: '52558118838064',
  ref: 'campaign1',
  source_url: 'https://facebook.com/271086052744250_123',
  headline: 'Winter Sale',
  media_type: 'image',
  thumbnail_url: 'https://scontent.xx.fbcdn.net/ad.jpg',
};

const withReferral = (referral: unknown) =>
  ({ referral }) as unknown as Message['contentAttributes'];

const buildMessage = (overrides: Partial<Message> = {}): Message =>
  ({
    id: 1,
    content: 'hello',
    messageType: MESSAGE_TYPES.INCOMING,
    private: false,
    contentAttributes: null,
    attachments: [],
    ...overrides,
  }) as Message;

describe('normalizeMessageReferral', () => {
  it('normalizes backend snake_case keys to camelCase', () => {
    expect(normalizeMessageReferral(imageAdSnakeCase)).toEqual({
      sourceType: 'ad',
      sourceId: '52558118838064',
      ref: 'campaign1',
      sourceUrl: 'https://facebook.com/271086052744250_123',
      headline: 'Winter Sale',
      body: undefined,
      mediaType: 'image',
      thumbnailUrl: 'https://scontent.xx.fbcdn.net/ad.jpg',
      imageUrl: undefined,
      mediaUrl: undefined,
      videoUrl: undefined,
      mediaContentType: undefined,
    });
  });

  it('accepts already-camelized keys from the store transform', () => {
    expect(
      normalizeMessageReferral({
        sourceType: 'ad',
        sourceId: '99',
        sourceUrl: 'https://facebook.com/x',
        headline: 'Hi',
      }),
    ).toMatchObject({ sourceType: 'ad', sourceId: '99', headline: 'Hi' });
  });

  it('returns null for missing, empty, or non-object payloads', () => {
    expect(normalizeMessageReferral(null)).toBeNull();
    expect(normalizeMessageReferral(undefined)).toBeNull();
    expect(normalizeMessageReferral({})).toBeNull();
    expect(normalizeMessageReferral('ad')).toBeNull();
    expect(normalizeMessageReferral([])).toBeNull();
  });

  it('coerces a numeric ad id to string', () => {
    expect(normalizeMessageReferral({ source_type: 'ad', source_id: 99 })).toMatchObject({
      sourceId: '99',
    });
  });
});

describe('getMessageReferral', () => {
  it('reads referral from message contentAttributes', () => {
    const message = buildMessage({ contentAttributes: withReferral(imageAdSnakeCase) });
    expect(getMessageReferral(message)?.headline).toBe('Winter Sale');
  });

  it('returns null when the message has no referral', () => {
    expect(getMessageReferral(buildMessage())).toBeNull();
    expect(getMessageReferral(null)).toBeNull();
    expect(getMessageReferral(undefined)).toBeNull();
  });
});

describe('isSafeHttpUrl', () => {
  it('accepts http and https URLs', () => {
    expect(isSafeHttpUrl('https://facebook.com/123')).toBe(true);
    expect(isSafeHttpUrl('http://example.com/ad.jpg')).toBe(true);
  });

  it('rejects unsafe, empty, and non-string values', () => {
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('ftp://example.com/x')).toBe(false);
    expect(isSafeHttpUrl('')).toBe(false);
    expect(isSafeHttpUrl('   ')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
    expect(isSafeHttpUrl(undefined)).toBe(false);
  });
});

describe('getReferralSourceUrl / getReferralMediaUrl', () => {
  it('returns the source URL only when safe', () => {
    expect(getReferralSourceUrl({ sourceUrl: 'https://facebook.com/123' })).toBe(
      'https://facebook.com/123',
    );
    expect(getReferralSourceUrl({ sourceUrl: 'javascript:alert(1)' })).toBe('');
    expect(getReferralSourceUrl({})).toBe('');
  });

  it('prefers thumbnail over image, media, and video URLs', () => {
    expect(
      getReferralMediaUrl({
        thumbnailUrl: 'https://example.com/thumb.jpg',
        imageUrl: 'https://example.com/image.jpg',
        videoUrl: 'https://example.com/video-thumb.jpg',
      }),
    ).toBe('https://example.com/thumb.jpg');
    expect(getReferralMediaUrl({ videoUrl: 'https://example.com/video-thumb.jpg' })).toBe(
      'https://example.com/video-thumb.jpg',
    );
    expect(getReferralMediaUrl({ thumbnailUrl: 'javascript:alert(1)' })).toBe('');
    expect(getReferralMediaUrl({})).toBe('');
  });
});

describe('isVideoReferral', () => {
  it('detects video by media type or content type', () => {
    expect(isVideoReferral({ mediaType: 'video' })).toBe(true);
    expect(isVideoReferral({ mediaContentType: 'video/mp4' })).toBe(true);
    expect(isVideoReferral({ mediaType: 'image' })).toBe(false);
    expect(isVideoReferral({})).toBe(false);
  });
});

describe('shouldShowReferralCard', () => {
  it('shows for incoming customer messages with referral data', () => {
    const message = buildMessage({ contentAttributes: withReferral(imageAdSnakeCase) });
    expect(shouldShowReferralCard(message)).toBe(true);
  });

  it('hides for outgoing, private, or referral-less messages', () => {
    expect(
      shouldShowReferralCard(
        buildMessage({
          messageType: MESSAGE_TYPES.OUTGOING,
          contentAttributes: withReferral(imageAdSnakeCase),
        }),
      ),
    ).toBe(false);
    expect(
      shouldShowReferralCard(
        buildMessage({ private: true, contentAttributes: withReferral(imageAdSnakeCase) }),
      ),
    ).toBe(false);
    expect(shouldShowReferralCard(buildMessage())).toBe(false);
    expect(shouldShowReferralCard(null)).toBe(false);
  });
});
