import { settingsSlice } from '../settingsSlice';

// The product default is Light Mode: a fresh install (or a reset store, which
// re-derives state through the reducer's initial value) must resolve to
// 'light' — never 'system' — so the DirectionGate starts on the light palette
// even when the OS is in dark mode. Persisted preferences still win after
// rehydration; this only guards the initial value.
describe('settingsSlice defaults', () => {
  it('defaults the theme to light', () => {
    const state = settingsSlice.reducer(undefined, { type: '@@INIT' });
    expect(state.theme).toBe('light');
  });

  it('still accepts explicit theme selections', () => {
    const dark = settingsSlice.reducer(undefined, {
      type: 'settings/setTheme',
      payload: 'dark',
    });
    expect(dark.theme).toBe('dark');

    const system = settingsSlice.reducer(undefined, {
      type: 'settings/setTheme',
      payload: 'system',
    });
    expect(system.theme).toBe('system');
  });
});
