import '@konemono/nostr-login-components';
import { AuthNostrService, NostrExtensionService, Popup, NostrParams, Nostr, ProcessManager, BannerManager, ModalManager } from './modules';
import { NostrLoginAuthOptions, NostrLoginOptions, StartScreens } from './types';
import { localStorageGetAccounts, localStorageGetCurrent, localStorageGetRecents, localStorageSetItem } from './utils';
import { Info } from '@konemono/nostr-login-components/dist/types/types';
import { NostrObjectParams } from './modules/Nostr';
import { isCancelledError } from './modules/nip46';
import { nip19 } from 'nostr-tools';
import { bytesToHex } from '@noble/hashes/utils';

export class NostrLoginInitializer {
  public extensionService: NostrExtensionService;
  public params: NostrParams;
  public authNostrService: AuthNostrService;
  public nostr: Nostr;
  public processManager: ProcessManager;
  public popupManager: Popup;
  public bannerManager: BannerManager;
  public modalManager: ModalManager;

  private customLaunchCallback?: () => void;

  constructor() {
    this.params = new NostrParams();
    this.processManager = new ProcessManager();
    this.popupManager = new Popup();
    this.bannerManager = new BannerManager(this.params);
    this.authNostrService = new AuthNostrService(this.params);
    this.extensionService = new NostrExtensionService(this.params);
    this.modalManager = new ModalManager(this.params, this.authNostrService, this.extensionService);

    const nostrApi: NostrObjectParams = {
      waitReady: async () => {
        await this.authNostrService.waitReady();
        await this.modalManager.waitReady();
      },
      getUserInfo: () => this.params.userInfo,
      getSigner: () => {
        if (this.params.userInfo!.authMethod === 'readOnly') throw new Error('Read only');
        return this.params.userInfo!.authMethod === 'extension' ? this.extensionService.getExtension() : this.authNostrService;
      },
      launch: () => {
        return this.launch();
      },
      wait: cb => this.processManager.wait(cb),
    };

    this.nostr = new Nostr(nostrApi);

    this.processManager.on('onCallTimeout', () => {
      this.bannerManager.onCallTimeout();
    });

    this.processManager.on('onCallEnd', () => {
      this.bannerManager.onCallEnd();
      this.modalManager.onCallEnd();
    });

    this.processManager.on('onCallStart', () => {
      this.bannerManager.onCallStart();
    });

    this.authNostrService.on('onIframeUrl', url => {
      this.modalManager.onIframeUrl(url);
    });

    this.authNostrService.on('iframeRestart', ({ iframeUrl }) => {
      this.processManager.onIframeUrl();
      this.bannerManager.onIframeRestart(iframeUrl);
    });

    this.authNostrService.on('onAuthUrl', ({ url, iframeUrl, eventToAddAccount }) => {
      this.processManager.onAuthUrl();

      if (eventToAddAccount) {
        this.modalManager.onAuthUrl(url);
        return;
      }

      if (this.params.userInfo) {
        // show the 'Please confirm' banner
        this.bannerManager.onAuthUrl(url, iframeUrl);
      } else {
        // if it fails we will either return 'failed'
        // to the window.nostr caller, or show proper error
        // in our modal
        this.modalManager.onAuthUrl(url);
      }
    });

    this.authNostrService.on('updateAccounts', () => {
      this.updateAccounts();
    });

    // モーダルからのアカウント追加は switchAccount を通らないので、ここで window.nostr を戻す。
    // onUserInfo はプロフィール取得でも発火し、拡張機能への要求中に戻してしまうので使わない。
    this.authNostrService.on('authChange', (info: Info | null) => {
      if (info?.authMethod !== 'extension') this.extensionService.unsetExtension(this.nostr);
    });

    this.authNostrService.on('onUserInfo', info => {
      this.bannerManager.onUserInfo(info);
      this.modalManager.onUserInfo();
    });

    this.modalManager.on('onAuthUrlClick', url => {
      this.openPopup(url);
    });

    this.bannerManager.on('onIframeAuthUrlClick', url => {
      this.modalManager.showIframeUrl(url);
    });

    this.modalManager.on('onSwitchAccount', async (info: Info) => {
      try {
        await this.switchAccount(info);
      } catch (e) {
        // 死んだ接続への切替失敗など。未処理の rejection にせず、保存状態を表示に反映する。
        // 抜け出す手段はアカウント削除（nl-previously-logged）と再ログイン。
        console.error('nostr login switch account failed', e);
        this.updateAccounts();
      }
    });

    this.modalManager.on('onLogoutBanner', async (info: Info) => {
      logout();
    });

    this.bannerManager.on('onConfirmLogout', async () => {
      this.launch('confirm-logout');
    });

    this.modalManager.on('updateAccounts', () => {
      this.updateAccounts();
    });

    this.modalManager.on('onRemoveAccount', async (info: Info) => {
      const current = this.params.userInfo;
      if (current && current.pubkey === info.pubkey && current.authMethod === info.authMethod) {
        // extension の後始末（window.nostr を戻す）も含む通常ログアウトを先に行う。
        // logout は recents へ移すので、その後の removeAccount で完全に消える。
        await logout();
      }
      await this.authNostrService.removeAccount(info);
      this.updateAccounts();
    });

    this.bannerManager.on('logout', () => {
      logout();
    });

    this.bannerManager.on('onAuthUrlClick', url => {
      this.openPopup(url);
    });

    this.bannerManager.on('onSwitchAccount', async (info: Info) => {
      try {
        await this.switchAccount(info);
      } catch (e) {
        console.error('nostr login switch account failed', e);
        this.updateAccounts();
      }
    });

    this.bannerManager.on('import', () => {
      this.launch('import');
    });

    this.extensionService.on('extensionLogin', (pubkey: string) => {
      this.authNostrService.setExtension(pubkey);
    });

    this.extensionService.on('extensionLogout', () => {
      logout();
    });

    this.bannerManager.on('launch', (startScreen?: StartScreens) => {
      this.launch(startScreen);
    });

    this.bannerManager.on('cancelTimeout', () => {
      // signerインスタンスは保持し、進行中のRPCリクエストだけキャンセルする
      // （オンライン復帰後にsignerを再利用できるようにするため）
      this.authNostrService.cancelPendingRequests();
      this.processManager.cancelAllPendingCalls();
      this.bannerManager.onCallEnd();
    });
  }

  private openPopup(url: string) {
    this.popupManager.openPopup(url);
  }

  private async switchAccount(info: Info, signup = false) {
    console.log('nostr login switch to info', info);

    // make sure extension is unlinked
    this.extensionService.unsetExtension(this.nostr);

    if (info.authMethod === 'readOnly') {
      this.authNostrService.setReadOnly(info.pubkey);
    } else if (info.authMethod === 'otp') {
      this.authNostrService.setOTP(info.pubkey, info.otpData || '');
    } else if (info.authMethod === 'local' && info.sk) {
      await this.authNostrService.setLocal(info, signup);
    } else if (info.authMethod === 'extension') {
      // trySetExtensionForPubkey will check if
      // we still have the extension and it's the same pubkey
      await this.extensionService.trySetExtensionForPubkey(info.pubkey);
    } else if (info.authMethod === 'connect' && info.sk && info.relays && info.relays[0]) {
      // await しないと、死んだ接続の復元失敗が init() の catch に届かず、
      // ログアウトもされずにセッションが残り続ける
      await this.authNostrService.setConnect(info);
    } else {
      throw new Error('Bad auth info');
    }
  }

  private updateAccounts() {
    const accounts = localStorageGetAccounts();
    const recents = localStorageGetRecents();
    this.bannerManager.onUpdateAccounts(accounts);
    this.modalManager.onUpdateAccounts(accounts, recents);
  }

  public async launchCustomNostrConnect() {
    try {
      if (this.authNostrService.isAuthing()) this.authNostrService.cancelNostrConnect();

      const customLaunchPromise = new Promise<void>(ok => (this.customLaunchCallback = ok));
      const readyCallback = await this.authNostrService.startAuth();
      await this.authNostrService.sendNeedAuth();

      try {
        await this.authNostrService.nostrConnect();
        await this.authNostrService.endAuth(readyCallback);
      } catch (e) {
        // if client manually launches the UI we'll
        // have cancelled error from the nostrConnect call,
        // and that's when we should block on the customLaunchPromise
        if (isCancelledError(e)) await customLaunchPromise;
        // それ以外の失敗では自分の待機を解除し、getPublicKey 等が止まり続けないようにする
        else this.authNostrService.resetAuth(readyCallback);
      }
    } catch (e) {
      console.error('launchCustomNostrConnect', e);
    }
  }

  private fulfillCustomLaunchPromise() {
    if (this.customLaunchCallback) {
      const cb = this.customLaunchCallback;
      this.customLaunchCallback = undefined;
      cb();
    }
  }

  public launch = async (startScreen?: StartScreens | 'default') => {
    if (!startScreen) {
      if (this.params.optionsModal.customNostrConnect) {
        return this.launchCustomNostrConnect();
      }
    }

    const recent = localStorageGetRecents();
    const accounts = localStorageGetAccounts();

    const options = { ...this.params.optionsModal };
    if (startScreen && startScreen !== 'default') options.startScreen = startScreen;
    else if (Boolean(recent?.length) || Boolean(accounts?.length)) {
      options.startScreen = 'switch-account';
    }

    // if we're being manually called in the middle of customNostrConnect
    // flow then we'll reset the current auth session and launch
    // our manual flow and then release the customNostrConnect session
    // as if it finished properly
    if (this.customLaunchCallback) this.authNostrService.cancelNostrConnect();
    try {
      await this.modalManager.launch(options);

      // if custom launch was interrupted by manual
      // launch then we unlock the custom launch to make
      // it proceed
      this.fulfillCustomLaunchPromise();
    } catch (e) {
      // don't throw if cancelled
      console.log('nostr-login failed', e);
    }
  };

  public init = async (opt: NostrLoginOptions) => {
    // watch for extension trying to overwrite our window.nostr
    this.extensionService.startCheckingExtension(this.nostr);

    // set ourselves as nostr
    (window as any).nostr = this.nostr;

    // connect launching of our modals to nl-button elements
    this.modalManager.connectModals(opt);

    // launch
    this.bannerManager.launchAuthBanner(opt);

    // store options
    if (opt) {
      this.params.optionsModal = { ...opt };
    }

    // 復元完了を待たずに保存済みアカウントを UI へ反映する。
    // 死んだセッションの復元が長引いても、モーダルから状態確認・削除・再ログインができる。
    this.updateAccounts();

    let restoreGeneration: number | undefined;
    try {
      // read conf from localstore
      const info = localStorageGetCurrent();

      // have current session?
      if (info) {
        // wtf?
        if (!info.pubkey) throw new Error('Bad stored info');

        // switch to it
        // switchAccount 内の最初の await まで（setConnect の世代確定まで）は
        // 同期的に進むので、ここで復元処理の世代を記録できる
        const restoring = this.switchAccount(info);
        restoreGeneration = this.authNostrService.getAuthGeneration();
        await restoring;
      }
    } catch (e) {
      console.log('nostr login init error', e);

      // 復元中に別のログインが始まっていたら、その新しいセッションは消さない。
      // 復元対象の後始末（保存済みセッションを落とす）は、現在のセッションが
      // 無く、かつ別の認証試行・キャンセルが起きていない場合だけ行う。
      if (!this.params.userInfo && (restoreGeneration === undefined || !this.authNostrService.isStaleAuth(restoreGeneration))) {
        await logout();
      }
    }

    // ensure current state
    this.updateAccounts();
  };

  public logout = async () => {
    // replace back
    this.extensionService.unsetExtension(this.nostr);

    await this.authNostrService.logout();
  };

  public setDarkMode = (dark: boolean) => {
    localStorageSetItem('nl-dark-mode', `${dark}`);
    this.bannerManager.onDarkMode(dark);
    this.modalManager.onDarkMode(dark);
  };

  public setBannerVisible = (visible: boolean) => {
    this.bannerManager.setBannerVisible(visible);
  };

  public setAuth = async (o: NostrLoginAuthOptions) => {
    if (!o.type) throw new Error('Invalid auth event');
    if (o.type !== 'login' && o.type !== 'logout' && o.type !== 'signup') throw new Error('Invalid auth event');
    if (o.method && o.method !== 'connect' && o.method !== 'extension' && o.method !== 'local' && o.method !== 'otp' && o.method !== 'readOnly')
      throw new Error('Invalid auth event');

    if (o.type === 'logout') return this.logout();

    if (!o.method || !o.pubkey) throw new Error('Invalid pubkey');

    // nlAuth の localNsec は nsec1 形式だが、内部では hex で扱う
    const sk = o.localNsec?.startsWith('nsec1') ? bytesToHex(nip19.decode(o.localNsec).data as Uint8Array) : o.localNsec;

    const info: Info = {
      authMethod: o.method,
      pubkey: o.pubkey,
      relays: o.relays,
      sk,
      otpData: o.otpData,
      name: o.name,
    };
    await this.switchAccount(info, o.type === 'signup');
  };

  public cancelNeedAuth = () => {
    console.log('cancelNeedAuth');
    this.fulfillCustomLaunchPromise();
    this.authNostrService.cancelNostrConnect();
  };
}

const initializer = new NostrLoginInitializer();

export const { init, launch, logout, setDarkMode, setBannerVisible, setAuth, cancelNeedAuth } = initializer;

document.addEventListener('nlLogout', logout);
document.addEventListener('nlLaunch', (event: any) => {
  launch(event.detail || '');
});
document.addEventListener('nlNeedAuthCancel', () => {
  cancelNeedAuth();
});
document.addEventListener('nlDarkMode', (event: any) => {
  setDarkMode(!!event.detail);
});
document.addEventListener('nlSetAuth', (event: any) => {
  setAuth(event.detail as NostrLoginAuthOptions);
});
