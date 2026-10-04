import { setDarkMode, tailwind } from '../tailwind';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const darkColors = require('../colors/dark') as Record<string, Record<string, string>>;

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
    expect(tailwind.style('bg-inputBg')).toMatchObject({
      backgroundColor: 'hsla(0, 0%, 0%, 0.078)',
    });
    expect(tailwind.style('text-copilotText')).toMatchObject({ color: '#4747C2' });
    expect(tailwind.style('bg-copilotSurface')).toMatchObject({ backgroundColor: '#E0E0FD' });
    expect(tailwind.style('bg-copilotAccent')).toMatchObject({ backgroundColor: '#5B5BD6' });
    expect(tailwind.style('bg-copilotAccentDisabled')).toMatchObject({
      backgroundColor: '#9B9EF0',
    });
  });
});

describe('dark mode tokens', () => {
  afterEach(() => {
    setDarkMode(false);
  });

  it('maps role tokens to dark-palette steps with clear hierarchy, never pure black', () => {
    setDarkMode(true);
    // Background/elevated surface: grayDark-50 (hsl 0,0%,10.5%) — not #000000.
    expect(tailwind.color('surface')).toBe(darkColors.grayDark[50]);
    expect(tailwind.color('bg-white')).toBe(darkColors.grayDark[50]);
    // Icon ink / high-contrast text: near-white, mirroring `black`.
    expect(tailwind.color('ink')).toBe(darkColors.grayDark[950]);
    expect(tailwind.color('text-black')).toBe(darkColors.grayDark[950]);
    // Hairline borders flip to white-alpha so they stay visible on dark.
    expect(tailwind.color('borderSubtle')).toBe(darkColors.grayDarkA[200]);
    expect(tailwind.color('switchTrackOff')).toBe(darkColors.grayDark[600]);
    expect(tailwind.color('copilotSurface')).toBe(darkColors.indigoDark[100]);
    expect(tailwind.color('copilotText')).toBe(darkColors.indigoDark[900]);
    // Input fields become raised dark-gray surfaces, distinct from the page.
    expect(tailwind.color('inputBg')).toBe(darkColors.grayDark[200]);
  });

  it('keeps muted meta text and private-note surfaces readable in dark', () => {
    setDarkMode(true);
    // System notes / date separators / typing indicator: the black-alpha A11
    // text step flips to the white-alpha dark text tone, A12 (delivery-status
    // tick ink on raised bubbles) with it, and A3 (hairline dividers — tab
    // bar, email-head rows) becomes a white-alpha hairline.
    expect(tailwind.style('text-blackA-A11')).toMatchObject({ color: darkColors.grayDarkA[900] });
    expect(tailwind.style('text-blackA-A12')).toMatchObject({ color: darkColors.grayDarkA[950] });
    expect(tailwind.style('bg-blackA-A3')).toMatchObject({
      backgroundColor: darkColors.grayDarkA[100],
    });
    // Private-note bubbles and the private composer input rise above the page
    // background (amberDark-100 matches the page lightness, so the surface
    // would otherwise disappear).
    expect(tailwind.style('bg-amber-100')).toMatchObject({
      backgroundColor: darkColors.amberDark[200],
    });
    // Composer/action SVG strokes resolve `black` to near-white in dark.
    expect(tailwind.color('black')).toBe(darkColors.grayDark[950]);
    // The private-mode lock chip resolves `white` to the dark surface tone.
    expect(tailwind.color('white')).toBe(darkColors.grayDark[50]);
    // Tab bar active fill: near-white ink in dark (brand primary is ~1.6:1 on
    // the dark bar).
    expect(tailwind.color('tabActive')).toBe(darkColors.grayDark[950]);
  });

  it('keeps brand colours and mode-invariant tokens identical to light', () => {
    setDarkMode(true);
    expect(tailwind.color('primary')).toBe('#00468B');
    expect(tailwind.color('secondary')).toBe('#FBCA04');
    expect(tailwind.color('brandGray')).toBe('#CECECE');
    expect(tailwind.color('snow')).toBe('#ffffff');
    expect(tailwind.color('overlay')).toBe('#00000009');
    expect(tailwind.color('shadow')).toBe('#00000040');
    expect(tailwind.color('slaMissed')).toBe('#E13D45');
    expect(tailwind.color('presenceOnline')).toBe('#44ce4b');
    expect(tailwind.color('copilotAccent')).toBe('#5B5BD6');
    expect(tailwind.color('switchTrackOn')).toBe('#1F93FF');
  });

  it('restores exact light values when dark mode is switched off', () => {
    setDarkMode(true);
    setDarkMode(false);
    expect(tailwind.color('surface')).toBe('#ffffff');
    expect(tailwind.color('ink')).toBe('#171717');
    expect(tailwind.color('borderSubtle')).toBe('#0000000F');
    expect(tailwind.color('switchTrackOff')).toBe('#C9D7E3');
    expect(tailwind.color('copilotSurface')).toBe('#E0E0FD');
    expect(tailwind.color('copilotText')).toBe('#4747C2');
    expect(tailwind.color('inputBg')).toBe('hsla(0, 0%, 0%, 0.078)');
    expect(tailwind.color('bg-white')).toBe('#fff');
    expect(tailwind.color('text-black')).toBe('#000');
    expect(tailwind.style('bg-white')).toMatchObject({ backgroundColor: '#fff' });
    // Muted meta text and note surfaces keep their light values untouched.
    expect(tailwind.style('text-blackA-A11')).toMatchObject({
      color: 'hsla(0, 0%, 0%, 0.608)',
    });
    expect(tailwind.style('bg-blackA-A3')).toMatchObject({
      backgroundColor: 'hsla(0, 0%, 0%, 0.055)',
    });
    expect(tailwind.style('bg-amber-100')).toMatchObject({
      backgroundColor: 'hsl(45, 100%, 90.8%)',
    });
    // The tab-active token keeps the brand primary in light.
    expect(tailwind.color('tabActive')).toBe('#00468B');
  });
});
