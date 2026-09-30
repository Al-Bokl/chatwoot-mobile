import fs from 'fs';
import path from 'path';

/**
 * Guards against re-introducing hardcoded user-facing English strings after
 * the localization migration. The patterns are intentionally conservative
 * (alerts, placeholders, accessibility labels, JSX text nodes) to avoid false
 * positives; brand names that are proper nouns are allowlisted below.
 */
const SKIP = /node_modules|stories|specs|__tests__|__mocks__|\.storybook|\.spec\.|\.test\./;

// Proper nouns rendered as-is (social network names on the contact details
// screen); they are brand identifiers, not translatable copy.
const ALLOWLISTED_STRINGS = new Set([
  'Facebook',
  'Twitter',
  'Github',
  'Linkedin',
  'Instagram',
  'Telegram',
]);

const collectViolations = (): string[] => {
  const violations: string[] = [];
  const walk = (dir: string) => {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(entry => {
      const filePath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.test(filePath)) walk(filePath);
        return;
      }
      if (!/\.(tsx?|js)$/.test(entry.name) || SKIP.test(filePath)) return;
      const source = fs.readFileSync(filePath, 'utf8');
      const patterns: RegExp[] = [
        /placeholder="([^"]*[A-Za-z]{3}[^"]*)"/g,
        /placeholder=\{'([^']*[A-Za-z]{3}[^']*)'\}/g,
        /Alert\.alert\(\s*'([^']{3,})'/g,
        /accessibilityLabel="([^"]*[A-Za-z]{3}[^"]*)"/g,
        /accessibilityLabel=\{'([^']*[A-Za-z]{3}[^']*)'\}/g,
        /<Text[^>]*>\s*([A-Z][a-z]+(?: [A-Za-z]+)+)\s*</g,
      ];
      for (const pattern of patterns) {
        for (const match of source.matchAll(pattern)) {
          const literal = match[1].trim();
          if (!ALLOWLISTED_STRINGS.has(literal)) {
            violations.push(`${filePath}: "${literal}"`);
          }
        }
      }
    });
  };
  walk(path.join(__dirname, '..', '..'));
  return violations;
};

describe('hardcoded user-facing strings', () => {
  it('finds no untranslated literals in UI code', () => {
    expect(collectViolations()).toEqual([]);
  });
});
