import { newSpecPage } from '@stencil/core/testing';
import { ButtonBase } from '../button-base/button-base';

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null },
});
const { NlImportFlow } = require('./nl-import-flow') as typeof import('./nl-import-flow');

describe('local key export', () => {
  it('shows success or failure only when the copy result is reported', async () => {
    const page = await newSpecPage({ components: [NlImportFlow, ButtonBase], html: '<nl-import-flow></nl-import-flow>' });
    const button = (title: string) => Array.from(page.root.querySelectorAll('button-base')).find(el => el.titleBtn === title);
    button('Export keys').click();
    await page.waitForChanges();

    const copy = jest.fn();
    page.root.addEventListener('nlExportKeys', copy);
    button('Copy secret key').click();
    await page.waitForChanges();
    expect(copy).toHaveBeenCalledTimes(1);
    expect(page.root.textContent).not.toContain('Copied!');

    page.root.keyExportStatus = 'copying';
    await page.waitForChanges();
    expect(button('Copying...').disabled).toBe(true);

    page.root.keyExportStatus = 'error';
    page.root.keyExportError = 'Clipboard access denied';
    await page.waitForChanges();
    expect(page.root.querySelector('[role="alert"]').textContent).toBe('Clipboard access denied');
    expect(page.root.textContent).not.toContain('Copied!');

    page.root.keyExportStatus = 'copied';
    await page.waitForChanges();
    expect(button('Copied!')).toBeDefined();
    expect(page.root.querySelector('[role="status"]').textContent).toContain('Save it somewhere safe');
    button('Back').click();
    await page.waitForChanges();
    expect(button('Export keys')).toBeDefined();
  });
});
