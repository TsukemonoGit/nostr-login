import { newSpecPage } from '@stencil/core/testing';

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => {} },
});

const { NlSigninBunkerUrl } = require('./nl-signin-bunker-url') as typeof import('./nl-signin-bunker-url');

describe('bunker URL QR scanner', () => {
  it('renders the translated scanner error when only the message key is set', async () => {
    const page = await newSpecPage({
      components: [NlSigninBunkerUrl],
      html: '<nl-signin-bunker-url></nl-signin-bunker-url>',
    });

    page.rootInstance.scanErrorKey = 'errors.cameraAccessFailed';
    await page.waitForChanges();

    expect(page.root.textContent).toContain('Failed to access the camera.');
  });
});
