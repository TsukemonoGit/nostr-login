const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const puppeteer = require('puppeteer');

const bundles = {
  '/bundle.js': fs.readFileSync(path.join(__dirname, '..', '..', 'auth', 'dist', 'index.esm.js')),
  '/unpkg.js': fs.readFileSync(path.join(__dirname, '..', '..', 'auth', 'dist', 'unpkg.js')),
};
const server = http.createServer((request, response) => {
  if (request.url === '/bundle.js' || request.url === '/unpkg.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' });
    response.end(bundles[request.url]);
  } else if (request.url === '/esm') {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><script type="module">import "/bundle.js"; window.bundleReady = true;</script>');
  } else if (request.url === '/iife') {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><script src="/unpkg.js" data-no-banner="true"></script><script>window.bundleReady = true;</script>');
  } else {
    response.writeHead(404);
    response.end();
  }
});

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await puppeteer.launch({ headless: true });
    for (const format of ['esm', 'iife']) {
      const page = await browser.newPage();
      await page.setViewport({ width: 800, height: 900 });
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
      const origin = `http://127.0.0.1:${server.address().port}`;
      await page.setRequestInterception(true);
      page.on('request', request => (request.url().startsWith(`${origin}/`) ? request.continue() : request.abort()));
      await page.evaluateOnNewDocument(() => {
        window.WebSocket = class {
          static CONNECTING = 0;
          static OPEN = 1;
          static CLOSING = 2;
          static CLOSED = 3;
          readyState = 0;
          addEventListener() {}
          removeEventListener() {}
          close() {}
          send() {}
        };
      });
      await page.goto(`${origin}/${format}`);
      await page.waitForFunction(() => window.bundleReady && customElements.get('nl-banner'));

      await page.evaluate(() => {
        const banner = document.createElement('nl-banner');
        banner.id = 'test-banner';
        banner.locale = 'ja';
        banner.userInfo = { pubkey: 'current', name: 'Current', authMethod: 'extension' };
        document.body.appendChild(banner);
      });
      await page.waitForFunction(() => document.querySelector('#test-banner')?.shadowRoot?.querySelector('nl-change-account'));
      await page.evaluate(() => {
        const banner = document.querySelector('#test-banner');
        banner.accounts = [
          { pubkey: 'current', name: 'Current', authMethod: 'extension' },
          { pubkey: 'first', name: 'First', authMethod: 'extension' },
          { pubkey: 'second', name: 'Second', authMethod: 'extension' },
          { pubkey: 'third', name: 'Third', authMethod: 'extension' },
        ];
        banner.addEventListener('nlSwitchAccount', event => (window.selectedAccount = event.detail));
      });

      const stages = await page.evaluate(async () => {
        const banner = document.querySelector('#test-banner');
        const frame = banner.shadowRoot.querySelector('.nl-banner-frame');
        const menu = frame.querySelector('.nl-banner-menu');
        const sample = () => ({
          width: frame.getBoundingClientRect().width,
          height: frame.getBoundingClientRect().height,
          visibility: getComputedStyle(menu).visibility,
          overflow: getComputedStyle(menu.firstElementChild).overflow,
        });

        const closed = sample();
        const animations = await new Promise((resolve, reject) => {
          const observer = new MutationObserver(() => {
            if (!frame.classList.contains('isOpen')) return;
            clearTimeout(timeout);
            observer.disconnect();
            const active = frame.getAnimations({ subtree: true });
            active.forEach(animation => animation.pause());
            resolve(active);
          });
          const timeout = setTimeout(() => {
            observer.disconnect();
            reject(new Error('Banner did not open'));
          }, 5000);
          observer.observe(frame, { attributes: true, attributeFilter: ['class'] });
          frame.querySelector('div.block > div').click();
        });
        if (!animations.some(animation => animation instanceof CSSTransition && animation.transitionProperty === 'width' && animation.effect.target === frame)) {
          throw new Error('Banner width transition did not start');
        }
        const at = time => {
          animations.forEach(animation => (animation.currentTime = time));
          return sample();
        };
        return { closed, horizontal: at(75), vertical: at(225), open: at(300) };
      });

      assert.equal(stages.closed.width, 48);
      assert.equal(stages.closed.height, 48);
      assert.equal(stages.closed.visibility, 'hidden');
      assert.ok(stages.horizontal.width > stages.closed.width && stages.horizontal.width < stages.open.width, `${format}: ${JSON.stringify(stages)}`);
      assert.equal(stages.horizontal.height, stages.closed.height);
      assert.equal(stages.horizontal.visibility, 'hidden');
      assert.equal(stages.vertical.width, stages.open.width);
      assert.ok(stages.vertical.height > stages.closed.height && stages.vertical.height < stages.open.height);
      assert.equal(stages.open.overflow, 'visible');

      const button = await page.evaluate(() => {
        const rect = document.querySelector('#test-banner').shadowRoot.querySelector('nl-change-account button').getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      await page.mouse.click(button.x, button.y);
      await page.waitForFunction(() => {
        const root = document.querySelector('#test-banner').shadowRoot;
        const list = root.querySelector('nl-change-account ul');
        return getComputedStyle(list).display === 'flex' && list.querySelectorAll('li.nl-select-option').length === 3;
      });

      const target = await page.evaluate(() => {
        const root = document.querySelector('#test-banner').shadowRoot;
        const frame = root.querySelector('.nl-banner-frame');
        const item = root.querySelectorAll('nl-change-account ul > li.nl-select-option')[2];
        const rect = item.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        return {
          x,
          y,
          top: rect.top,
          bottom: rect.bottom,
          frameBottom: frame.getBoundingClientRect().bottom,
          viewportBottom: window.innerHeight,
          hit: item.contains(root.elementFromPoint(x, y)),
        };
      });
      assert.ok(target.top > target.frameBottom && target.bottom < target.viewportBottom, JSON.stringify(target));
      assert.equal(target.hit, true);
      await page.mouse.click(target.x, target.y);
      await page.waitForFunction(() => window.selectedAccount);
      assert.deepEqual(await page.evaluate(() => window.selectedAccount), { pubkey: 'third', name: 'Third', authMethod: 'extension' });
      console.log(`Production ${format} banner animation and account selection passed.`);
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
