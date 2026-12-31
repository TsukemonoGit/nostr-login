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
      const captureTransitions = (isOpen: boolean) =>
        new Promise<Animation[]>((resolve, reject) => {
          const observer = new MutationObserver(() => {
            if (frame.classList.contains('isOpen') !== isOpen) return;
            clearTimeout(timeout);
            observer.disconnect();
            const active = frame.getAnimations({ subtree: true });
            active.forEach(animation => animation.pause());
            resolve(active);
          });
          const timeout = setTimeout(() => {
            observer.disconnect();
            reject(new Error(`Banner did not ${isOpen ? 'open' : 'close'}`));
          }, 5000);
          observer.observe(frame, { attributes: true, attributeFilter: ['class'] });
          banner.isOpen = isOpen;
        });
      const animations = await captureTransitions(true);
      if (
        !animations.some(
          animation =>
            animation instanceof CSSTransition && animation.transitionProperty === 'width' && animation.effect instanceof KeyframeEffect && animation.effect.target === frame,
        )
      ) {
        throw new Error('Banner width transition did not start');
      }
      const at = (time: number) => {
        animations.forEach(animation => (animation.currentTime = time));
        return sample();
      };
      const horizontal = at(75);
      const vertical = at(225);
      const open = at(300);

      const closingAnimations = await captureTransitions(false);
      if (
        !closingAnimations.some(
          animation =>
            animation instanceof CSSTransition && animation.transitionProperty === 'width' && animation.effect instanceof KeyframeEffect && animation.effect.target === frame,
        )
      ) {
        throw new Error('Banner width transition did not start closing');
      }
      const closingAt = (time: number) => {
        closingAnimations.forEach(animation => (animation.currentTime = time));
        return sample();
      };
      return { closed, horizontal, vertical, open, closingVertical: closingAt(75), closingHorizontal: closingAt(225), closedAgain: closingAt(300) };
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

  it.each([
    { motion: 'normal', reducedMotion: false },
    { motion: 'reduced', reducedMotion: true },
  ])('allows selecting an account outside the banner with $motion motion', async ({ reducedMotion }) => {
    const page = await newE2EPage({ html: '<nl-banner></nl-banner>' });
    await page.setViewport({ width: 800, height: 900 });
    if (reducedMotion) {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    }
    await page.waitForChanges();
    await page.$eval('nl-banner', (banner: HTMLNlBannerElement) => {
      banner.userInfo = { pubkey: 'test-key', name: 'mono', authMethod: 'extension' };
      banner.accounts = [
        { pubkey: 'test-key', name: 'mono', authMethod: 'extension' },
        { pubkey: 'first-key', name: 'First', authMethod: 'extension' },
        { pubkey: 'second-key', name: 'Second', authMethod: 'extension' },
        { pubkey: 'third-key', name: 'Third', authMethod: 'extension' },
      ];
      banner.isOpen = true;
    });
    await page.waitForChanges();

    if (reducedMotion) {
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
    }

    await page.waitForFunction(() => {
      const frame = document.querySelector('nl-banner').shadowRoot.querySelector<HTMLElement>('.nl-banner-frame');
      const menu = frame.querySelector<HTMLElement>('.nl-banner-menu');
      return (
        frame.classList.contains('isOpen') &&
        frame.getBoundingClientRect().width === 208 &&
        menu.getBoundingClientRect().height > 0 &&
        frame
          .getAnimations({ subtree: true })
          .filter(animation => animation.effect instanceof KeyframeEffect && [frame, menu, menu.firstElementChild].includes(animation.effect.target))
          .every(animation => animation.playState === 'finished')
      );
    });

    const switchAccount = await page.spyOnEvent('nlSwitchAccount');
    const button = await page.evaluate(() => {
      const rect = document.querySelector('nl-banner').shadowRoot.querySelector('nl-change-account button').getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await page.mouse.click(button.x, button.y);
    await page.waitForChanges();

    const target = await page.evaluate(() => {
      const root = document.querySelector('nl-banner').shadowRoot;
      const frame = root.querySelector('.nl-banner-frame');
      const items = root.querySelectorAll('nl-change-account ul > li.nl-select-option');
      const item = items[2];
      const rect = item.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      let visible = true;
      for (let element: Element = item; element; element = element.parentElement) {
        const style = getComputedStyle(element);
        visible &&= style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0;
      }
      return {
        count: items.length,
        top: rect.top,
        bottom: rect.bottom,
        frameBottom: frame.getBoundingClientRect().bottom,
        viewportBottom: window.innerHeight,
        visible,
        hit: item.contains(root.elementFromPoint(x, y)),
        x,
        y,
      };
    });
    expect(target.count).toBe(3);
    expect(target.top).toBeGreaterThan(target.frameBottom);
    expect(target.bottom).toBeLessThan(target.viewportBottom);
    expect(target.visible).toBe(true);
    expect(target.hit).toBe(true);

    await page.mouse.click(target.x, target.y);
    await page.waitForChanges();
    expect(switchAccount.length).toBe(1);
    expect(switchAccount.lastEvent.detail).toEqual({ pubkey: 'third-key', name: 'Third', authMethod: 'extension' });
    await page.close();
  });
});
