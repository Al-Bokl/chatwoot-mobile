import { computeSafeTopInset } from '../useSafeTopInset';

// Regression pin for the Android cold-start title-bar overlap: the context
// inset can transiently read 0 (or under-report) on the first launch, and the
// value is cached until the next draw, so the clamp must hold it at the static
// status-bar height until a valid measurement lands.
describe('computeSafeTopInset', () => {
  const ANDROID_STATUS_BAR_HEIGHT = 48;

  it('floors a zero/under-reported Android inset at the static status-bar height', () => {
    expect(computeSafeTopInset(0, 'android', ANDROID_STATUS_BAR_HEIGHT)).toBe(
      ANDROID_STATUS_BAR_HEIGHT,
    );
    expect(computeSafeTopInset(24, 'android', ANDROID_STATUS_BAR_HEIGHT)).toBe(
      ANDROID_STATUS_BAR_HEIGHT,
    );
  });

  it('lets a valid Android inset win over the floor', () => {
    expect(computeSafeTopInset(104, 'android', ANDROID_STATUS_BAR_HEIGHT)).toBe(104);
  });

  it('falls back to the raw inset when the static height is unavailable', () => {
    expect(computeSafeTopInset(0, 'android', undefined)).toBe(0);
  });

  it('passes the measured inset through unchanged off Android (iOS behavior preserved)', () => {
    expect(computeSafeTopInset(59, 'ios', ANDROID_STATUS_BAR_HEIGHT)).toBe(59);
    expect(computeSafeTopInset(0, 'ios', ANDROID_STATUS_BAR_HEIGHT)).toBe(0);
  });
});
