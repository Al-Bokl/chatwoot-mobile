import { tailwind } from '../tailwind';

// Guards the centralized colour tokens added in tailwind.config.ts. Components
// resolve these through `tailwind.color('token')` (RN colour props) and token
// classes (`bg-overlay`), so a broken token name must fail here, not silently
// render undefined colours at runtime.
describe('theme tokens', () => {
  it('exposes the Albokl brand palette', () => {
    expect(tailwind.color('primary')).toBe('#00468B');
    expect(tailwind.color('secondary')).toBe('#FBCA04');
    expect(tailwind.color('brandGray')).toBe('#CECECE');
  });

  it('resolves the semantic tokens components consume', () => {
    expect(tailwind.color('surface')).toBe('#ffffff');
    expect(tailwind.color('shadow')).toBe('#00000040');
    expect(tailwind.color('shadowStrong')).toBe('#00000066');
    expect(tailwind.color('black')).toBe('#000');
    expect(tailwind.color('snow')).toBe('#ffffff');
    expect(tailwind.color('slaMissed')).toBe('#E13D45');
    expect(tailwind.color('slaNeutral')).toBe('#BBBBBB');
    expect(tailwind.color('presenceOnline')).toBe('#44ce4b');
    expect(tailwind.color('presenceBusy')).toBe('#ffc532');
    expect(tailwind.color('presenceOffline')).toBe('#779bbb');
    expect(tailwind.color('copilotText')).toBe('#4747C2');
    expect(tailwind.color('switchTrackOff')).toBe('#C9D7E3');
    expect(tailwind.color('switchTrackOn')).toBe('#1F93FF');
  });

  it('resolves token classes to their exact values', () => {
    expect(tailwind.style('bg-overlay')).toMatchObject({ backgroundColor: '#00000009' });
    expect(tailwind.style('border-borderSubtle')).toMatchObject({ borderColor: '#0000000F' });
    expect(tailwind.style('text-copilotText')).toMatchObject({ color: '#4747C2' });
    expect(tailwind.style('bg-copilotSurface')).toMatchObject({ backgroundColor: '#E0E0FD' });
    expect(tailwind.style('bg-copilotAccent')).toMatchObject({ backgroundColor: '#5B5BD6' });
    expect(tailwind.style('bg-copilotAccentDisabled')).toMatchObject({
      backgroundColor: '#9B9EF0',
    });
  });
});
