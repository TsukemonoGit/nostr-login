import { newSpecPage } from '@stencil/core/testing';
import { CURRENT_MODULE } from '@/types';

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => {} },
});

const { state } = require('../../store') as typeof import('../../store');
const { NlAuth } = require('./nl-auth') as typeof import('./nl-auth');

describe('authentication error reset', () => {
  afterEach(() => {
    state.error = '';
    state.errorKey = '';
    state.path = [CURRENT_MODULE.WELCOME];
  });

  it('allows the same error key to be reported again after navigating back', async () => {
    const page = await newSpecPage({ components: [NlAuth], html: '<nl-auth></nl-auth>' });
    page.root.errorKey = 'errors.invalidSecretKey';
    page.root.error = 'Invalid secret key';
    await page.waitForChanges();
    expect(state.errorKey).toBe('errors.invalidSecretKey');

    page.rootInstance.handleClickToBack();
    await page.waitForChanges();
    expect(page.root.errorKey).toBeUndefined();
    expect(page.root.error).toBe('');
    expect(state.errorKey).toBe('');

    page.root.errorKey = 'errors.invalidSecretKey';
    await page.waitForChanges();
    expect(state.errorKey).toBe('errors.invalidSecretKey');
  });
});
