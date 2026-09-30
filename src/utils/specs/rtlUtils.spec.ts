import { isRTLLocale } from '../rtlUtils';

describe('isRTLLocale', () => {
  it.each([
    ['ar', true],
    ['ar-EG', true],
    ['ar_EG', true],
    ['AR', true],
    ['en', false],
    ['en-US', false],
    ['fr', false],
    ['', false],
    [undefined as unknown as string, false],
  ])('maps locale %s to RTL=%s', (locale, expected) => {
    expect(isRTLLocale(locale)).toBe(expected);
  });
});
