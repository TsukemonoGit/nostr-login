const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const bundle = fs.readFileSync(path.join(__dirname, '..', '..', 'auth', 'dist', 'index.esm.js'));
const server = http.createServer((request, response) => {
  if (request.url === '/bundle.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' });
    response.end(bundle);
  } else {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(
      '<!doctype html><script type="module">import { NostrLoginInitializer } from "/bundle.js"; window.app = new NostrLoginInitializer(); await window.app.init({}); window.ready = true;</script>',
    );
  }
});

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => {
      if (request.url().startsWith(`http://127.0.0.1:${server.address().port}/`)) request.continue();
      else request.abort();
    });
    await page.evaluateOnNewDocument(() => {
      window.WebSocket = class {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSING = 2;
        static CLOSED = 3;
        readyState = 0;
        addEventListener() {}
        removeEventListener() {}
        close() {
          this.readyState = 3;
        }
        send() {}
      };
      window.copyMode = 'fail';
      window.open = () => null;
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText(value) {
            window.copiedKey = value;
            if (window.copyMode === 'fail') return Promise.reject(new Error('clipboard denied'));
            if (window.copyMode === 'pending') {
              return new Promise(resolve => {
                window.finishCopy = resolve;
              });
            }
            return Promise.resolve();
          },
        },
      });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction('window.ready === true');
    await page.evaluate(() => {
      const services = [{ name: 'Test signer', domain: 'example.test', link: 'https://example.test/', canImport: true }];
      window.app.authNostrService.getNostrConnectServices = async (_relays, onUpdate) => {
        onUpdate(services);
        return ['', services];
      };
      window.signerAttempts = 0;
      window.app.authNostrService.initSigner = async () => {
        window.signerAttempts++;
        throw new Error('Simulated connection timeout');
      };
    });
    // Public test fixture; never use this key for a real profile.
    await page.evaluate(() =>
      window.app.setAuth({
        type: 'login',
        method: 'local',
        pubkey: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
        localNsec: '0'.repeat(63) + '1',
      }),
    );

    const clickBanner = async title =>
      page.evaluate(title => {
        const banner = document.querySelector('nl-banner').shadowRoot;
        const button = [...banner.querySelectorAll('button-base')].find(el => el.titleBtn === title);
        if (!button) throw new Error(`Missing banner button: ${title}`);
        button.click();
      }, title);
    const clickModal = async title =>
      page.evaluate(title => {
        const modal = document.querySelector('nl-auth').shadowRoot;
        const button = [...modal.querySelectorAll('button-base')].find(el => el.titleBtn === title);
        if (!button) throw new Error(`Missing modal button: ${title}`);
        button.click();
      }, title);
    const waitForButton = async title =>
      page.waitForFunction(
        title => {
          const root = document.querySelector('nl-auth')?.shadowRoot;
          return root && [...root.querySelectorAll('button-base')].some(el => el.titleBtn === title);
        },
        {},
        title,
      );
    let importAttempts = 0;
    const failImport = async () => {
      await waitForButton('Import to key store');
      await clickModal('Import to key store');
      await waitForButton('Start importing');
      await page.$eval('nl-auth', modal => {
        modal.error = '';
      });
      await clickModal('Start importing');
      await page.waitForFunction(attempts => window.signerAttempts === attempts, {}, ++importAttempts);
      await page.waitForFunction(() => document.querySelector('nl-auth')?.error?.includes('Simulated connection timeout'));
      await clickModal('Back');
      await waitForButton('Export keys');
    };

    await page.waitForFunction(() => document.querySelector('nl-banner')?.shadowRoot?.querySelector('div.block > div'));
    await page.evaluate(() => document.querySelector('nl-banner').shadowRoot.querySelector('div.block > div').click());
    await page.waitForFunction(() => [...document.querySelector('nl-banner').shadowRoot.querySelectorAll('button-base')].some(el => el.titleBtn === 'Back up keys'));
    await clickBanner('Back up keys');
    await failImport();
    await clickModal('Export keys');
    await waitForButton('Copy secret key');

    await page.evaluate(() => {
      window.copyMode = 'success';
    });
    await clickModal('Copy secret key');
    await page.waitForFunction(() => ['copied', 'error'].includes(document.querySelector('nl-auth')?.keyExportStatus));
    assert.equal(await page.$eval('nl-auth', el => el.keyExportStatus), 'copied');
    await waitForButton('Copied!');
    assert.equal(await page.evaluate(() => window.copiedKey), 'nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqsmhltgl');

    await page.evaluate(() => {
      window.copyMode = 'pending';
    });
    await clickModal('Copied!');
    await page.waitForFunction(() => document.querySelector('nl-auth')?.keyExportStatus === 'copying');
    await clickModal('Back');
    await failImport();
    await page.evaluate(() => window.finishCopy());
    await page.waitForFunction(() => ['copied', 'error'].includes(document.querySelector('nl-auth')?.keyExportStatus));
    assert.equal(await page.$eval('nl-auth', el => el.keyExportStatus), 'copied');
    await clickModal('Export keys');
    await waitForButton('Copied!');

    await page.evaluate(() => {
      window.copyMode = 'fail';
    });
    await clickModal('Copied!');
    await page.waitForFunction(() => document.querySelector('nl-auth')?.keyExportStatus === 'error');
    await page.waitForFunction(() => document.querySelector('nl-auth')?.shadowRoot?.querySelector('[role="alert"]'));
    assert.match(await page.$eval('nl-auth', el => el.shadowRoot.querySelector('[role="alert"]').textContent), /Could not copy/);
    assert.equal(await page.$eval('nl-auth', el => el.shadowRoot.textContent.includes('Copied!')), false);

    await page.evaluate(() => {
      window.copyMode = 'success';
    });
    await clickModal('Copy secret key');
    await waitForButton('Copied!');
    assert.equal(await page.evaluate(() => window.copiedKey), 'nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqsmhltgl');

    await page.evaluate(async () => {
      window.copiedKey = null;
      await window.app.setAuth({
        type: 'login',
        method: 'local',
        pubkey: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
        localNsec: '0'.repeat(63) + '2',
      });
    });
    await page.waitForFunction(() => document.querySelector('nl-auth')?.keyExportStatus === 'error');
    await waitForButton('Copy secret key');
    await clickModal('Copy secret key');
    assert.equal(await page.evaluate(() => window.copiedKey), null);
    await page.evaluate(() =>
      window.app.setAuth({
        type: 'login',
        method: 'local',
        pubkey: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
        localNsec: '0'.repeat(63) + '1',
      }),
    );

    await page.evaluate(() => document.querySelector('nl-auth').dispatchEvent(new CustomEvent('nlCloseModal', { bubbles: true, composed: true })));
    await page.waitForFunction(() => !document.querySelector('nl-auth'));
    await page.evaluate(() => {
      localStorage.setItem('backupKey', 'true');
      document.querySelector('nl-banner').shadowRoot.querySelector('div.block > div').click();
    });
    await clickBanner('Log out');
    await waitForButton('Log out and delete keys');
    await clickModal('Back up keys');
    await waitForButton('Export keys');
    await clickModal('Export keys');
    await waitForButton('Copy secret key');
    await page.evaluate(() => {
      window.copyMode = 'pending';
    });
    await clickModal('Copy secret key');
    await page.waitForFunction(() => document.querySelector('nl-auth')?.keyExportStatus === 'copying');
    await page.evaluate(async () => {
      await window.app.setAuth({ type: 'login', method: 'readOnly', pubkey: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798' });
      await window.app.setAuth({
        type: 'login',
        method: 'local',
        pubkey: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
        localNsec: '0'.repeat(63) + '1',
      });
      window.finishCopy();
    });
    await page.waitForFunction(() => document.querySelector('nl-auth')?.keyExportStatus === 'error');
    await page.waitForFunction(() => document.querySelector('nl-auth')?.keyExportErrorKey === 'errors.activeProfileChangedAfterCopy');
    console.log('PASS: failed migration, copy results, key changes, logout confirmation, account-switch race');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch(error => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
