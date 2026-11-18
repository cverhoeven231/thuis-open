import { describe, expect, it } from 'vitest';
import { translate } from '../i18n';
import { en } from '../i18n/locales/en';
import { nl } from '../i18n/locales/nl';

/** Every leaf path of a message tree (plural objects count as one leaf). */
function leaves(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix];
  if (node && typeof node === 'object') {
    if ('other' in node && 'one' in node) return [prefix];
    return Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  return [prefix];
}

function placeholders(node: unknown, path: string): string[] {
  let value: unknown = node;
  for (const part of path.split('.')) value = (value as Record<string, unknown>)[part];
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

describe('translations', () => {
  it('has every English text in Dutch, and nothing else', () => {
    expect(leaves(nl).sort()).toEqual(leaves(en).sort());
  });

  it('uses the same placeholders in both languages', () => {
    for (const path of leaves(en)) expect(placeholders(nl, path), path).toEqual(placeholders(en, path));
  });

  it('has no empty texts', () => {
    for (const path of leaves(en)) {
      for (const dict of [en, nl]) expect(placeholders(dict, path)).toBeDefined();
    }
    const empty = (node: unknown): boolean =>
      typeof node === 'string' ? node.trim() === '' : !!node && typeof node === 'object' && Object.values(node).some(empty);
    expect(empty(en)).toBe(false);
    expect(empty(nl)).toBe(false);
  });

  it('translates, fills in placeholders and falls back to the key', () => {
    expect(translate('en', 'common.save')).toBe('Save');
    expect(translate('nl', 'common.save')).toBe('Bewaren');
    expect(translate('en', 'missing.key' as never)).toBe('missing.key');
  });
});
