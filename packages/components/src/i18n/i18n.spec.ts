import { IntlMessageFormat } from 'intl-messageformat';
import { LocaleMessageOverrides } from '@/types';
import { resolveLocale, translate } from './index';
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

  it('compiles every built-in catalog message', () => {
    for (const [locale, catalog] of Object.entries({ en, ja })) {
      for (const message of Object.values(catalog)) {
        expect(() => new IntlMessageFormat(message, locale)).not.toThrow();
      }
    }
  });
});
