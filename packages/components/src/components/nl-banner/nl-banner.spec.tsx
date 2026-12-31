import { newSpecPage } from '@stencil/core/testing';
import { NlBanner } from './nl-banner';
import { ButtonBase } from '../button-base/button-base';

describe('account banner backup', () => {
  it('offers backup for a local profile and still confirms logout after an earlier copy', async () => {
    const page = await newSpecPage({ components: [NlBanner, ButtonBase], html: '<nl-banner></nl-banner>' });
    page.root.userInfo = { pubkey: 'local-key', authMethod: 'local' };
    page.root.isOpen = true;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: jest.fn(() => 'true'), removeItem: jest.fn() },
    });
    await page.waitForChanges();

    const backup = jest.fn();
    const logout = jest.fn();
    page.root.addEventListener('nlImportModal', backup);
    page.root.addEventListener('nlConfirmLogout', logout);
    const buttons = Array.from(page.root.shadowRoot.querySelectorAll('button-base'));
    const backupButton = buttons.find(button => button.titleBtn === 'Back up keys');
    const logoutButton = buttons.find(button => button.titleBtn === 'Log out');
    expect(backupButton).toBeDefined();
    backupButton.click();
    logoutButton.click();
    expect(backup).toHaveBeenCalledTimes(1);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('does not offer local key backup for an external signer', async () => {
    const page = await newSpecPage({ components: [NlBanner, ButtonBase], html: '<nl-banner></nl-banner>' });
    page.root.userInfo = { pubkey: 'external-key', authMethod: 'connect' };
    page.root.isOpen = true;
    await page.waitForChanges();
    expect(Array.from(page.root.shadowRoot.querySelectorAll('button-base')).some(button => button.titleBtn === 'Back up keys')).toBe(false);
  });
});
