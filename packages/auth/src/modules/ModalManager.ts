import { NostrLoginOptions, StartScreens, TypeModal } from '../types';
import { checkNip05, getBunkerUrl, getDarkMode, localStorageRemoveRecent, prepareSignupRelays } from '../utils';
import { AuthNostrService, NostrExtensionService, NostrParams } from '.';
import { EventEmitter } from 'tseep';
import { ConnectionString, Info, LocaleMessageOverrides, RecentType } from '@konemono/nostr-login-components/dist/types/types';
import { nip19 } from 'nostr-tools';
import { bytesToHex } from '@noble/hashes/utils';
import { setDarkMode } from '..';
import { DEFAULT_NIP46_RELAYS, isLegacyDefaultNip46Relays } from '../const';
import { isCancelledError } from './nip46';
import { MessageKey } from '@konemono/nostr-login-components/dist/types/types';

const userFacingErrorKeys: Record<string, MessageKey> = {
  'Please enter some nickname': 'errors.nicknameRequired',
  'Invalid name': 'errors.invalidUserName',
  'Select service': 'errors.selectService',
  'Bad nsec value': 'errors.invalidSecretKey',
  'Bad bech32 type': 'errors.invalidKeyType',
  'Please enter your nsec': 'errors.secretKeyRequired',
  'Invalid nsec format': 'errors.invalidSecretKeyFormat',
  'Invalid key type, expected nsec': 'errors.invalidKeyType',
  'Bad connect info': 'errors.invalidConnectionInfo',
  'Bad npub': 'errors.invalidPublicKey',
  'No extension': 'errors.extensionUnavailable',
  'Failed to send DM': 'errors.dmSendFailed',
  'Invalid code': 'errors.invalidOtp',
  'Already taken': 'errors.nameTaken',
  'Name not found': 'errors.nameNotFound',
  'Failed to get pubkey from signer': 'errors.failedToGetPubkey',
  'Domain required': 'errors.domainRequired',
  'Failed to initialize signer: missing pubkey': 'errors.signerInitializationFailed',
  'Bad bunker url': 'errors.invalidBunkerUrl',
  'No local secret key available': 'errors.localSecretUnavailable',
  'No user info in onAuth': 'errors.missingUserInfo',
  'Bunker relay not provided': 'errors.bunkerRelayMissing',
  'Invalid user name or bunker url': 'errors.invalidUserOrBunkerUrl',
  'Signer is not initialized. Please reconnect.': 'errors.signerNotInitialized',
  'Rejected by user': 'errors.userRejected',
  'No user': 'errors.noUser',
  'Popup blocked. Try again, please!': 'errors.popupBlocked',
  'Signer pubkey not set': 'errors.signerPubkeyMissing',
  'No signer pubkey': 'errors.signerPubkeyMissing',
  'Bad nostr connect reply': 'errors.invalidNostrConnectReply',
};

// Load custom relays from localStorage (synced with component store)
function loadCustomNip46Relays(): string[] {
  try {
    const saved = localStorage.getItem('customNip46Relays');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // 旧デフォルトが保存されているだけなら新デフォルトへ移行する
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
}

class ModalManager extends EventEmitter {
  private modal: TypeModal | null = null;
  private params: NostrParams;
  private extensionService: NostrExtensionService;
  private authNostrService: AuthNostrService;
  private launcherPromise?: Promise<void>;
  private accounts: Info[] = [];
  private recents: RecentType[] = [];
  private opt?: NostrLoginOptions;
  private keyExportProfile: Pick<Info, 'pubkey' | 'authMethod' | 'sk'> | null = null;
  private keyExportProfileChanged = false;
  private customNip46Relays: string[] = loadCustomNip46Relays();

  private setModalError(error: unknown) {
    if (!this.modal) return;
    const message = error instanceof Error ? error.message : String(error);
    this.modal.errorKey = userFacingErrorKeys[message] || (message.startsWith('Bad bunker url ') ? 'errors.invalidBunkerUrl' : undefined);
    this.modal.error = this.modal.errorKey ? '' : message;
  }

  constructor(params: NostrParams, authNostrService: AuthNostrService, extensionManager: NostrExtensionService) {
    super();
    this.params = params;
    this.extensionService = extensionManager;
    this.authNostrService = authNostrService;
  }

  public async waitReady() {
    if (this.launcherPromise) {
      try {
        await this.launcherPromise;
      } catch {}
      this.launcherPromise = undefined;
    }
  }

  public async launch(opt: NostrLoginOptions) {
    console.log('nostr-login launch', opt);
    // mutex
    if (this.launcherPromise) await this.waitReady();

    // 認証中（起動時の復元など）なら待機だけ解除して放置せず、
    // signer 初期化ごとキャンセルしてモーダルから再ログイン/削除できるようにする。
    if (this.authNostrService.isAuthing()) this.authNostrService.cancelNostrConnect();

    // Reload custom relays from localStorage to sync with component store
    this.customNip46Relays = loadCustomNip46Relays();

    this.opt = opt;

    const dialog = document.createElement('dialog');
    this.modal = document.createElement('nl-auth');
    const userInfo = this.params.userInfo;
    this.keyExportProfile = userInfo ? { pubkey: userInfo.pubkey, authMethod: userInfo.authMethod, sk: userInfo.sk } : null;
    this.keyExportProfileChanged = false;
    this.modal.accounts = this.accounts;
    this.modal.recents = this.recents;
    this.modal.locale = opt.locale || 'en';
    this.modal.messages = opt.messages;

    this.modal.setAttribute('dark-mode', String(getDarkMode(opt)));

    if (opt.theme) {
      this.modal.setAttribute('theme', opt.theme);
    }

    if (opt.startScreen) {
      this.modal.setAttribute('start-screen', opt.startScreen);
    }

    if (opt.bunkers) {
      this.modal.setAttribute('bunkers', opt.bunkers);
    } else {
      let bunkers = 'nsec.app,highlighter.com';
      // if (opt.dev) bunkers += ',new.nsec.app';
      this.modal.setAttribute('bunkers', bunkers);
    }

    if (opt.methods !== undefined) {
      this.modal.authMethods = opt.methods;
    }

    if (opt.localSignup !== undefined) {
      this.modal.localSignup = opt.localSignup;
    }

    if (opt.signupNstart !== undefined) {
      this.modal.signupNjump = opt.signupNstart;
    }

    if (opt.title) {
      this.modal.welcomeTitle = opt.title;
    }

    if (opt.description) {
      this.modal.welcomeDescription = opt.description;
    }

    this.modal.hasExtension = this.extensionService.hasExtension();
    this.modal.hasOTP = !!opt.otpRequestUrl && !!opt.otpReplyUrl;

    this.modal.isLoadingExtension = false;
    this.modal.isLoading = false;

    // Show dialog immediately, then load connection services in background
    dialog.appendChild(this.modal);
    document.body.appendChild(dialog);

    // Fetch nostr connect services async - UI is already visible
    // onUpdate callback pushes incremental updates as each service's availability is resolved
    this.authNostrService
      .getNostrConnectServices(this.customNip46Relays, apps => {
        if (this.modal) {
          this.modal.connectionStringServices = apps;
        }
      })
      .then(([connectionString, connectionStringServices]) => {
        if (this.modal) {
          this.modal.connectionString = connectionString;
          this.modal.connectionStringServices = connectionStringServices;
        }
      })
      .catch(e => {
        console.log('Failed to load nostr connect services', e);
      });

    let otpPubkey = '';

    this.launcherPromise = new Promise<void>((ok, err) => {
      dialog.addEventListener('close', () => {
        // noop if already resolved
        err(new Error('Closed'));

        this.keyExportProfile = null;
        this.keyExportProfileChanged = false;
        this.authNostrService.resetAuth();

        if (this.modal) {
          // it's reset on modal creation
          // // reset state
          // this.modal.isLoading = false;
          // this.modal.authUrl = '';
          // this.modal.iframeUrl = '';
          // this.modal.error = '';
          // this.modal.isLoadingExtension = false;

          // drop it
          if (this.modal?.parentNode) {
            document.body.removeChild(this.modal.parentNode);
          }
          this.modal = null;
        }
      });

      const done = async (ok: () => void) => {
        if (this.modal) this.modal.isLoading = false;
        await this.authNostrService.endAuth();
        // ok() を dialog.close() より先に呼ぶ。
        // dialog.close() は同期的に 'close' イベントを発火し、
        // そのハンドラが err(new Error('Closed')) を呼ぶため、
        // ok() が後だと Promise が reject されてしまう。
        ok();
        dialog.close();
        this.modal = null;
      };

      const exec = async (
        body: () => Promise<void>,
        options?: {
          start?: boolean;
          end?: boolean;
        },
      ) => {
        if (this.modal) {
          this.modal.isLoading = true;
        }

        let readyCallback: (() => void) | undefined;
        try {
          if (!options || options.start) readyCallback = await this.authNostrService.startAuth();
          await body();
          if (!options || options.end) await done(ok);
        } catch (e: any) {
          console.log('error', e);
          // 失敗時も自分の待機だけは解除する（isAuthing が残ると再試行できない）
          this.authNostrService.resetAuth(readyCallback);
          if (this.modal) {
            this.modal.isLoading = false;
            this.modal.authUrl = '';
            this.modal.iframeUrl = '';
            if (!isCancelledError(e)) this.setModalError(e);
          }
        }
      };

      const login = async (name: string, domain?: string) => {
        await exec(async () => {
          // convert name to bunker url
          const bunkerUrl = await getBunkerUrl(name, this.params.optionsModal);

          // connect to bunker by url
          await this.authNostrService.authNip46('login', { name, bunkerUrl, domain, customRelays: this.customNip46Relays });
        });
      };

      const signup = async (name: string) => {
        await exec(async () => {
          // create acc on service and get bunker url
          const { bunkerUrl, sk } = await this.authNostrService.createAccount(name);

          // connect to bunker by url
          await this.authNostrService.authNip46('signup', { name, bunkerUrl, sk });
        });
      };

      const exportKeys = async () => {
        const modal = this.modal;
        if (!modal || modal.keyExportStatus === 'copying') return;
        if (this.keyExportProfileChanged || !this.isKeyExportProfileCurrent()) {
          modal.keyExportStatus = 'error';
          modal.keyExportErrorKey = 'errors.activeProfileChanged';
          modal.keyExportError = '';
          return;
        }
        modal.keyExportStatus = 'copying';
        modal.keyExportError = '';
        modal.keyExportErrorKey = undefined;
        try {
          const key = this.authNostrService.exportKeys();
          await navigator.clipboard.writeText(key);
          if (this.modal !== modal) return;
          if (this.keyExportProfileChanged || !this.isKeyExportProfileCurrent()) {
            modal.keyExportStatus = 'error';
            modal.keyExportErrorKey = 'errors.activeProfileChangedAfterCopy';
            modal.keyExportError = '';
            return;
          }
          modal.keyExportStatus = 'copied';
        } catch (err) {
          console.error('Failed to copy secret key:', err);
          if (this.modal === modal) {
            modal.keyExportStatus = 'error';
            modal.keyExportErrorKey = this.keyExportProfileChanged || !this.isKeyExportProfileCurrent() ? 'errors.activeProfileChanged' : 'errors.secretKeyCopyFailed';
            modal.keyExportError = '';
          }
        }
      };

      const importKeys = async (cs: ConnectionString) => {
        await exec(async () => {
          const { iframeUrl } = cs;
          cs.link = this.authNostrService.prepareImportUrl(cs.link);

          if (this.modal && iframeUrl) {
            // we pass the link down to iframe so it could open it
            this.modal.authUrl = cs.link;
            this.modal.iframeUrl = iframeUrl;
            // Don't set isLoading = false here, let exec handle it
            console.log('nostrconnect authUrl', this.modal.authUrl, this.modal.iframeUrl);
          }

          await this.authNostrService.importAndConnect(cs);
        });
      };

      const nostrConnect = async (cs?: ConnectionString) => {
        await exec(async () => {
          const { relay, domain, link, iframeUrl } = cs || {};
          console.log('nostrConnect', cs, relay, domain, link, iframeUrl);

          if (this.modal && iframeUrl) {
            // we pass the link down to iframe so it could open it
            this.modal.authUrl = link;
            this.modal.iframeUrl = iframeUrl;
            // Don't set isLoading = false here, let exec handle it
            console.log('nostrconnect authUrl', this.modal.authUrl, this.modal.iframeUrl);
          }

          // デフォルトのConnection Stringフロー（csなし）の場合、
          // コンポーネント側に独自のスピナーがあるのでisLoadingを解除してQRコードを表示させる
          if (!cs && this.modal) {
            this.modal.isLoading = false;
          }

          await this.authNostrService.nostrConnect(relay, { domain, link, iframeUrl, customRelays: this.customNip46Relays });
        });
      };

      const localSignup = async (name?: string) => {
        await exec(async () => {
          if (!name) throw new Error('Please enter some nickname');
          await this.authNostrService.localSignup(name);
        });
      };

      const signupNjump = async () => {
        await exec(async () => {
          const self = new URL(window.location.href);
          const name =
            self.hostname
              .toLocaleLowerCase()
              .replace(/^www\./i, '')
              .charAt(0)
              .toUpperCase() + self.hostname.slice(1);
          const relays = prepareSignupRelays(this.params.optionsModal.signupRelays);
          // const url = `https://start.njump.me/?an=${name}&at=popup&ac=${window.location.href}&s=${this.opt!.followNpubs || ''}&arr=${relays}&awr=${relays}`;
          // console.log('njump url', url);

          this.modal!.njumpIframe = `
          <html><body>
          <script src='https://start.njump.me/modal.js'></script>
          <script>
          new NstartModal({
            baseUrl: 'https://start.njump.me',
            // Required parameters
            an: '${name}',
            // Optional parameters
            s: [${this.opt!.followNpubs ? `'${this.opt!.followNpubs}'` : ''}],
            afb: false, // forceBunker
            asb: false, // skipBunker
            aan: false, // avoidNsec
            aac: true, // avoidNcryptsec
            ahc: true, // hide close button
            arr: ${JSON.stringify(relays)}, //readRelays
            awr: ${JSON.stringify(relays)}, //writeRelays
            // Callbacks
            onComplete: (result) => {
              console.log('Login token:', result.nostrLogin);
              window.parent.location.href='${window.location.href}#nostr-login='+result.nostrLogin;
            },
            onCancel: () => {
              window.parent.location.href='${window.location.href}#nostr-login=null';
            },
          }).open();
          </script>
          </body></html>
          `.replaceAll('&', '&amp;'); // needed?

          return new Promise((ok, err) => {
            const process = async (nsecOrBunker: string) => {
              // process the returned value
              console.log('nsecOrBunker', nsecOrBunker);
              if (nsecOrBunker.startsWith('nsec1')) {
                let decoded;
                try {
                  decoded = nip19.decode(nsecOrBunker);
                } catch (e) {
                  throw new Error('Bad nsec value');
                }
                if (decoded.type !== 'nsec') throw new Error('Bad bech32 type');
                await this.authNostrService.localSignup('', bytesToHex(decoded.data as Uint8Array));
                ok();
              } else if (nsecOrBunker.startsWith('bunker:')) {
                await this.authNostrService.authNip46('login', { name: '', bunkerUrl: nsecOrBunker });
                ok();
              } else if (nsecOrBunker === 'null') {
                err('Cancelled');
              } else {
                err('Unknown return value');
              }
            };

            const onOpen = async () => {
              if (window.location.hash.startsWith('#nostr-login=')) {
                const nsecOrBunker = window.location.hash.split('#nostr-login=')[1];

                // clear hash from history
                const url = new URL(window.location.toString());
                url.hash = '';
                window.history.replaceState({}, '', url.toString());

                process(nsecOrBunker);
              }
            };

            // // use random 'target' to make sure window.opener is
            // // accessible to the popup
            // window.open(url, '' + Date.now(), 'popup=true,width=600,height=950');
            window.addEventListener('hashchange', onOpen);
          });
        });
      };

      if (!this.modal) throw new Error('WTH?');

      this.modal.addEventListener('nlContinue', () => {
        if (this.modal) {
          this.modal.isLoading = true;
          this.emit('onAuthUrlClick', this.modal.authUrl);
        }
      });

      this.modal.addEventListener('nlLogin', (event: any) => {
        login(event.detail);
      });

      this.modal.addEventListener('nlRelaysChanged', async (event: any) => {
        this.customNip46Relays = event.detail;
        console.log('Custom Nip46 relays updated:', this.customNip46Relays);
        // Regenerate connection services with new relays
        if (this.modal) {
          const modal = this.modal;
          await this.authNostrService
            .getNostrConnectServices(this.customNip46Relays, apps => {
              modal.connectionStringServices = apps;
            })
            .then(([connectionString, connectionStringServices]) => {
              modal.connectionString = connectionString;
              modal.connectionStringServices = connectionStringServices;
            });
        }
      });

      this.modal.addEventListener('nlSignup', (event: any) => {
        signup(event.detail);
      });

      this.modal.addEventListener('nlLocalSignup', (event: any) => {
        localSignup(event.detail);
      });

      this.modal.addEventListener('nlLoginNsec', async (event: any) => {
        await exec(async () => {
          const nsecValue = event.detail as string;
          if (!nsecValue) throw new Error('Please enter your nsec');
          let decoded: { type: string; data: any };
          try {
            decoded = nip19.decode(nsecValue) as any;
          } catch (e) {
            throw new Error('Invalid nsec format');
          }
          if (decoded.type !== 'nsec') throw new Error('Invalid key type, expected nsec');
          await this.authNostrService.localSignup('', bytesToHex(decoded.data));
        });
      });

      this.modal.addEventListener('nlSignupNjump', (event: any) => {
        signupNjump();
      });

      this.modal.addEventListener('nlImportAccount', (event: any) => {
        importKeys(event.detail);
      });

      this.modal.addEventListener('nlExportKeys', (event: any) => {
        exportKeys();
      });

      this.modal.addEventListener('nlLogoutBanner', () => {
        this.emit('onLogoutBanner');
      });

      this.modal.addEventListener('nlNostrConnect', (event: any) => {
        nostrConnect(event.detail);
      });

      this.modal.addEventListener('nlNostrConnectDefault', () => {
        // dedup the calls
        if (!this.authNostrService.isAuthing()) nostrConnect();
      });

      this.modal.addEventListener('nlNostrConnectDefaultCancel', () => {
        console.log('nlNostrConnectDefaultCancel');
        this.authNostrService.cancelNostrConnect();
      });

      this.modal.addEventListener('nlSwitchAccount', (event: any) => {
        const eventInfo: Info = event.detail as Info;

        this.emit('onSwitchAccount', eventInfo);

        // wait a bit, if dialog closes before
        // switching finishes then launched promise rejects

        // FIXME this calls resetAuth which then prevents
        // endAuth from getting properly called. 300 is not
        // enough to init iframe, so there should be a
        // feedback from switchAccount here
        setTimeout(() => dialog.close(), 300);
      });

      this.modal.addEventListener('nlLoginRecentAccount', async (event: any) => {
        const userInfo: Info = event.detail as Info;

        if (userInfo.authMethod === 'readOnly') {
          this.authNostrService.setReadOnly(userInfo.pubkey);
          dialog.close();
        } else if (userInfo.authMethod === 'otp') {
          try {
            this.modal!.dispatchEvent(
              new CustomEvent('nlLoginOTPUser', {
                detail: userInfo.nip05 || userInfo.pubkey,
              }),
            );
          } catch (e) {
            console.error(e);
          }
        } else if (userInfo.authMethod === 'extension') {
          await this.extensionService.trySetExtensionForPubkey(userInfo.pubkey);
          dialog.close();
        } else {
          const input = userInfo.bunkerUrl || userInfo.nip05;
          if (!input) throw new Error('Bad connect info');
          login(input, userInfo.domain);
        }
      });

      this.modal.addEventListener('nlRemoveRecent', (event: any) => {
        localStorageRemoveRecent(event.detail as RecentType);
        this.emit('updateAccounts');
      });

      this.modal.addEventListener('nlRemoveAccount', async (event: Event) => {
        // 保存済みアカウントの完全削除。現在のセッションなら
        // extension の後始末も含めて index 側でログアウトしてから消す
        this.emit('onRemoveAccount', (event as CustomEvent<Info>).detail);
      });

      const nameToPubkey = async (nameNpub: string) => {
        let pubkey = '';
        if (nameNpub.includes('@')) {
          const { error, pubkey: nip05pubkey } = await checkNip05(nameNpub);
          if (nip05pubkey) pubkey = nip05pubkey;
          else throw new Error(error);
        } else if (nameNpub.startsWith('npub')) {
          const { type, data } = nip19.decode(nameNpub);
          if (type === 'npub') pubkey = data as string;
          else throw new Error('Bad npub');
        } else if (nameNpub.trim().length === 64) {
          pubkey = nameNpub.trim();
          nip19.npubEncode(pubkey); // check
        }
        return pubkey;
      };

      this.modal.addEventListener('nlLoginReadOnly', async (event: any) => {
        await exec(async () => {
          const nameNpub = event.detail;
          const pubkey = await nameToPubkey(nameNpub);
          this.authNostrService.setReadOnly(pubkey);
        });
      });

      this.modal.addEventListener('nlLoginExtension', async () => {
        if (!this.extensionService.hasExtension()) {
          this.setModalError(new Error('No extension'));
          return;
        }

        await exec(async () => {
          if (!this.modal) return;
          this.modal.isLoadingExtension = true;
          await this.extensionService.setExtension();
          this.modal.isLoadingExtension = false;
        });
      });

      this.modal.addEventListener('nlLoginOTPUser', async (event: any) => {
        await exec(
          async () => {
            if (!this.modal) return;

            const nameNpub = event.detail;
            const pubkey = await nameToPubkey(nameNpub);
            const url = this.opt!.otpRequestUrl! + (this.opt!.otpRequestUrl!.includes('?') ? '&' : '?') + 'pubkey=' + pubkey;
            const r = await fetch(url);
            if (r.status !== 200) {
              console.warn('nostr-login: bad otp reply', r);
              throw new Error('Failed to send DM');
            }

            // switch to 'enter code' mode
            this.modal.isOTP = true;

            // remember for code handler below
            otpPubkey = pubkey;

            // spinner off
            this.modal.isLoading = false;
          },
          { start: true },
        );
      });

      this.modal.addEventListener('nlLoginOTPCode', async (event: any) => {
        await exec(
          async () => {
            if (!this.modal) return;
            const code = event.detail;
            const url = this.opt!.otpReplyUrl! + (this.opt!.otpRequestUrl!.includes('?') ? '&' : '?') + 'pubkey=' + otpPubkey + '&code=' + code;
            const r = await fetch(url);
            if (r.status !== 200) {
              console.warn('nostr-login: bad otp reply', r);
              throw new Error('Invalid code');
            }

            const data = await r.text();
            this.authNostrService.setOTP(otpPubkey, data);

            this.modal.isOTP = false;
          },
          { end: true },
        );
      });

      this.modal.addEventListener('nlCheckSignup', async (event: any) => {
        const { available, taken, error } = await checkNip05(event.detail);
        if (this.modal) {
          if (!error && taken) {
            this.setModalError(new Error('Already taken'));
          } else if (error) {
            this.setModalError(error);
          } else {
            this.setModalError('');
          }

          this.modal.signupNameIsAvailable = available;
        }
      });

      this.modal.addEventListener('nlCheckLogin', async (event: any) => {
        const { available, taken, error } = await checkNip05(event.detail);
        if (this.modal) {
          if (available) {
            this.setModalError(new Error('Name not found'));
          } else if (error) {
            this.setModalError(error);
          } else {
            this.setModalError('');
          }
          this.modal.loginIsGood = taken;
        }
      });

      const cancel = () => {
        if (this.modal) {
          this.modal.isLoading = false;
        }

        // 認証フローが進行中の場合のみsignerをキャンセルする。
        // ログイン済みの状態でダイアログを開いて閉じただけの場合は
        // 既存のsignerを破壊してはいけない。
        if (this.authNostrService.isAuthing()) {
          this.authNostrService.cancelSignerInit();
        }

        dialog.close();
        err(new Error('Cancelled'));
      };
      this.modal.addEventListener('nlStopFetch', cancel);
      this.modal.addEventListener('nlCloseModal', cancel);

      this.modal.addEventListener('nlChangeDarkMode', (event: any) => {
        setDarkMode(event.detail);
        document.dispatchEvent(new CustomEvent('nlDarkMode', { detail: event.detail }));
      });

      this.on('onIframeAuthUrlCallEnd', () => {
        dialog.close();
        this.modal = null;
        ok();
      });

      dialog.showModal();
    });

    return this.launcherPromise;
  }

  public async showIframeUrl(url: string) {
    // make sure we consume the previous promise,
    // otherwise launch will start await-ing
    // before modal is created and setting iframeUrl will fail
    await this.waitReady();

    this.launch({
      startScreen: 'iframe' as StartScreens,
    }).catch(() => console.log('closed auth iframe'));

    this.modal!.authUrl = url;
  }

  public connectModals(defaultOpt: NostrLoginOptions) {
    const initialModals = async (opt: NostrLoginOptions) => {
      await this.launch(opt);
    };

    const nlElements = document.getElementsByTagName('nl-button');

    for (let i = 0; i < nlElements.length; i++) {
      const button = nlElements[i] as HTMLElement & { locale?: string; messages?: LocaleMessageOverrides };
      if (button.locale === undefined) button.locale = defaultOpt.locale || 'en';
      if (button.messages === undefined) button.messages = defaultOpt.messages;

      const theme = nlElements[i].getAttribute('nl-theme');
      const startScreen = nlElements[i].getAttribute('start-screen');

      const elementOpt = {
        ...defaultOpt,
      };
      if (theme) elementOpt.theme = theme;

      switch (startScreen as StartScreens) {
        case 'login':
        case 'login-bunker-url':
        case 'login-read-only':
        case 'signup':
        case 'switch-account':
        case 'welcome':
          elementOpt.startScreen = startScreen as StartScreens;
      }

      nlElements[i].addEventListener('click', function () {
        initialModals(elementOpt);
      });
    }
  }

  public onAuthUrl(url: string) {
    if (this.modal) {
      this.modal.authUrl = url;
      this.modal.isLoading = false;
    }
  }

  public onIframeUrl(url: string) {
    if (this.modal) {
      console.log('modal iframe url', url);
      this.modal.iframeUrl = url;
    }
  }

  public onCallEnd() {
    if (this.modal && this.modal.authUrl && this.params.userInfo?.iframeUrl) {
      this.emit('onIframeAuthUrlCallEnd');
    }
  }

  private isKeyExportProfileCurrent() {
    const current = this.params.userInfo;
    const profile = this.keyExportProfile;
    if (!profile) return !current;
    return Boolean(current && current.pubkey === profile.pubkey && current.authMethod === profile.authMethod && current.sk === profile.sk);
  }

  public onUserInfo() {
    if (!this.modal || this.isKeyExportProfileCurrent()) return;
    this.keyExportProfileChanged = true;
    if (this.modal.keyExportStatus && this.modal.keyExportStatus !== 'idle') {
      this.modal.keyExportStatus = 'error';
      this.modal.keyExportErrorKey = 'errors.activeProfileChanged';
      this.modal.keyExportError = '';
    }
  }

  public onUpdateAccounts(accounts: Info[], recents: RecentType[]) {
    this.accounts = accounts;
    this.recents = recents;
    if (!this.modal) return;
    this.modal.accounts = accounts;
    this.modal.recents = recents;
  }

  public onDarkMode(dark: boolean) {
    if (this.modal) this.modal.darkMode = dark;
  }
}

export default ModalManager;
