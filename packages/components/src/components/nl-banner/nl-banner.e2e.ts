import { newE2EPage } from '@stencil/core/testing';

describe('account banner animation', () => {
  it('expands horizontally before revealing the menu vertically', async () => {
    const page = await newE2EPage({ html: '<nl-banner locale="ja"></nl-banner>' });
    await page.$eval('nl-banner', (banner: HTMLNlBannerElement) => {
      banner.userInfo = { pubkey: 'test-key', name: 'mono', authMethod: 'extension' };
    });
    await page.waitForChanges();

    const stages = await page.evaluate(async () => {
      const banner = document.querySelector('nl-banner');
      const frame = banner.shadowRoot.querySelector<HTMLElement>('.nl-banner-frame');
      const menu = frame.querySelector<HTMLElement>('.nl-banner-menu');
      const content = menu.firstElementChild;
      const sample = () => ({
        width: frame.getBoundingClientRect().width,
        height: frame.getBoundingClientRect().height,
        visibility: getComputedStyle(menu).visibility,
        overflow: getComputedStyle(content).overflow,
      });

      const closed = sample();
      banner.isOpen = true;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

      const animations = frame.getAnimations({ subtree: true });
      animations.forEach(animation => animation.pause());
      const at = (time: number) => {
        animations.forEach(animation => (animation.currentTime = time));
        return sample();
      };
      const horizontal = at(150);
      const vertical = at(450);
      const open = at(650);

      banner.isOpen = false;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const closingAnimations = frame.getAnimations({ subtree: true });
      closingAnimations.forEach(animation => animation.pause());
      const closingAt = (time: number) => {
        closingAnimations.forEach(animation => (animation.currentTime = time));
        return sample();
      };
      return { closed, horizontal, vertical, open, closingVertical: closingAt(150), closingHorizontal: closingAt(450), closedAgain: closingAt(650) };
    });

    expect(stages.closed.height).toBe(48);
    expect(stages.closed.visibility).toBe('hidden');
    expect(stages.horizontal.width).toBeGreaterThan(stages.closed.width);
    expect(stages.horizontal.width).toBeLessThan(stages.open.width);
    expect(stages.horizontal.height).toBe(stages.closed.height);
    expect(stages.horizontal.visibility).toBe('hidden');
    expect(stages.vertical.width).toBe(stages.open.width);
    expect(stages.vertical.height).toBeGreaterThan(stages.horizontal.height);
    expect(stages.vertical.height).toBeLessThan(stages.open.height);
    expect(stages.vertical.visibility).toBe('visible');
    expect(stages.vertical.overflow).toBe('hidden');
    expect(stages.open.overflow).toBe('visible');
    expect(stages.closingVertical.width).toBe(stages.open.width);
    expect(stages.closingVertical.height).toBeGreaterThan(stages.closed.height);
    expect(stages.closingVertical.height).toBeLessThan(stages.open.height);
    expect(stages.closingHorizontal.width).toBeLessThan(stages.open.width);
    expect(stages.closingHorizontal.height).toBe(stages.closed.height);
    expect(stages.closingHorizontal.visibility).toBe('hidden');
    expect(stages.closedAgain.width).toBe(stages.closed.width);
    await page.close();
  });

  it('opens immediately with reduced motion and leaves the account dropdown unclipped', async () => {
    const page = await newE2EPage({ html: '<nl-banner></nl-banner>' });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.$eval('nl-banner', (banner: HTMLNlBannerElement) => {
      banner.userInfo = { pubkey: 'test-key', name: 'mono', authMethod: 'extension' };
      banner.isOpen = true;
    });
    await page.waitForChanges();

    const open = await page.evaluate(() => {
      const frame = document.querySelector('nl-banner').shadowRoot.querySelector<HTMLElement>('.nl-banner-frame');
      const menu = frame.querySelector<HTMLElement>('.nl-banner-menu');
      return {
        width: frame.getBoundingClientRect().width,
        visibility: getComputedStyle(menu).visibility,
        overflow: getComputedStyle(menu.firstElementChild).overflow,
      };
    });
    expect(open.width).toBe(208);
    expect(open.visibility).toBe('visible');
    expect(open.overflow).toBe('visible');

    await page.evaluate(() => document.querySelector('nl-banner').shadowRoot.querySelector<HTMLButtonElement>('nl-change-account button').click());
    await page.waitForChanges();
    const dropdownDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('nl-banner').shadowRoot.querySelector('nl-change-account ul')).display);
    expect(dropdownDisplay).toBe('flex');
    await page.close();
  });
});
