import { create } from 'twrnc';

import { twConfig } from './tailwind.config';

// ---------------------------------------------------------------------------
// Arabic font substitution
//
// Inter ships no Arabic glyphs, so Arabic text rendered through the Inter
// families fell back to a platform font (inconsistent metrics/quality). When
// the active locale is Arabic the four Inter weights are swapped for the
// matching Noto Sans Arabic weights — applied here, the single place every
// `tailwind.style(...)` call resolves, so all screens are covered without
// touching hundreds of call sites. Latin locales are unaffected.
const ARABIC_FONT_BY_INTER: Record<string, string> = {
  'Inter-400-20': 'NotoSansArabic-Regular',
  'Inter-420-20': 'NotoSansArabic-Regular',
  'Inter-500-24': 'NotoSansArabic-Medium',
  'Inter-580-24': 'NotoSansArabic-SemiBold',
  'Inter-600-20': 'NotoSansArabic-SemiBold',
};

// ---------------------------------------------------------------------------
// Dark mode
//
// Every call site was authored against the light Radix palette, so a real dark
// theme is a colour re-mapping, not ~300 hand-edited class strings. Radix themes
// are step-aligned (step 1 is the app background, step 12 the high-contrast text,
// in BOTH modes), so `gray-4` in dark mode plays the same role as `gray-4` in
// light mode. The dark instance therefore registers the same token NAMES
// (`gray-4`, `slate-11`, ...) with the dark values.
//
// Two twrnc instances are built once at module load and swapped by reference —
// no per-call string rewriting, so switching themes costs nothing at render time.
const lightInstance = create(twConfig);

const DARK_PALETTE: Record<string, Record<string, string>> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SOURCE_DARK_COLORS = require('./colors/dark');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SOURCE_BLACK_A = require('./colors/blackA').blackA;

const RADIX_FAMILIES = [
  'gray',
  'slate',
  'mauve',
  'sage',
  'olive',
  'sand',
  'amber',
  'blue',
  'bronze',
  'brown',
  'crimson',
  'cyan',
  'gold',
  'grass',
  'green',
  'indigo',
  'iris',
  'jade',
  'lime',
  'mint',
  'orange',
  'pink',
  'plum',
  'purple',
  'red',
  'ruby',
  'sky',
  'teal',
  'tomato',
  'violet',
  'yellow',
];

RADIX_FAMILIES.forEach(family => {
  const darkScale = SOURCE_DARK_COLORS[`${family}Dark`];
  if (darkScale) DARK_PALETTE[family] = darkScale;
});

// Literal surfaces: every screen root is `bg-white`, so in the dark palette
// `white` IS the app background. Text/strokes that must stay white on colored
// surfaces use the mode-independent `snow` token instead (tailwind.config.ts).
// `black` inverts to the high-contrast text color. Tailwind's default colors
// are kept as the base so nothing else that relies on them goes missing.
DARK_PALETTE.white = SOURCE_DARK_COLORS.grayDark[50];
DARK_PALETTE.black = SOURCE_DARK_COLORS.grayDark[950];

// Semantic tokens whose light value reads as a light-mode color on the dark
// palette. Each maps to the dark-palette step with the same ROLE, so the same
// token classes resolve correctly in both modes. The dark background is
// deliberately grayDark-50 (hsl 0,0%,10.5%) — never pure black — and the step
// ramp (50 background → 100/200 raised surfaces → 950 near-white text) keeps
// surface hierarchy while staying comfortably above #000.
DARK_PALETTE.surface = SOURCE_DARK_COLORS.grayDark[50]; // alias of `white`
DARK_PALETTE.ink = SOURCE_DARK_COLORS.grayDark[950]; // alias of `black`
// Tab bar active fill: brand primary is unreadable (~1.6:1) on the dark bar.
DARK_PALETTE.tabActive = SOURCE_DARK_COLORS.grayDark[950];
DARK_PALETTE.borderSubtle = SOURCE_DARK_COLORS.grayDarkA[200]; // white-alpha hairline
DARK_PALETTE.switchTrackOff = SOURCE_DARK_COLORS.grayDark[600];
DARK_PALETTE.copilotSurface = SOURCE_DARK_COLORS.indigoDark[100];
DARK_PALETTE.copilotText = SOURCE_DARK_COLORS.indigoDark[900];
// Input fields read as raised surfaces in dark mode: grayDark-200 (~#303030)
// sits clearly above the grayDark-50 page background, where the light-mode
// translucent-black field would render darker than the page and disappear.
DARK_PALETTE.inputBg = SOURCE_DARK_COLORS.grayDark[200];
// Muted meta text (`text-blackA-A11`: activity/system notes, date separators,
// the typing indicator) is black-alpha and sinks into the dark background, so
// its step flips to the white-alpha dark text tone. A12 (the near-black ink on
// raised bubble surfaces — delivery-status ticks) flips the same way, and A3
// (hairline dividers/borders) becomes a white-alpha hairline. The remaining
// blackA steps stay mode-invariant — they are surface alphas.
DARK_PALETTE.blackA = {
  ...SOURCE_BLACK_A,
  A3: SOURCE_DARK_COLORS.grayDarkA[100],
  A11: SOURCE_DARK_COLORS.grayDarkA[900],
  A12: SOURCE_DARK_COLORS.grayDarkA[950],
};
// Private-note surfaces (`bg-amber-100`: note bubbles, the private composer
// input) resolve to amberDark-100, whose lightness (~11%) matches the page
// background (~10.5%) and erases the bubble; raise the step to the
// amberDark-200 raised-surface tone so the warm surface stays visible.
DARK_PALETTE.amber = { ...SOURCE_DARK_COLORS.amberDark, 100: SOURCE_DARK_COLORS.amberDark[200] };

const darkInstance = create({
  ...twConfig,
  theme: {
    ...twConfig.theme,
    extend: {
      ...twConfig.theme.extend,
      colors: {
        // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
        ...require('tailwindcss/defaultTheme').colors,
        ...twConfig.theme.extend.colors,
        ...DARK_PALETTE,
      },
    },
  },
});

let activeInstance = lightInstance;
let arabicFontMode = false;
let darkMode = false;

/** Called by the app whenever the effective colour scheme changes. */
export const setDarkMode = (enabled: boolean) => {
  darkMode = enabled;
  activeInstance = enabled ? darkInstance : lightInstance;
};

export const isDarkModeEnabled = () => darkMode;

/** Status-bar content style matching the active palette (light text on dark). */
export const statusBarStyle = (): 'light-content' | 'dark-content' =>
  darkMode ? 'light-content' : 'dark-content';

/** Called by the app when the active locale changes (see app.tsx). */
export const setArabicFontMode = (enabled: boolean) => {
  arabicFontMode = enabled;
};

const applyArabicFont = (style: unknown) => {
  if (!arabicFontMode || !style || typeof style !== 'object') return style;
  const record = style as Record<string, unknown>;
  const family = record.fontFamily as string | undefined;
  if (family && ARABIC_FONT_BY_INTER[family]) {
    return { ...record, fontFamily: ARABIC_FONT_BY_INTER[family] };
  }
  return style;
};

// The public object mirrors the twrnc API the app uses (`style`, `color`,
// `colorStyles`) and forwards to whichever instance is active.
export const tailwind = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  style: (...args: any[]) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resolved = (activeInstance.style as any)(...args);
    if (Array.isArray(resolved)) return resolved.map(applyArabicFont);
    return applyArabicFont(resolved);
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  color: (...args: any[]) => (activeInstance.color as any)(...args),
} as unknown as typeof lightInstance;
