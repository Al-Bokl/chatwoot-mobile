/* eslint-disable @typescript-eslint/no-require-imports */
const defaultTheme = require('tailwindcss/defaultTheme');

// Light theme colors
const radixUILightColors = require('./colors/light');
// Dark theme colors
const radixUIDarkColors = require('./colors/dark');

// Black with alpha variations
const blackA = require('./colors/blackA');
// White with alpha variations
const whiteA = require('./colors/whiteA');

// Albokl brand palette — the single source of truth for brand colours.
// Re-theming means editing these tokens, never editing components. They are
// deliberately mode-invariant (no entry in tailwind.ts DARK_PALETTE): brand
// colours keep the same value in both twrnc instances.
const brandColors = {
  primary: '#00468B',
  secondary: '#FBCA04',
  brandGray: '#CECECE',
};

// Semantic roles. Each value is byte-exact what the UI rendered before these
// were inlined at call sites, so mapping components to them changes nothing
// visually — including in dark mode, where these literals were never swapped
// (they stay mode-invariant; making them dark-aware is separate dark-mode work).
// Roles already covered by existing tokens are intentionally NOT duplicated
// here: background/high-contrast text = `white`/`black`, muted text and borders
// = the Radix gray steps and `blackA*`, white-on-colour = `snow`,
// success/warning/error = the Radix `green`/`amber`/`red`/`ruby` scales.
const semanticColors = {
  surface: '#ffffff', // opaque elevated surface (Android elevation backgrounds)
  // Form input field background. Light value is exactly the blackA-A4 alpha it
  // replaces; dark mode maps it to a raised dark gray (see theme/tailwind.ts)
  // because translucent black vanishes against the dark page background.
  inputBg: 'hsla(0, 0%, 0%, 0.078)',
  overlay: '#00000009', // translucent scrim behind the blurred tab bars
  borderSubtle: '#0000000F', // hairline borders on media attachments
  shadow: '#00000040', // shared iOS card shadow
  shadowStrong: '#00000066', // Slider knob shadow
  // UI icon ink (tab bar, channel icons). Dark mode maps it to the near-white
  // high-contrast step, mirroring how `black` flips — see theme/tailwind.ts.
  ink: '#171717',
  // Tab bar active icon fill. Light mirrors the brand primary (the brand token
  // itself stays mode-invariant everywhere else); dark flips to the near-white
  // ink step — brand primary on the dark bar is ~1.6:1.
  tabActive: '#00468B',
  slaMissed: '#E13D45', // SLA dot/icon when a threshold is breached
  slaNeutral: '#BBBBBB', // SLA dot/icon when on track
  presenceOnline: '#44ce4b',
  presenceBusy: '#ffc532',
  presenceOffline: '#779bbb',
  copilotText: '#4747C2', // Copilot feature accent (text + placeholder)
  copilotSurface: '#E0E0FD',
  copilotAccent: '#5B5BD6',
  copilotAccentDisabled: '#9B9EF0',
  switchTrackOff: '#C9D7E3',
  switchTrackOn: '#1F93FF',
};

const chatwootAppColors = {
  ...blackA,
  ...whiteA,
  ...radixUILightColors,
  ...radixUIDarkColors,
  ...brandColors,
  ...semanticColors,
  // Mode-independent literals for text/strokes that sit on colored or media
  // surfaces (brand buttons, message bubbles, avatar rings) and must stay
  // white in BOTH palettes. Surfaces use `bg-white`, which the dark instance
  // remaps to the dark app background (see theme/tailwind.ts).
  snow: '#ffffff',
};

export const twConfig = {
  theme: {
    ...defaultTheme,
    extend: {
      colors: { ...chatwootAppColors },
      fontSize: {
        xs: '12px',
        cxs: '13px',
        md: '15px',
      },
      // We are using individual static Inter font files (e.g., Inter-400-20.ttf) to load different font weights and styles
      // Please refer to the following links for more information:
      // https://medium.com/timeless/adding-custom-variable-fonts-in-react-native-47e0d062bcfc
      // https://medium.com/timeless/adding-custom-variable-fonts-in-react-native-part-ii-d11a979a38f3
      // - Normal/Regular: "inter-normal-20" (400)
      // - Slightly heavier than Regular: "inter-420-20" (400)
      // - Medium: "inter-medium-24" (500)
      // - Between Medium and Semi-bold: "inter-580-24" (600)
      // - Semi-bold: "inter-semibold-24" (600)
      // -  Last numbers (20, 24 etc) are optical sizes.
      fontFamily: {
        'inter-normal-20': ['Inter-400-20'],
        'inter-420-20': ['Inter-420-20'],
        'inter-medium-24': ['Inter-500-24'],
        'inter-580-24': ['Inter-580-24'],
        'inter-semibold-20': ['Inter-600-20'],
        // Arabic-capable families (Noto Sans Arabic, SIL OFL). Applied per-text
        // at the locale boundary so Latin text keeps Inter's optical sizing
        // while Arabic gets real glyphs instead of a system fallback.
        'arabic-normal': ['NotoSansArabic-Regular'],
        'arabic-medium': ['NotoSansArabic-Medium'],
        'arabic-semibold': ['NotoSansArabic-SemiBold'],
      },
    },
  },
  plugins: [],
};
