import type { Conversation } from '@/types';
import { getForwardDestinations, shouldFetchForwardDestinations } from '../forwardMessageUtils';

const buildConversation = (overrides: Partial<Record<string, unknown>> = {}): Conversation =>
  ({
    id: 1,
    meta: { sender: { name: 'Ahmed Fouad' } },
    ...overrides,
  }) as unknown as Conversation;

describe('shouldFetchForwardDestinations', () => {
  it('requests destinations from the backend when the store is empty (deep link flow)', () => {
    expect(shouldFetchForwardDestinations(0)).toBe(true);
  });

  it('reuses the store when it already has conversations', () => {
    expect(shouldFetchForwardDestinations(3)).toBe(false);
  });
});

describe('getForwardDestinations', () => {
  const source = buildConversation({ id: 10, meta: { sender: { name: 'Source Chat' } } });
  const ahmed = buildConversation({ id: 1, meta: { sender: { name: 'Ahmed Fouad' } } });
  const sara = buildConversation({ id: 22, meta: { sender: { name: 'Sara' } } });
  const noSender = buildConversation({ id: 30, meta: {} });

  const conversations = [source, ahmed, sara, noSender];

  it('excludes the source conversation', () => {
    const result = getForwardDestinations(conversations, 10, '');

    expect(result.map(({ id }) => id)).toEqual([1, 22, 30]);
  });

  it('returns every other conversation when the search term is empty', () => {
    const result = getForwardDestinations(conversations, 10, '   ');

    expect(result).toHaveLength(3);
  });

  it('matches sender names case-insensitively', () => {
    const result = getForwardDestinations(conversations, 10, 'ahmed');

    expect(result.map(({ id }) => id)).toEqual([1]);
  });

  it('matches the conversation display id', () => {
    const result = getForwardDestinations(conversations, 10, '22');

    expect(result.map(({ id }) => id)).toEqual([22]);
  });

  it('matches the sender phone number', () => {
    const khalid = buildConversation({
      id: 40,
      meta: { sender: { name: 'خالد صالح', phoneNumber: '+966501234567' } },
    });

    const byFullNumber = getForwardDestinations([source, khalid], 10, '966501234567');
    expect(byFullNumber.map(({ id }) => id)).toEqual([40]);

    const byLocalPart = getForwardDestinations([source, khalid], 10, '501234567');
    expect(byLocalPart.map(({ id }) => id)).toEqual([40]);
  });

  it('falls back to id matching for conversations without a sender', () => {
    const result = getForwardDestinations(conversations, 10, '30');

    expect(result.map(({ id }) => id)).toEqual([30]);
  });

  it('returns nothing when no destination matches', () => {
    expect(getForwardDestinations(conversations, 10, 'nonexistent')).toEqual([]);
  });
});
