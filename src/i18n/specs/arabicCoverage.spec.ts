import ar from '../ar.json';
import en from '../en.json';

type LocaleTree = Record<string, unknown>;

const collectLeafKeys = (tree: LocaleTree, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value !== null && typeof value === 'object'
      ? collectLeafKeys(value as LocaleTree, path)
      : [path];
  });

const getValue = (tree: LocaleTree, key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as LocaleTree)?.[part], tree);

/**
 * Arabic values that are intentionally identical to English: SLA acronyms and
 * literal URL placeholders. Everything else must have a real Arabic string —
 * the runtime English fallback must not hide untranslated keys.
 */
const INTENTIONALLY_IDENTICAL = new Set([
  'SLA.FRT',
  'SLA.NRT',
  'SLA.RT',
  'SLA.STATUS.FRT',
  'SLA.STATUS.NRT',
  'SLA.STATUS.RT',
  'CONTENT_TEMPLATE.IMAGE_URL_PLACEHOLDER',
  'CONTENT_TEMPLATE.MEDIA_URL_PLACEHOLDER',
]);

describe('Arabic translation coverage', () => {
  it('does not silently reuse English strings outside the allowlist', () => {
    const suspicious = collectLeafKeys(en as LocaleTree).filter(key => {
      if (INTENTIONALLY_IDENTICAL.has(key)) return false;
      const enValue = getValue(en as LocaleTree, key);
      const arValue = getValue(ar as LocaleTree, key);
      return typeof enValue === 'string' && enValue === arValue;
    });
    expect(suspicious).toEqual([]);
  });
});
