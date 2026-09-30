import ar from '../ar.json';
import en from '../en.json';

type LocaleTree = Record<string, unknown>;

/**
 * Collects the full dot-path of every leaf key in a nested locale tree.
 * Deliberately recursive (not a naive flat compare) so nested sections are
 * compared structurally.
 */
const collectLeafKeys = (tree: LocaleTree, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value !== null && typeof value === 'object'
      ? collectLeafKeys(value as LocaleTree, path)
      : [path];
  });

const enKeys = new Set(collectLeafKeys(en as LocaleTree));
const arKeys = new Set(collectLeafKeys(ar as LocaleTree));

describe('locale key parity', () => {
  it('every en.json key exists in ar.json', () => {
    const missingInArabic = [...enKeys].filter(key => !arKeys.has(key));
    expect(missingInArabic).toEqual([]);
  });

  it('every ar.json key exists in en.json', () => {
    const missingInEnglish = [...arKeys].filter(key => !enKeys.has(key));
    expect(missingInEnglish).toEqual([]);
  });

  it('locale files do not contain empty translations', () => {
    const emptyKeys = [...enKeys, ...arKeys].filter(key => {
      const locale = enKeys.has(key) ? en : ar;
      const value = key
        .split('.')
        .reduce<unknown>((node, part) => (node as LocaleTree)?.[part], locale);
      return typeof value === 'string' && value.trim() === '';
    });
    expect(emptyKeys).toEqual([]);
  });
});
