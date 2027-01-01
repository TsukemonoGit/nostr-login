// packages/auth/src/modules/AuthNostrService.ts
// rx-nostr ベースのリレー管理 + NIP-46 RPC 実装

import {
  localStorageAddAccount,
  bunkerUrlToInfo,
  isBunkerUrl,
  fetchProfile,
  getBunkerUrl,
  localStorageRemoveAccount,
  localStorageRemoveCurrentAccount,
  createProfile,
  getIcon,
} from '../utils';
import { ConnectionString, Info } from '@konemono/nostr-login-components/dist/types/types';
import { generateSecretKey, getPublicKey, getEventHash, nip19 } from 'nostr-tools';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { NostrLoginAuthOptions, Response } from '../types';
import { NostrParams } from './';
import { EventEmitter } from 'tseep';
import { Signer } from './Nostr';
import { Nip44 } from '../utils/nip44';
import { IframeNostrRpc, Nip46Signer, Nip46Error, ReadyListener, RelayPool, RpcResponse, isCancelledError, cancelledError } from './nip46';
import { PrivateKeySigner } from './Signer';
import { DEFAULT_NIP46_RELAYS, OUTBOX_RELAYS, NOSTRCONNECT_APPS } from '../const';
import { fetchNostrJson } from '../utils/nostrJson';
import { RelayHealthManager } from './RelayHealthManager';

/** hex 文字列の秘密鍵を生成する (nostr-tools v2 互換) */
function generatePrivateKey(): string {
  return bytesToHex(generateSecretKey());
}

class AuthNostrService extends EventEmitter implements Signer {
  private pool: RelayPool;
  private profilePool: RelayPool;
  private signer: Nip46Signer | null = null;
  // 接続中の署名器。成功するまで現在のアカウントの signer は置きかえない
  private pendingSigner: Nip46Signer | null = null;
  // 接続中の署名器のためだけに追加したリレー。失敗・キャンセル時に取り除く
  private pendingRelays: string[] = [];
  private localSigner: PrivateKeySigner | null = null;
  private params: NostrParams;
  private signerPromise?: Promise<void>;
  private signerErrCallback?: (err: Error) => void;
  private readyPromise?: Promise<void>;
  private readyCallback?: () => void;
  private nip44Codec = new Nip44();
  private nostrConnectKey: string = '';
  private nostrConnectSecret: string = '';
  /**
   * 認証状態の世代。ログイン/ログアウト/アカウント削除のたびに進む。
   * 非同期のログイン処理（復元・切替・nostrconnect等）は開始時の世代を覚え、
   * 完了時に世代が変わっていたら結果を捨てる。これにより、古い復元が
   * 新しいログインを上書きしたり、削除したアカウントが復活したりしない。
   */
  private authGeneration = 0;
  private iframe?: HTMLIFrameElement;
  private starterReady?: ReadyListener;
  private relayHealth: RelayHealthManager;

  nip04: {
    encrypt: (pubkey: string, plaintext: string) => Promise<string>;
    decrypt: (pubkey: string, ciphertext: string) => Promise<string>;
  };
  nip44: {
    encrypt: (pubkey: string, plaintext: string) => Promise<string>;
    decrypt: (pubkey: string, ciphertext: string) => Promise<string>;
  };

  constructor(params: NostrParams) {
    super();
    this.params = params;

    this.pool = new RelayPool();

    this.profilePool = new RelayPool();
    for (const r of OUTBOX_RELAYS) {
      this.profilePool.addRelay(r);
    }
    // rx-nostr は lazy-keep 戦略により subscription/send 時に自動接続する

    this.nip04 = {
      encrypt: this.encrypt04.bind(this),
      decrypt: this.decrypt04.bind(this),
    };
    this.nip44 = {
      encrypt: this.encrypt44.bind(this),
      decrypt: this.decrypt44.bind(this),
    };

    this.relayHealth = new RelayHealthManager({
      pool: this.pool,
      getRpc: () => this.signer?.rpc ?? null,
      getUserInfo: () => this.params.userInfo,
    });
  }

  public isIframe() {
    return !!this.iframe;
  }

  public async waitReady() {
    if (this.signerPromise) {
      try {
        await this.signerPromise;
      } catch {}
    }

    if (this.readyPromise) {
      try {
        await this.readyPromise;
      } catch {}
    }
  }

  public cancelNostrConnect() {
    console.log('cancelNostrConnect called');
    // 進行中の接続だけを取り消し、現在のアカウントの署名器は残す
    this.beginAuthAttempt();
    this.resetAuth();
    this.resetNostrConnectKeys();
  }

  // キャンセル用のエイリアス（互換性のため）
  public cancelSignerInit() {
    this.cancelNostrConnect();
  }

  /**
   * signerインスタンスを保持したまま、進行中のRPCリクエストだけキャンセルする。
   */
  public cancelPendingRequests() {
    console.log('cancelPendingRequests called (signer preserved)');
    for (const signer of [this.signer, this.pendingSigner]) {
      try {
        signer?.rpc.clearPendingRequests();
      } catch (e) {
        console.warn('Failed to clear pending requests', e);
      }
    }
  }

  public async nostrConnect(
    relay?: string,
    {
      domain = '',
      link = '',
      iframeUrl = '',
      importConnect = false,
      customRelays,
    }: {
      domain?: string;
      link?: string;
      importConnect?: boolean;
      iframeUrl?: string;
      customRelays?: string[];
    } = {},
  ) {
    console.log('[nostrConnect] Called', { relay, domain, link, iframeUrl, importConnect, customRelays });

    // linkのnostrconnect URLからリレーヒントを抽出
    let linkRelays: string[] = [];
    if (link) {
      try {
        const ncMatch = link.match(/nostrconnect:\/\/[^?]*\?(.*)/);
        if (ncMatch) {
          const params = new URLSearchParams(ncMatch[1]);
          linkRelays = params.getAll('relay');
        }
      } catch (e) {
        console.warn('[nostrConnect] Failed to parse relay hints from link', e);
      }
    }

    const relays = customRelays && customRelays.length > 0 ? customRelays : linkRelays.length > 0 ? linkRelays : relay ? [relay] : DEFAULT_NIP46_RELAYS;

    const info: Info = {
      authMethod: 'connect',
      pubkey: '',
      signerPubkey: '',
      sk: this.nostrConnectKey,
      domain: domain,
      relays: relays,
      iframeUrl,
    };

    console.log('[nostrConnect] Created info', info, link);

    // 進行中の復元等をキャンセルしてから、このログインを現在の認証試行にする。
    // （nostrConnectKey/Secret はリンク生成済みなのでここではリセットしない）
    const generation = this.beginAuthAttempt();

    if (link && !iframeUrl) {
      console.log('[nostrConnect] Opening Amber');
      window.open(link, '_blank', 'width=400,height=700');
    }

    let signer: Nip46Signer | null = null;
    try {
      console.log('[nostrConnect] Calling initSigner with listen=true');
      signer = await this.initSigner(info, { listen: true });
    } catch (e) {
      console.error('[nostrConnect] Failed to initialize signer:', e);
      if (isCancelledError(e)) throw cancelledError();
      throw new Error(`Connection failed: ${e instanceof Error ? e.message : String(e)}`);
    }

    // 接続待ちの間に別のログイン/ログアウト/削除が起きていたら、この結果は捨てる
    if (this.isStaleAuth(generation)) {
      this.discardSigner(signer);
      throw cancelledError();
    }

    console.log('[nostrConnect] Checking pubkeys', { pubkey: info.pubkey, signerPubkey: info.signerPubkey });

    if (!info.pubkey || !info.signerPubkey) {
      console.error('[nostrConnect] Missing pubkeys after initialization');
      throw new Error('Failed to get pubkey from signer');
    }

    const relayParams = relays.map(r => `relay=${encodeURIComponent(r)}`).join('&');
    info.bunkerUrl = `bunker://${info.signerPubkey}?${relayParams}`;
    console.log('[nostrConnect] Generated bunkerUrl', info.bunkerUrl);

    if (!importConnect) {
      // signEvent は localSigner を優先するので、前のローカル鍵を残さない
      this.localSigner = null;
      console.log('[nostrConnect] Calling onAuth');
      this.onAuth('login', info);
    }

    // 接続成功後にkey/secretをリセット（次回のモーダル表示で新規生成される）
    this.resetNostrConnectKeys();

    console.log('[nostrConnect] Completed successfully');
    return info;
  }

  public async createNostrConnect(relays: string[]) {
    this.ensureNostrConnectKeys();
    return this.buildNostrConnectUrl(relays);
  }

  /**
   * key/secret が未生成なら新規生成する。既存なら再利用。
   * モーダル表示中にリレーが変更されても key/secret は維持される。
   */
  private ensureNostrConnectKeys() {
    if (!this.nostrConnectKey) {
      this.nostrConnectKey = generatePrivateKey();
    }
    if (!this.nostrConnectSecret) {
      this.nostrConnectSecret = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    }
  }

  private getAppName(): string {
    return this.params.optionsModal.appName || document.location.host;
  }

  private async buildClientMetadata(): Promise<string> {
    return JSON.stringify({
      name: this.getAppName(),
      url: document.location.origin,
      image: await getIcon(),
    });
  }

  /**
   * 現在の key/secret を使って nostrconnect:// URL を構築する。
   */
  private async buildNostrConnectUrl(relays: string[]): Promise<string> {
    const pubkey = getPublicKey(hexToBytes(this.nostrConnectKey));
    const meta = {
      name: encodeURIComponent(this.getAppName()),
      url: encodeURIComponent(document.location.origin),
      icon: encodeURIComponent(await getIcon()),
      perms: encodeURIComponent(this.params.optionsModal.perms || ''),
    };

    const relayParams = relays.map(r => `&relay=${encodeURIComponent(r)}`).join('');
    return `nostrconnect://${pubkey}?image=${meta.icon}&url=${meta.url}&name=${meta.name}&perms=${meta.perms}&secret=${this.nostrConnectSecret}${relayParams}`;
  }

  /**
   * nostrconnect セッションをリセットし、key/secret を再生成可能にする。
   */
  public resetNostrConnectKeys() {
    this.nostrConnectKey = '';
    this.nostrConnectSecret = '';
  }

  public async getNostrConnectServices(customRelays?: string[], onUpdate?: (apps: ConnectionString[]) => void): Promise<[string, ConnectionString[]]> {
    const defaultRelays = customRelays && customRelays.length > 0 ? customRelays : DEFAULT_NIP46_RELAYS;
    // ベースURLにリレーヒントを含める
    const nostrconnect = await this.createNostrConnect(defaultRelays);

    const apps: ConnectionString[] = NOSTRCONNECT_APPS.map(a => ({ ...a }));

    // Build initial list: https services are 'loading', others are immediately available
    for (const a of apps) {
      if (a.link.startsWith('https://')) {
        a.available = 'loading';
        // nostrconnect URL にはすでにリレーヒントが含まれている
        a.link = nostrconnect;
      } else {
        a.available = true;
        a.link = a.link.replace('<nostrconnect>', nostrconnect);
      }
    }

    // Notify caller with initial state (services visible immediately)
    if (onUpdate) onUpdate([...apps.map(a => ({ ...a }))]);

    // Fetch nostr.json for each service that needs it, update individually
    const fetchPromises = apps
      .filter(a => a.available === 'loading')
      .map(async a => {
        const domain = a.domain || '';
        try {
          const info = await fetchNostrJson(domain);
          const pubkey = info.names['_'];
          const fetchedRelays = info.nip46[pubkey] as string[];
          a.iframeUrl = info.nip46.iframe_url || '';
          // サービス固有のリレーがあればURLを再構築
          if (fetchedRelays && fetchedRelays.length && (!customRelays || customRelays.length === 0)) {
            a.link = this.replaceRelayHints(a.iframeUrl ? nostrconnect : a.link, fetchedRelays);
          } else if (a.iframeUrl) {
            a.link = nostrconnect;
          }
          a.available = true;
        } catch (e) {
          console.log('Service unavailable', domain, e);
          a.available = false;
        }
        if (onUpdate) onUpdate([...apps.map(x => ({ ...x }))]);
      });

    await Promise.all(fetchPromises);

    return [nostrconnect, apps];
  }

  private replaceRelayHints(nostrconnectUrl: string, newRelays: string[]): string {
    // 文字列操作でrelay=パラメータだけを置換（searchParams経由の再エンコードを回避）
    const [base, query] = nostrconnectUrl.split('?');
    const params = (query || '').split('&').filter(p => !p.startsWith('relay='));
    for (const r of newRelays) {
      params.push(`relay=${encodeURIComponent(r)}`);
    }
    return `${base}?${params.join('&')}`;
  }

  public async localSignup(name: string, sk?: string) {
    const signup = !sk;
    sk = sk || generatePrivateKey();
    const pubkey = getPublicKey(hexToBytes(sk));
    const info: Info = {
      pubkey,
      sk,
      name,
      authMethod: 'local',
    };
    console.log(`localSignup name: ${name}`);
    await this.setLocal(info, signup);
  }

  public async setLocal(info: Info, signup?: boolean) {
    const generation = this.beginAuthAttempt();
    // 鍵が不正な場合に現在の署名器を失わないよう、破棄より先に作る
    const localSigner = new PrivateKeySigner(info.sk!);
    this.releaseSigner();
    this.localSigner = localSigner;

    if (signup) await createProfile(info, this.profilePool, localSigner, this.params.optionsModal.signupRelays, this.params.optionsModal.outboxRelays);

    if (this.isStaleAuth(generation)) {
      if (this.localSigner === localSigner) this.localSigner = null;
      throw cancelledError();
    }

    this.onAuth(signup ? 'signup' : 'login', info);
  }

  public prepareImportUrl(url: string) {
    if (this.params.userInfo?.authMethod === 'otp') return url + '&import=true';

    if (!this.localSigner || this.params.userInfo?.authMethod !== 'local') throw new Error('Most be local keys');
    return url + '#import=' + nip19.nsecEncode(hexToBytes(this.localSigner.privateKey!));
  }

  public async importAndConnect(cs: ConnectionString) {
    const { relay, domain, link, iframeUrl } = cs;
    if (!domain) throw new Error('Domain required');

    const info = await this.nostrConnect(relay, { domain, link, importConnect: true, iframeUrl });

    await this.logout(/*keepSigner*/ true);

    this.localSigner = null;

    this.onAuth('login', info);
  }

  public setReadOnly(pubkey: string) {
    this.beginAuthAttempt();
    const info: Info = { pubkey, authMethod: 'readOnly' };
    this.onAuth('login', info);
  }

  public setExtension(pubkey: string) {
    this.beginAuthAttempt();
    const info: Info = { pubkey, authMethod: 'extension' };
    this.onAuth('login', info);
  }

  public setOTP(pubkey: string, data: string) {
    this.beginAuthAttempt();
    // OTP は署名器を持たないので、前のアカウントの鍵で署名しないよう破棄する
    this.releaseSigner();
    const info: Info = { pubkey, authMethod: 'otp', otpData: data };
    this.onAuth('login', info);
  }

  public async setConnect(info: Info) {
    // 直前の認証試行を待機・signer・世代ごと置き換える。
    // startAuth の await 後に世代を取り直すと、待機中の logout 等まで
    // 新しい世代として取り込んでしまうため、開始前に確定する。
    const generation = this.cancelActiveAuth();

    let readyCallback: (() => void) | undefined;
    try {
      readyCallback = await this.startAuth();

      // startAuth の await 中にログアウト等が起きた場合、
      // その新しい状態をこの復元結果で上書きしない
      if (this.isStaleAuth(generation)) {
        this.resetAuth(readyCallback);
        throw cancelledError();
      }

      const signer = await this.initSigner(info, { connect: true });

      // 復元・切替の間に別のログイン/ログアウト/削除が起きていたら、
      // この結果で現在の状態を上書きしない
      if (this.isStaleAuth(generation)) {
        this.discardSigner(signer);
        throw cancelledError();
      }

      // signerが正しく初期化されたか確認
      if (!info.pubkey || !info.signerPubkey) {
        throw new Error('Failed to initialize signer: missing pubkey');
      }

      this.onAuth('login', info);
      await this.endAuth(readyCallback);
    } catch (e) {
      console.error('Failed to set connect:', e);
      // 自分が作った待機だけは必ず解除する（新しい処理の待機は消さない）。
      // これをしないと、復元中に別ログインへ切り替えた後 getPublicKey 等が止まり続ける。
      this.resetAuth(readyCallback);
      // 古い処理の失敗で、新しいセッションの signer を消さない
      if (!this.isStaleAuth(generation)) {
        this.releaseSigner();
      }
      throw e;
    }
  }

  public async createAccount(nip05: string) {
    const [name, domain] = nip05.split('@');

    const bunkerUrl = await getBunkerUrl(`_@${domain}`, this.params.optionsModal);
    console.log("create account bunker's url", bunkerUrl);

    const info = bunkerUrlToInfo(bunkerUrl);
    if (!info.signerPubkey) throw new Error('Bad bunker url');

    const eventToAddAccount = Boolean(this.params.userInfo);

    const signer = await this.initSigner(info, { eventToAddAccount, commit: false });

    let userPubkey: string;
    try {
      userPubkey = await signer!.createAccount2({ bunkerPubkey: info.signerPubkey!, name, domain, perms: this.params.optionsModal.perms });
    } catch (e) {
      if (this.pendingSigner === signer) this.discardPendingSigner();
      throw e;
    }

    return {
      bunkerUrl: `bunker://${userPubkey}?relay=${info.relays?.[0]}`,
      sk: info.sk,
    };
  }

  /** 指定した signer の RPC だけを止める（現在のセッションには触らない） */
  private stopSignerRpc(signer: Nip46Signer | null) {
    if (!signer || !signer.rpc) return;
    // RPC pending requestsをクリア
    try {
      signer.rpc.clearPendingRequests();
    } catch (e) {
      console.warn('Failed to clear pending requests', e);
    }
    // RPC subscriptionを停止
    try {
      signer.rpc.stop();
    } catch (e) {
      console.warn('Failed to stop RPC subscription', e);
    }
  }

  /**
   * 古い非同期ログインが作った signer だけを捨てる。
   * 既に新しいセッションの signer に置き換わっていたら、そちらには触らない。
   */
  private discardSigner(signer: Nip46Signer | null) {
    if (!signer) return;
    this.stopSignerRpc(signer);
    if (this.signer === signer) {
      this.signer = null;
      this.signerPromise = undefined;
      this.pool.removeAllRelays();
    }
  }

  private discardPendingSigner() {
    this.stopSignerRpc(this.pendingSigner);
    this.pendingSigner = null;
    for (const r of this.pendingRelays) {
      this.pool.removeRelay(r);
    }
    this.pendingRelays = [];
  }

  private addPendingRelay(url: string) {
    if (this.pool.relayUrls.includes(url)) return;
    this.pool.addRelay(url);
    this.pendingRelays.push(url);
  }

  /**
   * 未完了の signer 初期化だけをキャンセルする。
   * コミット済みのセッション（this.signer）には触らない。
   */
  private cancelPendingSignerInit() {
    const errCallback = this.signerErrCallback;
    if (!errCallback && !this.pendingSigner) return;
    this.signerErrCallback = undefined;
    this.discardPendingSigner();
    this.signerPromise = undefined;
    if (!this.signer) this.pool.removeAllRelays();
    errCallback?.(cancelledError());
  }

  /**
   * 新しい認証試行を開始する。世代を進めて古い非同期処理の結果を無効化し、
   * 未完了の signer 初期化をキャンセルする。
   * nostrConnectKey/Secret と readyCallback はここでは触らない
   * （リンク生成済みの nostrconnect 鍵を壊さないため）。
   */
  private beginAuthAttempt(): number {
    this.authGeneration++;
    this.cancelPendingSignerInit();
    return this.authGeneration;
  }

  /** 進行中の認証試行を世代ごと無効化し、signer と待機を解放する。新しい世代を返す */
  private cancelActiveAuth(): number {
    this.authGeneration++;
    this.releaseSigner();
    this.resetAuth();
    return this.authGeneration;
  }

  private releaseSigner() {
    console.log('releaseSigner called');
    this.stopSignerRpc(this.signer);

    // signerを削除
    this.signer = null;
    this.discardPendingSigner();

    // signerPromiseのコールバックを呼んで中断
    const errCallback = this.signerErrCallback;
    this.signerErrCallback = undefined;
    if (errCallback) errCallback(cancelledError());

    this.localSigner = null;

    // relayから切断
    this.pool.removeAllRelays();

    // signerPromiseをリセット
    this.signerPromise = undefined;
  }

  /**
   * ログアウト。ローカルファーストで、必ず完了する。
   *
   * signer 側の接続が既に消えている場合（Amber 再インストール等）は logout RPC に
   * 返事が来ない。以前は RPC の完了を待ってからローカルを消していたため、
   * タイムアウトまで「ログアウトできない」状態になり、途中でリロードすると
   * セッションが残って詰んでいた。
   *
   * そのため、ローカルのセッションは即座に消し、signer への通知は
   * 短いタイムアウト付きのベストエフォートとして裏で送る。
   * 戻り値の Promise はローカルログアウトの完了で解決する（通知の完了は待たない）。
   */
  public async logout(keepSigner = false) {
    if (keepSigner) {
      // importAndConnect 経路: 新しい signer を保持したまま古い現在アカウントだけ落とす
      localStorageRemoveCurrentAccount();
      this.onAuth('logout');
      this.emit('updateAccounts');
      return;
    }

    const signer = this.signer;

    // 通知の送信を開始してからローカルを消す（消した後では送れないため）。
    // 失敗・タイムアウトは非致命。signer 側の認可だけ残る可能性はあるが、
    // ローカルのクライアント鍵を消すので、こちらからはもう使えない。
    const notifySigner = signer
      ? signer.logout().catch(e => {
          console.warn('NIP-46 logout RPC failed (non-fatal):', e);
        })
      : Promise.resolve();

    // ローカルセッションを即座に切り離す
    if (this.signer === signer) this.signer = null;
    this.localSigner = null;
    this.discardPendingSigner();
    const errCallback = this.signerErrCallback;
    this.signerErrCallback = undefined;
    if (errCallback) errCallback(cancelledError());
    this.signerPromise = undefined;

    localStorageRemoveCurrentAccount();
    this.onAuth('logout');
    this.emit('updateAccounts');

    // 通知が終わったら古い signer の RPC を止める。
    // 既に新しいセッションが始まっていたら、共有プールのリレーには触らない
    // （新しい signer が使っている可能性があるため）。
    void notifySigner.finally(() => {
      this.stopSignerRpc(signer);
      if (!this.signer && !this.pendingSigner) this.pool.removeAllRelays();
    });
  }

  /**
   * 保存済みアカウントを完全に削除する（recents にも残さない）。
   * 現在のセッションなら先にログアウトする。
   * signer 側で認可が消えた死んだ接続情報を、UI から掃除するためのもの。
   */
  public async removeAccount(info: Pick<Info, 'pubkey' | 'authMethod'>) {
    // 復元・切替の最中に削除された場合、その処理が後から完了しても
    // 削除したアカウントを再保存してログインし直さないようにする
    this.beginAuthAttempt();

    const current = this.params.userInfo;
    const isCurrentSession = Boolean(current && current.pubkey === info.pubkey && current.authMethod === info.authMethod);

    if (isCurrentSession) {
      // logout は recents へ移すので、その後に完全削除する
      await this.logout();
      localStorageRemoveAccount(info);
    } else {
      const wasStoredCurrent = localStorageRemoveAccount(info);
      // 保存上の現在アカウントだったのにセッションが無い（復元失敗等）場合も、
      // アプリ側にログアウトを伝えて状態を揃える
      if (wasStoredCurrent && !this.params.userInfo) this.onAuth('logout');
    }

    this.emit('updateAccounts');
  }

  private setUserInfo(userInfo: Info | null) {
    this.params.userInfo = userInfo;
    this.emit('onUserInfo', userInfo);

    if (userInfo) {
      localStorageAddAccount(userInfo);
      this.emit('updateAccounts');
    }
  }

  public exportKeys() {
    const info = this.params.userInfo;
    if (!info || info.authMethod !== 'local' || !info.sk) throw new Error('No local secret key available');
    return nip19.nsecEncode(hexToBytes(info.sk));
  }

  /** 開始時の世代と現在の世代が違う＝その間に別のログイン/ログアウト/削除/キャンセルが起きた */
  public isStaleAuth(generation: number): boolean {
    return generation !== this.authGeneration;
  }

  public getAuthGeneration(): number {
    return this.authGeneration;
  }

  private onAuth(type: 'login' | 'signup' | 'logout', info: Info | null = null) {
    if (type !== 'logout' && !info) throw new Error('No user info in onAuth');

    // 認証状態が変わるので、進行中の古い非同期ログインを無効化する
    this.authGeneration++;

    // nlAuth を受けたアプリがすぐ署名しても正しい署名先になるよう、通知より先に発火する
    this.emit('authChange', info);

    if (info && this.params.userInfo && (info.pubkey !== this.params.userInfo.pubkey || info.authMethod !== this.params.userInfo.authMethod)) {
      const event = new CustomEvent('nlAuth', { detail: { type: 'logout' } });
      console.log('nostr-login auth', event.detail);
      document.dispatchEvent(event);
    }

    this.setUserInfo(info);

    if (info) {
      fetchProfile(info, this.profilePool).then(p => {
        if (this.params.userInfo !== info) return;

        const userInfo = {
          ...this.params.userInfo,
          picture: p?.image || p?.picture,
          name: p?.name || p?.displayName || p?.nip05 || nip19.npubEncode(info.pubkey),
        };

        this.setUserInfo(userInfo);
      });
    }

    try {
      const npub = info ? nip19.npubEncode(info.pubkey) : '';

      const options: NostrLoginAuthOptions = {
        type,
      };

      if (type === 'logout') {
        if (this.iframe) this.iframe.remove();
        this.iframe = undefined;
      } else {
        options.pubkey = info!.pubkey;
        options.name = info!.name;

        if (info!.sk) {
          options.localNsec = nip19.nsecEncode(hexToBytes(info!.sk));
        }

        if (info!.relays) {
          options.relays = info!.relays;
        }

        if (info!.otpData) {
          options.otpData = info!.otpData;
        }

        options.method = info!.authMethod || 'connect';
      }

      const event = new CustomEvent('nlAuth', { detail: options });
      console.log('nostr-login auth', options);
      document.dispatchEvent(event);

      if (this.params.optionsModal.onAuth) {
        this.params.optionsModal.onAuth(npub, options);
      }
    } catch (e) {
      console.log('onAuth error', e);
    }
  }

  private async createIframe(iframeUrl?: string) {
    if (!iframeUrl) return undefined;

    const url = new URL(iframeUrl);
    const domain = url.hostname;
    let iframe: HTMLIFrameElement | undefined;

    const did = domain.replaceAll('.', '-');
    const id = '__nostr-login-worker-iframe-' + did;
    iframe = document.querySelector(`#${id}`) as HTMLIFrameElement;
    console.log('iframe', id, iframe);
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.setAttribute('width', '0');
      iframe.setAttribute('height', '0');
      iframe.setAttribute('border', '0');
      iframe.style.display = 'none';
      iframe.id = id;
      document.body.append(iframe);
    }

    iframe.setAttribute('src', iframeUrl);

    const ready = new ReadyListener(['workerReady', 'workerError'], url.origin);

    await new Promise(ok => {
      iframe!.addEventListener('load', ok);
    });

    const r = await ready.wait();

    console.log('nostr-login iframe ready', iframeUrl, r);

    return { iframe, port: r[1] as MessagePort };
  }

  public async sendNeedAuth() {
    const [nostrconnect] = await this.getNostrConnectServices();
    const event = new CustomEvent('nlNeedAuth', { detail: { nostrconnect } });
    console.log('nostr-login need auth', nostrconnect);
    document.dispatchEvent(event);
  }

  public isAuthing() {
    return !!this.readyCallback;
  }

  /**
   * 認証中の待機（readyPromise）を作り、その所有権を表すコールバックを返す。
   * 古い処理の後始末で新しい処理の待機を解除しないよう、解除時は
   * 自分のコールバックを resetAuth / endAuth に渡すこと。
   */
  public async startAuth(): Promise<() => void> {
    console.log('startAuth');
    if (this.readyCallback || this.signerErrCallback) {
      console.log('startAuth: previous auth still active, cancelling it first');
      // nostrconnect の鍵/secret はリセットしない。
      // モーダル表示時に生成済みのリンクと nostrConnect() が使う鍵を一致させるため。
      this.beginAuthAttempt();
      this.resetAuth();
    }

    this.readyPromise = new Promise<void>(ok => (this.readyCallback = ok));
    return this.readyCallback!;
  }

  public async endAuth(readyCallback?: () => void) {
    console.log('endAuth', this.params.userInfo);
    try {
      if (this.params.userInfo && this.params.userInfo.iframeUrl) {
        const { iframe, port } = (await this.createIframe(this.params.userInfo.iframeUrl)) || {};
        this.iframe = iframe;
        if (!this.iframe || !port) return;

        (this.signer!.rpc as IframeNostrRpc).setWorkerIframePort(port);
      }
    } finally {
      this.resetAuth(readyCallback);
    }
  }

  /** 待機を解除する。readyCallback を渡した場合は、それが現在の待機の場合だけ解除する */
  public resetAuth(readyCallback?: () => void) {
    if (readyCallback && this.readyCallback !== readyCallback) return;
    if (this.readyCallback) {
      this.readyCallback();
      this.readyCallback = undefined;
    }
  }

  private async listen(info: Info, signer: Nip46Signer) {
    if (!info.iframeUrl) return signer.listen(this.nostrConnectSecret);
    const r = await this.starterReady!.wait();
    if (r[0] === 'starterError') throw new Error(r[1]);
    return signer.setListenReply(r[1], this.nostrConnectSecret);
  }

  public async connect(info: Info, perms?: string) {
    return this.signer!.connect(info.token, perms, await this.buildClientMetadata());
  }

  /** commit が false の場合、成功しても現在の signer は置きかえず pendingSigner のままにする */
  public async initSigner(info: Info, { listen = false, connect = false, eventToAddAccount = false, commit = true } = {}) {
    const generation = this.authGeneration;

    // 既存のsignerPromiseがあれば待機（この呼び出し自身の Promise と取り違えないようローカルに保持）
    const previousPromise = this.signerPromise;
    if (previousPromise) {
      try {
        await previousPromise;
      } catch (e) {
        if (!isCancelledError(e)) {
          console.error('Previous signer promise failed:', e);
        }
      }
    }
    if (this.isStaleAuth(generation)) throw cancelledError();

    console.log('initSigner info', info);

    const iframeOrigin = info.iframeUrl ? new URL(info.iframeUrl!).origin : undefined;
    if (iframeOrigin) this.starterReady = new ReadyListener(['starterDone', 'starterError'], iframeOrigin);

    this.emit('onIframeUrl', info.iframeUrl);

    // この呼び出しが作った signer。古い処理の後始末で新しい signer を消さないため返す
    let createdSigner: Nip46Signer | null = null;

    let resolvePromise!: () => void;
    let rejectPromise!: (err: Error) => void;
    const signerPromise = new Promise<void>((ok, err) => {
      resolvePromise = ok;
      rejectPromise = err;
    });
    this.signerPromise = signerPromise;

    let settled = false;
    const fail = (e: unknown) => {
      if (settled) return;
      settled = true;
      rejectPromise(e instanceof Error ? e : new Error(String(e)));
    };
    const succeed = () => {
      if (settled) return;
      settled = true;
      resolvePromise();
    };

    const errCallback = (error: Error) => {
      console.log('Signer initialization cancelled or failed:', error);
      if (this.signerErrCallback === errCallback) this.signerErrCallback = undefined;
      fail(error);
    };
    this.signerErrCallback = errCallback;

    const run = async () => {
      try {
        if (this.isStaleAuth(generation)) throw cancelledError();

        this.discardPendingSigner();

        if (info.relays && !info.iframeUrl) {
          for (const r of info.relays) {
            this.addPendingRelay(r);
          }
        }

        // rx-nostr は lazy-keep 戦略で subscribe/send 時に自動接続する

        const localSigner = new PrivateKeySigner(info.sk!);
        const signer = new Nip46Signer(this.pool, localSigner, info.signerPubkey!, iframeOrigin);
        createdSigner = signer;
        if (this.isStaleAuth(generation)) throw cancelledError();
        this.pendingSigner = signer;

        // ログイン成功時の onAuth() でも世代は進むため、継続して使う通知は
        // 世代ではなく「その signer が現在のセッションか接続中か」で判定する
        const isActive = () => this.signer === signer || this.pendingSigner === signer;

        signer.on('iframeRestart', async () => {
          if (!isActive()) return;
          const iframeUrl = info.iframeUrl + (info.iframeUrl!.includes('?') ? '&' : '?') + 'pubkey=' + info.pubkey + '&rebind=' + localSigner.pubkey;
          this.emit('iframeRestart', { pubkey: info.pubkey, iframeUrl });
        });

        signer.on('authUrl', (url: string) => {
          if (!isActive()) return;
          console.log('nostr login auth url', url);
          this.emit('onAuthUrl', { url, iframeUrl: info.iframeUrl, eventToAddAccount });
        });

        if (listen) {
          await this.listen(info, signer);
        } else if (connect) {
          await signer.connect(info.token, this.params.optionsModal.perms, await this.buildClientMetadata());
        } else {
          await signer.initUserPubkey(info.pubkey);
        }

        // キャンセル・置き換え後に後始末が進まないようにする
        if (this.isStaleAuth(generation) || this.pendingSigner !== signer) {
          throw cancelledError();
        }

        // NIP-46 Spec: 接続確立後に switch_relays を即時送信（should、非致命的）
        // 取得中に別の認証が始まったら共有プールのリレーには触らない
        try {
          const newRelays = await signer.switchRelays();
          if (this.isStaleAuth(generation) || this.pendingSigner !== signer) {
            throw cancelledError();
          }
          if (newRelays && newRelays.length > 0) {
            // 一時的にリレーゼロにならないよう、先に追加してから削除
            const oldRelays = this.pool.relayUrls;
            for (const r of newRelays) {
              this.addPendingRelay(r);
            }
            // 古いリレーを削除（新規に含まれないものを除外）
            // 一時的な signer の場合は、現在のアカウントが使うリレーを残す
            for (const r of oldRelays) {
              if ((commit || !this.signer) && !newRelays.includes(r)) {
                this.pool.removeRelay(r);
              }
            }
            signer.rpc.resubscribe();
          }
        } catch (e) {
          if (isCancelledError(e)) throw e;
          console.warn('NIP-46 switch_relays failed (non-fatal):', e);
        }

        if (this.isStaleAuth(generation) || this.pendingSigner !== signer) {
          throw cancelledError();
        }

        if (commit) {
          this.stopSignerRpc(this.signer);
          this.signer = signer;
          this.pendingSigner = null;
          this.pendingRelays = [];
        }

        info.pubkey = signer.userPubkey as string;
        info.signerPubkey = signer.bunkerPubkey;

        console.log('Signer initialized successfully. User pubkey:', info.pubkey, 'Signer pubkey:', info.signerPubkey);

        // コールバックをクリア（正常終了したので不要。新しい処理のものは消さない）
        if (this.signerErrCallback === errCallback) this.signerErrCallback = undefined;
        succeed();
      } catch (e) {
        console.error('initSigner failure', e);
        // 新しい試行の signer に置き換わっていたら、そちらは消さない
        if (this.pendingSigner === createdSigner) this.discardPendingSigner();
        else this.stopSignerRpc(createdSigner);
        if (this.signerErrCallback === errCallback) this.signerErrCallback = undefined;
        if (this.signerPromise === signerPromise) this.signerPromise = undefined;
        fail(e);
      }
    };

    void run();
    await signerPromise;
    return createdSigner as Nip46Signer | null;
  }

  public async authNip46(
    type: 'login' | 'signup',
    {
      name,
      bunkerUrl,
      sk = '',
      domain = '',
      iframeUrl = '',
      customRelays,
    }: { name: string; bunkerUrl: string; sk?: string; domain?: string; iframeUrl?: string; customRelays?: string[] },
  ) {
    try {
      const info = bunkerUrlToInfo(bunkerUrl, sk);
      if (isBunkerUrl(name)) info.bunkerUrl = name;
      else {
        info.nip05 = name;
        info.domain = name.split('@')[1];
      }
      if (domain) info.domain = domain;
      if (iframeUrl) info.iframeUrl = iframeUrl;

      // カスタムリレーが指定されていれば使用する
      if ((!info.relays || info.relays.length === 0) && customRelays && customRelays.length > 0) {
        info.relays = customRelays;
      }

      if (!info.signerPubkey || !info.sk || !info.relays?.[0]) {
        throw new Error(`Bad bunker url ${bunkerUrl}`);
      }

      const eventToAddAccount = Boolean(this.params.userInfo);
      console.log('authNip46', type, info);

      const generation = this.beginAuthAttempt();
      const signer = await this.initSigner(info, { connect: true, eventToAddAccount });

      if (this.isStaleAuth(generation)) {
        this.discardSigner(signer);
        throw cancelledError();
      }

      this.localSigner = null;
      this.onAuth(type, info);
    } catch (e) {
      console.error('nostr login auth failed', e);
      throw e;
    }
  }

  public async signEvent(event: any) {
    if (this.localSigner) {
      event.pubkey = this.localSigner.pubkey;
      event.id = getEventHash(event);
      event.sig = await this.localSigner.sign(event);
      console.log('signed (local)', { event });
      return event;
    }

    // NIP-46 署名: リトライ付き
    const maxRetries = 2;
    let lastError: any;
    const { signer, isSameAccount, assertSameAccount } = this.captureSigner();

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        await this.ensureRelayConnection();
        assertSameAccount();
        event.pubkey = signer.userPubkey;
        event.id = getEventHash(event);
        const signedResult = await signer.sign(event);
        // signerが返した完全なsigned eventがあればpubkey/id/sigを採用
        if (typeof signedResult === 'object' && signedResult.sig) {
          event.pubkey = signedResult.pubkey || event.pubkey;
          event.id = signedResult.id || event.id;
          event.sig = signedResult.sig;
        } else {
          event.sig = signedResult;
        }
        console.log('signed', { event, attempt });
        return event;
      } catch (e) {
        lastError = e;

        const isSignerRejected = e instanceof Nip46Error && e.code === 'SIGNER_REJECTED';
        const isCancelled = e instanceof Error && (e.message === 'Cancelled by user' || e.message === 'cancelled');

        // アカウントが切りかわった場合は、別の鍵で再試行しない
        if (attempt < maxRetries && !isSignerRejected && !isCancelled && isSameAccount()) {
          console.warn(`signEvent attempt ${attempt + 1}/${maxRetries + 1} failed, retrying...`, e);
          try {
            await this.forceReconnect();
          } catch (reconnectErr) {
            console.warn('forceReconnect failed during retry, will try sign anyway', reconnectErr);
          }
          continue;
        }
        break;
      }
    }
    throw lastError;
  }

  /**
   * 呼び出し時点の署名器を控える。リレー接続を待つ間にアカウントが
   * 切りかわっていないかは、isSameAccount / assertSameAccount で確認する。
   */
  private captureSigner() {
    const signer = this.signer;
    if (!signer) throw new Error('Signer is not initialized. Please reconnect.');
    const account = this.params.userInfo;
    // 拡張機能などへの切りかえでは signer が残るので、アカウントも比べる
    const isSameAccount = () => {
      const current = this.params.userInfo;
      return this.signer === signer && current?.pubkey === account?.pubkey && current?.authMethod === account?.authMethod;
    };
    const assertSameAccount = () => {
      if (!isSameAccount()) throw new Error('Account changed. Please retry.');
    };
    return { signer, isSameAccount, assertSameAccount };
  }

  /**
   * 強制的にリレーに再接続し、subscriptionを再開する。
   * RelayHealthManager に委譲。
   */
  private async forceReconnect() {
    return this.relayHealth.forceReconnect();
  }

  private async ensureRelayConnection() {
    return this.relayHealth.ensureRelayConnection();
  }

  /**
   * リレープールが空なら保存済みリレーまたはデフォルトリレーを追加する
   */
  private ensureRelaysInPool() {
    this.relayHealth.ensureRelaysInPool();
  }

  /**
   * subscriptionを再開する。
   */
  private async ensureSubscription() {
    this.relayHealth.ensureSubscription();
  }

  private async codec_call(method: string, pubkey: string, param: string) {
    return new Promise<string>((resolve, reject) => {
      this.signer!.rpc.sendRequest(this.signer!.bunkerPubkey!, method, [pubkey, param], 24133, (response: RpcResponse) => {
        if (!response.error) {
          resolve(response.result);
        } else {
          if (response.error.includes('timeout') || response.error === 'Request timeout') {
            reject(new Nip46Error(response.error, 'TIMEOUT'));
          } else {
            reject(new Nip46Error(response.error, 'SIGNER_REJECTED'));
          }
        }
      });
    });
  }

  public async encrypt04(pubkey: string, plaintext: string) {
    if (this.localSigner) {
      return this.localSigner.encrypt({ pubkey }, plaintext);
    }
    const { signer, assertSameAccount } = this.captureSigner();
    await this.ensureRelayConnection();
    assertSameAccount();
    return signer.encrypt(pubkey, plaintext);
  }

  public async decrypt04(pubkey: string, ciphertext: string) {
    if (this.localSigner) {
      return this.localSigner.decrypt({ pubkey }, ciphertext);
    }
    const { signer, assertSameAccount } = this.captureSigner();
    await this.ensureRelayConnection();
    assertSameAccount();
    return signer.decrypt(pubkey, ciphertext);
  }

  public async encrypt44(pubkey: string, plaintext: string) {
    if (this.localSigner) {
      return this.nip44Codec.encrypt(this.localSigner.privateKey!, pubkey, plaintext);
    }
    const { signer, assertSameAccount } = this.captureSigner();
    await this.ensureRelayConnection();
    assertSameAccount();
    return signer.nip44Encrypt(pubkey, plaintext);
  }

  public async decrypt44(pubkey: string, ciphertext: string) {
    if (this.localSigner) {
      return this.nip44Codec.decrypt(this.localSigner.privateKey!, pubkey, ciphertext);
    }
    const { signer, assertSameAccount } = this.captureSigner();
    await this.ensureRelayConnection();
    assertSameAccount();
    return signer.nip44Decrypt(pubkey, ciphertext);
  }
}

export default AuthNostrService;
