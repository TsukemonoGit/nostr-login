import { Nostr, NostrParams } from './';
import { EventEmitter } from 'tseep';

/** window.nostr (NIP-07) の型安全なアクセサ */
const win = window as Record<string, any>;

class NostrExtensionService extends EventEmitter {
  private params: NostrParams;
  private nostrExtension: any | undefined;
  private nostr?: Nostr;

  constructor(params: NostrParams) {
    super();
    this.params = params;
  }

  public startCheckingExtension(nostr: Nostr) {
    this.nostr = nostr;
    if (this.checkExtension(nostr)) return;

    // watch out for extension trying to overwrite us
    const to = setInterval(() => {
      if (this.checkExtension(nostr)) clearTimeout(to);
    }, 100);
  }

  private checkExtension(nostr: Nostr) {
    if (!this.nostrExtension && win.nostr && win.nostr !== nostr) {
      this.initExtension(nostr);
      return true;
    }
    return false;
  }

  private async initExtension(nostr: Nostr, lastTry?: boolean) {
    this.nostrExtension = win.nostr;
    win.nostr = nostr;
    // we're signed in with extesions? well execute that
    if (this.params.userInfo?.authMethod === 'extension') {
      await this.trySetExtensionForPubkey(this.params.userInfo.pubkey);
    }

    // schedule another check
    if (!lastTry) {
      setTimeout(() => {
        // NOTE: we can't know if user has >1 extension and thus
        // if the current one we detected is the actual 'last one'
        // that will set the window.nostr. So the simplest
        // solution is to wait a bit more, hoping that if one
        // extension started then the rest are likely to start soon,
        // and then just capture the most recent one

        if (win.nostr !== nostr && this.nostrExtension !== win.nostr) {
          this.initExtension(nostr, true);
        }
      }, 300);
    }

    // in the worst case of app saving the nostrExtension reference
    // it will be calling it directly, not a big deal
  }

  private async setExtensionReadPubkey(expectedPubkey?: string) {
    // 拡張機能によっては応答の受信に window.nostr を参照するので、呼び出し前に差し替える
    win.nostr = this.nostrExtension;
    let pubkey: string;
    try {
      pubkey = await win.nostr.getPublicKey();
    } catch (e) {
      if (this.params.userInfo?.authMethod !== 'extension') this.unsetExtension(this.nostr!);
      throw e;
    }
    if (expectedPubkey && expectedPubkey !== pubkey) {
      this.emit('extensionLogout');
    } else {
      this.emit('extensionLogin', pubkey);
    }
  }

  public async trySetExtensionForPubkey(expectedPubkey: string) {
    if (this.nostrExtension) {
      return this.setExtensionReadPubkey(expectedPubkey);
    }
  }

  public async setExtension() {
    return this.setExtensionReadPubkey();
  }

  public unsetExtension(nostr: Nostr) {
    if (win.nostr === this.nostrExtension) {
      win.nostr = nostr;
    }
  }

  public getExtension() {
    return this.nostrExtension;
  }

  public hasExtension() {
    return !!this.nostrExtension;
  }
}

export default NostrExtensionService;
