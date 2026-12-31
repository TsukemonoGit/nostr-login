import { IntlMessageFormat } from 'intl-messageformat';
import { h } from '@stencil/core';
import type { VNode } from '@stencil/core';
import { LocaleMessageOverrides } from '@/types';
import { getLocaleMessageOverride, resolveLocale, translate, translateRich } from './index';
import en from './messages/en';
import ja from './messages/ja';

function createTranslationTarget(locale: string, messages?: LocaleMessageOverrides, hostTag = 'nl-auth'): HTMLElement {
  const auth = document.createElement(hostTag) as HTMLElement & {
    locale: string;
    messages?: LocaleMessageOverrides;
  };
  auth.locale = locale;
  auth.messages = messages;

  const authShadow = auth.attachShadow({ mode: 'open' });
  const nestedComponent = document.createElement('test-screen');
  const nestedShadow = nestedComponent.attachShadow({ mode: 'open' });
  const target = document.createElement('span');
  nestedShadow.appendChild(target);
  authShadow.appendChild(nestedComponent);
  document.body.appendChild(auth);
  return target;
}

describe('locale resolution and message formatting', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('uses Japanese for regional locales and English for unsupported locales', () => {
    expect(resolveLocale('ja-JP')).toBe('ja');
    expect(resolveLocale('fr-FR')).toBe('en');
  });

  it('normalizes regional override keys for locale selection and lookup', () => {
    const messages = {
      'en-GB': {
        'welcome.title': 'Welcome, friend',
      },
    };
    const target = createTranslationTarget('en-gb', messages);

    expect(resolveLocale('en-gb', messages)).toBe('en-gb');
    expect(getLocaleMessageOverride(messages, 'en-gb', 'welcome.title')).toBe('Welcome, friend');
    expect(translate(target, 'welcome.title')).toBe('Welcome, friend');
  });

  it('does not normalize unsupported override locales to the runtime default', () => {
    const messages = {
      tlh: {
        'welcome.logIn': 'nuqneH',
      },
    };
    const target = createTranslationTarget('en-US', messages);

    expect(resolveLocale('tlh', messages)).toBe('tlh');
    expect(resolveLocale('en-US', messages)).toBe('en');
    expect(translate(target, 'welcome.logIn')).toBe('Log in');
  });

  it('uses partial application overrides and falls back to the selected catalog', () => {
    const target = createTranslationTarget('ja-JP', {
      ja: {
        'auth.confirmationRequired': '{domain}で確認してください',
        'common.loading': '',
      },
    });

    expect(translate(target, 'auth.confirmationRequired', { domain: 'Nostr' })).toBe('Nostrで確認してください');
    expect(translate(target, 'common.loading')).toBe('');
    expect(translate(target, 'welcome.logIn')).toBe('ログイン');
  });

  it('supports application-provided locales and falls back for untranslated keys', () => {
    const target = createTranslationTarget('fr-CA', {
      fr: {
        'welcome.title': 'Bienvenue',
      },
    });

    expect(resolveLocale('fr-CA', { fr: { 'welcome.title': 'Bienvenue' } })).toBe('fr');
    expect(translate(target, 'welcome.title')).toBe('Bienvenue');
    expect(translate(target, 'welcome.logIn')).toBe('Log in');
  });

  it('uses locale context from standalone login buttons', () => {
    const target = createTranslationTarget('ja', undefined, 'nl-button');

    expect(translate(target, 'welcome.logIn')).toBe('ログイン');
  });

  it('formats rich message slots while preserving locale-specific word order', () => {
    const englishTarget = createTranslationTarget('en');
    const englishParts = translateRich(englishTarget, 'auth.aboutNostr', {
      learnMoreLink: h('a', { href: '/learn' }, translate(englishTarget, 'auth.here')),
    });
    expect(englishParts[0]).toBe('Learn more about Nostr ');
    expect((englishParts[1] as VNode).$tag$).toBe('a');
    expect(englishParts[2]).toBe('.');

    const target = createTranslationTarget('ja');
    const parts = translateRich(target, 'auth.aboutNostr', {
      learnMoreLink: h('a', { href: '/learn' }, translate(target, 'auth.here')),
    });

    expect(parts[0]).toBe('Nostrについて詳しくは');
    expect((parts[1] as VNode).$tag$).toBe('a');
    expect(parts[2]).toBe('をご覧ください。');
  });

  it('compiles every built-in catalog message', () => {
    for (const [locale, catalog] of Object.entries({ en, ja })) {
      for (const message of Object.values(catalog)) {
        expect(() => new IntlMessageFormat(message, locale)).not.toThrow();
      }
    }
  });

  it('formats every built-in rich message in both locales', () => {
    for (const locale of ['en', 'ja']) {
      const target = createTranslationTarget(locale);
      const link = () => h('a', {}, 'link');

      expect(() => translateRich(target, 'auth.addAnotherProfile', { addProfileLink: link() })).not.toThrow();
      expect(() => translateRich(target, 'auth.tryExtensions', { albyLink: link(), nos2xLink: link(), nostoreLink: link() })).not.toThrow();
      expect(() => translateRich(target, 'auth.signUpFooter', { logInLink: link() })).not.toThrow();
      expect(() => translateRich(target, 'auth.logInFooter', { signUpLink: link() })).not.toThrow();
      expect(() => translateRich(target, 'auth.aboutNostr', { learnMoreLink: link() })).not.toThrow();
      expect(() => translateRich(target, 'auth.aboutFork', { forkLink: link(), nostrBandLink: link() })).not.toThrow();
      expect(() => translateRich(target, 'auth.source', { sourceLabel: 'Source:', sourceRepoLink: link() })).not.toThrow();
    }
  });
});
