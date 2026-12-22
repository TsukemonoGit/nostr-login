export const CALL_TIMEOUT = 5000;
export const AUTH_URL_CALL_TIMEOUT = 120000; // auth_urlが来た場合のタイムアウト（120秒）

// デフォルトのNip46リレー
// relay.nsec.app は応答しなくなったため外した（2026-12-22 確認）。
// components パッケージ側（packages/components/src/store/index.ts）の
// DEFAULT_NIP46_RELAYS と同じ値に保つこと（パッケージ間に依存がないため）。
export const DEFAULT_NIP46_RELAYS = ['wss://ephemeral.snowflare.cc/', 'wss://relay.nip46.com/', 'wss://nrs.primal.net/'];

// 旧デフォルト。localStorage にこれと完全一致する保存値がある場合は
// ユーザーが意図的に選んだ設定ではなく旧デフォルトの保存とみなし、
// 新デフォルトへ移行する。
export const LEGACY_DEFAULT_NIP46_RELAYS = ['wss://relay.nsec.app/', 'wss://ephemeral.snowflare.cc/'];

export function isLegacyDefaultNip46Relays(relays: string[]): boolean {
  return relays.length === LEGACY_DEFAULT_NIP46_RELAYS.length && LEGACY_DEFAULT_NIP46_RELAYS.every(relay => relays.includes(relay));
}

// Nip46タイムアウト設定
export const NIP46_REQUEST_TIMEOUT = 30000; // 30秒

// ログアウト通知のタイムアウト。相手が応答しなくてもローカルログアウトを待たせないため短くする
export const LOGOUT_RPC_TIMEOUT = 5000; // 5秒

// Outboxリレー（プロフィール取得・作成用）
export const OUTBOX_RELAYS = ['wss://purplepag.es', 'wss://relay.nos.social', 'wss://user.kindpag.es', 'wss://relay.damus.io', 'wss://nos.lol'];

// サインアップ時のデフォルトリレー
export const DEFAULT_SIGNUP_RELAYS = ['wss://relay.damus.io/', 'wss://nos.lol/', 'wss://relay.primal.net/'];

// Nostr Connectアプリ一覧
export const NOSTRCONNECT_APPS: { name: string; domain?: string; canImport?: boolean; img: string; link: string }[] = [
  {
    name: 'Nsec.app',
    domain: 'nsec.app',
    canImport: true,
    img: 'https://nsec.app/assets/favicon.ico',
    link: 'https://use.nsec.app/<nostrconnect>',
  },
  {
    name: 'Amber',
    img: 'https://raw.githubusercontent.com/greenart7c3/Amber/refs/heads/master/assets/android-icon.svg',
    link: '<nostrconnect>',
  },
  {
    name: 'Other key stores',
    img: '',
    link: '<nostrconnect>',
  },
];
