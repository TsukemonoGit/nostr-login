import { IntlMessageFormat } from 'intl-messageformat';
import type { VNode } from '@stencil/core';
import en from './messages/en';
import ja from './messages/ja';

export type MessageKey = keyof typeof en;
export type LocaleSelection = string;
export type LocaleMessageOverrides = Partial<Record<string, Partial<Record<MessageKey, string>>>>;
export type MessageValues = Record<string, string | number | Date | boolean>;
type MessageParameters = {
  'auth.confirmationRequired': { domain: string };
  'auth.goToDomain': { domain: string };
  'auth.version': { version: string | number };
};
type MessageArguments<K extends MessageKey> = K extends keyof MessageParameters ? [values: MessageParameters[K]] : [values?: never];
type RichMessageParameters = {
  'auth.addAnotherProfile': { addProfileLink: VNode };
  'auth.tryExtensions': { albyLink: VNode; nos2xLink: VNode; nostoreLink: VNode };
  'auth.signUpFooter': { logInLink: VNode };
  'auth.logInFooter': { signUpLink: VNode };
  'auth.aboutNostr': { learnMoreLink: VNode };
  'auth.aboutFork': { forkLink: VNode; nostrBandLink: VNode };
  'auth.source': { sourceLabel: string; sourceRepoLink: VNode };
};
type RichMessageKey = keyof RichMessageParameters;
export type RichMessagePart = string | VNode;

const catalogs: Record<string, Record<MessageKey, string>> = { en, ja };
const formatterCache = new Map<string, IntlMessageFormat>();
const rtlLanguages = new Set(['ar', 'fa', 'he', 'ps', 'ur', 'yi']);
const defaultLocale = 'en';

type NormalizedMessageOverrides = Record<string, Partial<Record<MessageKey, string>>>;

function normalizeLocale(locale: string): string | undefined {
  try {
    return new Intl.DateTimeFormat(locale).resolvedOptions().locale.toLowerCase();
  } catch {
    return undefined;
  }
}

function normalizeMessageOverrides(overrides?: LocaleMessageOverrides): NormalizedMessageOverrides {
  const normalized: NormalizedMessageOverrides = {};

  for (const [locale, messages] of Object.entries(overrides || {})) {
    const normalizedLocale = normalizeLocale(locale);
    if (!normalizedLocale) continue;
    normalized[normalizedLocale] = { ...normalized[normalizedLocale], ...messages };
  }

  return normalized;
}

function resolveLocaleFromNormalized(selection: LocaleSelection | undefined, overrides: NormalizedMessageOverrides): string {
  const candidates = selection === 'auto' ? (typeof navigator === 'undefined' ? [] : [...(navigator.languages || []), navigator.language]) : [selection || defaultLocale];

  for (const candidate of candidates) {
    const exact = normalizeLocale(candidate);
    if (!exact) continue;
    const language = exact.split('-')[0];
    if (catalogs[exact] || overrides[exact]) return exact;
    if (catalogs[language] || overrides[language]) return language;
  }

  return defaultLocale;
}

export function resolveLocale(selection?: LocaleSelection, overrides?: LocaleMessageOverrides): string {
  return resolveLocaleFromNormalized(selection, normalizeMessageOverrides(overrides));
}

export function getLocaleMessageOverride(overrides: LocaleMessageOverrides | undefined, locale: string, key: MessageKey): string | undefined {
  const normalizedOverrides = normalizeMessageOverrides(overrides);
  const normalizedLocale = normalizeLocale(locale);
  if (!normalizedLocale) return undefined;
  const language = normalizedLocale.split('-')[0];
  return normalizedOverrides[normalizedLocale]?.[key] ?? normalizedOverrides[language]?.[key];
}

export function getLocaleDirection(locale: string): 'ltr' | 'rtl' {
  return rtlLanguages.has(locale.split('-')[0].toLowerCase()) ? 'rtl' : 'ltr';
}

function findI18nOwner(element: HTMLElement): HTMLElement | undefined {
  let current: Node = element;

  while (current) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      const host = current as HTMLElement;
      if (host.tagName === 'NL-AUTH' || host.tagName === 'NL-BANNER' || host.tagName === 'NL-BUTTON') return host;
    }

    const root = current.getRootNode();
    if (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in root) {
      current = (root as ShadowRoot).host;
    } else {
      break;
    }
  }

  return undefined;
}

function getMessageFormatter(element: HTMLElement, key: MessageKey): IntlMessageFormat {
  const owner = findI18nOwner(element) as (HTMLElement & { locale?: LocaleSelection; messages?: LocaleMessageOverrides }) | undefined;
  const messages = normalizeMessageOverrides(owner?.messages);
  const locale = resolveLocaleFromNormalized(owner?.locale, messages);
  const language = locale.split('-')[0];
  const candidates = [...new Set([locale, language, defaultLocale])];
  let message: string | undefined;

  for (const candidate of candidates) {
    const override = messages[candidate]?.[key];
    message = override !== undefined ? override : catalogs[candidate]?.[key];
    if (message !== undefined) break;
  }

  const source = message === undefined ? en[key] : message;
  const cacheKey = `${locale}\u0000${source}`;
  let formatter = formatterCache.get(cacheKey);
  if (!formatter) {
    formatter = new IntlMessageFormat(source, locale);
    formatterCache.set(cacheKey, formatter);
  }

  return formatter;
}

export function translate<K extends MessageKey>(element: HTMLElement, key: K, ...args: MessageArguments<K>): string;
export function translate(element: HTMLElement, key: MessageKey, values?: MessageValues): string {
  const formatter = getMessageFormatter(element, key);
  const formatted = formatter.format(values);
  if (typeof formatted !== 'string') {
    throw new Error(`i18n message "${key}" must resolve to a string`);
  }
  return formatted;
}

export function translateRich<K extends RichMessageKey>(element: HTMLElement, key: K, values: RichMessageParameters[K]): RichMessagePart[] {
  const formatter = getMessageFormatter(element, key);
  const formatted = formatter.format<VNode>(values);
  return Array.isArray(formatted) ? formatted : [formatted];
}

export { en, ja };
