import { createStore } from '@stencil/store';
import { CURRENT_MODULE, ConnectionString, MessageKey } from '@/types';

// デフォルトのNip46リレー
// relay.nsec.app は応答しなくなったため外した（2026-12-22 確認）。
// auth パッケージ側（packages/auth/src/const/index.ts）の
// DEFAULT_NIP46_RELAYS と同じ値に保つこと（パッケージ間に依存がないため）。
export const DEFAULT_NIP46_RELAYS = ['wss://ephemeral.snowflare.cc/', 'wss://relay.nip46.com/', 'wss://nrs.primal.net/'];

// 旧デフォルト。localStorage にこれと完全一致する保存値がある場合は
// ユーザーが意図的に選んだ設定ではなく旧デフォルトの保存とみなし、
// 新デフォルトへ移行する。
const LEGACY_DEFAULT_NIP46_RELAYS = ['wss://relay.nsec.app/', 'wss://ephemeral.snowflare.cc/'];

const isLegacyDefaultNip46Relays = (relays: string[]): boolean =>
  relays.length === LEGACY_DEFAULT_NIP46_RELAYS.length && LEGACY_DEFAULT_NIP46_RELAYS.every(relay => relays.includes(relay));

// Load custom relays from localStorage
const loadCustomRelays = (): string[] => {
  try {
    const saved = localStorage.getItem('customNip46Relays');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        if (isLegacyDefaultNip46Relays(parsed)) {
          return [...DEFAULT_NIP46_RELAYS];
        }
        return parsed;
      }
    }
  } catch (e) {
    console.error('Failed to load custom relays from localStorage', e);
  }
  return [...DEFAULT_NIP46_RELAYS];
};

const { state, onChange, reset } = createStore({
  screen: CURRENT_MODULE.WELCOME,
  prevScreen: CURRENT_MODULE.WELCOME,
  path: [CURRENT_MODULE.WELCOME],
  error: '',
  errorKey: '' as MessageKey | '',
  isLoading: false,
  isLoadingExtension: false,
  isOTP: false,
  authUrl: '',
  iframeUrl: '',
  njumpIframe: '',

  // グローバルなNip46リレー設定（全ての接続方法で共有）
  customNip46Relays: loadCustomRelays(),

  // State NlSignin
  nlSignin: {
    loginName: '',
  },

  // State NlSignup
  nlSignup: {
    signupName: '',
    domain: '',
    servers: [
      { name: '@nsec.app', value: 'nsec.app' },
      { name: '@highlighter.com', value: 'highlighter.com' },
    ],
  },

  // State NlSigninBunkerUrl
  nlSigninBunkerUrl: {
    loginName: '',
  },

  // State NlSigninReadOnly
  nlSigninReadOnly: {
    loginName: '',
  },

  // State NlSigninOTP
  nlSigninOTP: {
    loginName: '',
    code: '',
  },

  // State NlSigninNsec
  nlSigninNsec: {
    nsecValue: '',
  },

  nlImport: null as ConnectionString | null,
});

// Save custom relays to localStorage when changed
onChange('customNip46Relays', relays => {
  try {
    localStorage.setItem('customNip46Relays', JSON.stringify(relays));
  } catch (e) {
    console.error('Failed to save custom relays to localStorage', e);
  }
});

// control show screens & manage history (like as router)
// ??? edit to better solution
onChange('screen', () => {
  state.error = '';
  state.errorKey = '';
  state.nlSignin.loginName = '';
  state.nlSignup.signupName = '';
  state.nlSignup.domain = '';
  state.nlSigninNsec.nsecValue = '';

  // if (value === CURRENT_MODULE.LOGIN || value === CURRENT_MODULE.SIGNUP || value === CURRENT_MODULE.LOGIN_BUNKER_URL || value === CURRENT_MODULE.LOGIN_READ_ONLY) {
  //   state.prevScreen = CURRENT_MODULE.WELCOME;
  // }
});

// on('set', (_, value, oldValue) => {
//   if (value === CURRENT_MODULE.INFO) {
//     state.prevScreen = oldValue;
//   }
// });

export { state, reset };
