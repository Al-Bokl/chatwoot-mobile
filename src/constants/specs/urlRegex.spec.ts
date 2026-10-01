import { URL_WITHOUT_HTTP_REGEX } from '../index';

describe('URL_WITHOUT_HTTP_REGEX', () => {
  it('accepts installation URLs stably across repeated validations', () => {
    const values = [
      'http://localhost:3001',
      'chat.albokl.com',
      'localhost:3001',
      'https://chat.albokl.com',
    ];
    for (const value of values) {
      // Twice on purpose: a stateful (g-flagged) regex alternates results.
      expect(URL_WITHOUT_HTTP_REGEX.test(value)).toBe(true);
      expect(URL_WITHOUT_HTTP_REGEX.test(value)).toBe(true);
    }
  });

  it('rejects empty and scheme-only values', () => {
    expect(URL_WITHOUT_HTTP_REGEX.test('')).toBe(false);
    expect(URL_WITHOUT_HTTP_REGEX.test('http://')).toBe(false);
  });
});
