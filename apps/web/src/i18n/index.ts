/**
 * Translations. English is the source language: every key exists in
 * `locales/en/<namespace>.ts`, and `locales/nl/<namespace>.ts` must have the
 * same keys (TypeScript checks it). Keys are `namespace.path.to.text`.
 *
 *   const t = useT();                       // in components: re-renders on a language change
 *   t('lights.title')                       // "Lights" / "Licht"
 *   t('lights.onCount', { count: 3, total: 7 })   // plural forms pick by `count`
 *   t('room.backTo', { name: 'Kitchen' })   // "{name}" placeholders
 *
 * Outside React use `t` (reads the current language). Format numbers and
 * dates with lib/format, which follows the language too.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { en } from './locales/en';
import { nl } from './locales/nl';

export type Lang = 'en' | 'nl';
export type LangPref = 'auto' | Lang;

export const LANGUAGES: Array<{ id: Lang; name: string }> = [
  { id: 'en', name: 'English' },
  { id: 'nl', name: 'Nederlands' },
];

/** Plural forms (Intl.PluralRules categories that English and Dutch use). */
export interface Plural {
  zero?: string;
  one: string;
  other: string;
}

/** The same shape as the English messages, with any text. */
export type Messages<T> = {
  [K in keyof T]: T[K] extends string ? string : T[K] extends Plural ? Plural : Messages<T[K]>;
};

type Paths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : T[K] extends Plural ? K : `${K}.${Paths<T[K]>}`;
}[keyof T & string];

export type TKey = Paths<typeof en>;
export type TParams = Record<string, string | number>;

const DICTS: Record<Lang, Messages<typeof en>> = { en, nl };

function detect(): Lang {
  const langs = typeof navigator !== 'undefined' ? (navigator.languages ?? [navigator.language]) : [];
  for (const l of langs) {
    const code = l?.toLowerCase().slice(0, 2);
    if (code === 'nl') return 'nl';
    if (code === 'en') return 'en';
  }
  return 'en';
}

interface LangState {
  pref: LangPref;
  setPref: (pref: LangPref) => void;
}

/** Per device, like the other display preferences (localStorage, never sent to the server). */
export const useLangStore = create<LangState>()(
  persist(
    (set) => ({
      pref: 'auto',
      setPref: (pref) => set({ pref }),
    }),
    { name: 'thuis.lang', version: 1 },
  ),
);

export function currentLang(): Lang {
  const { pref } = useLangStore.getState();
  return pref === 'auto' ? detect() : pref;
}

/** BCP 47 locale for Intl formatting in the current language. */
export function currentLocale(lang: Lang = currentLang()): string {
  if (lang === 'nl') return 'nl-NL';
  const nav = typeof navigator !== 'undefined' ? navigator.language : '';
  return nav?.toLowerCase().startsWith('en') ? nav : 'en-GB';
}

function lookup(dict: unknown, key: string): string | Plural | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === 'string') return node;
  if (node && typeof node === 'object' && 'other' in node) return node as Plural;
  return undefined;
}

const pluralRules = new Map<string, Intl.PluralRules>();

function interpolate(text: string, params?: TParams): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
}

export function translate(lang: Lang, key: TKey | string, params?: TParams): string {
  const found = lookup(DICTS[lang], key) ?? lookup(DICTS.en, key);
  if (found === undefined) {
    if (import.meta.env?.DEV) console.warn(`[i18n] missing text: ${key}`);
    return key;
  }
  if (typeof found === 'string') return interpolate(found, params);
  const count = Number(params?.count ?? 0);
  if (count === 0 && found.zero !== undefined) return interpolate(found.zero, params);
  let rules = pluralRules.get(lang);
  if (!rules) pluralRules.set(lang, (rules = new Intl.PluralRules(lang)));
  return interpolate(rules.select(count) === 'one' ? found.one : found.other, params);
}

/** Translates in the current language (outside React; components use useT so they follow changes). */
export function t(key: TKey, params?: TParams): string {
  return translate(currentLang(), key, params);
}

export type TFunction = (key: TKey, params?: TParams) => string;

/** The current language; re-renders when it changes. */
export function useLang(): Lang {
  const pref = useLangStore((s) => s.pref);
  return pref === 'auto' ? detect() : pref;
}

/** A translate function bound to the current language; components re-render when it changes. */
export function useT(): TFunction {
  const lang = useLang();
  return (key, params) => translate(lang, key, params);
}

/** Keeps <html lang> in step with the language (screen readers, hyphenation). */
export function useLangEffect(): void {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}
