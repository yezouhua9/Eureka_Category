import { spawn } from 'node:child_process';
import fs from 'node:fs';

const chrome =
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9333;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        this.pending.get(message.id)(message);
        this.pending.delete(message.id);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve) => this.pending.set(id, resolve));
  }
}

const child = spawn(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  `--remote-debugging-port=${port}`,
  '--window-size=390,844',
  'http://127.0.0.1:4173/',
], { stdio: 'ignore' });

try {
  let tabs = [];
  for (let i = 0; i < 80; i += 1) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      if (tabs[0]?.webSocketDebuggerUrl) break;
    } catch {
      // Keep polling.
    }
    await sleep(250);
  }

  const pageTab = tabs.find((tab) => tab.type === 'page' && tab.webSocketDebuggerUrl);
  if (!pageTab?.webSocketDebuggerUrl) throw new Error('Chrome DevTools endpoint unavailable.');
  const ws = new WebSocket(pageTab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.navigate', { url: 'http://127.0.0.1:4173/' });
  await sleep(1200);
  const result = await cdp.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const wait = (test, limit = 30000) => new Promise((ok, fail) => {
        const start = Date.now();
        const tick = () => {
          if (test()) return ok();
          if (Date.now() - start > limit) return fail(new Error('timeout'));
          setTimeout(tick, 120);
        };
        tick();
      });
      await wait(() => document.querySelectorAll('.product-image-button').length > 0);
      const clickFilter = (key, match) => {
        const input = [...document.querySelectorAll('input[data-filter="' + key + '"]')].find((item) => match(item.value));
        if (!input) return false;
        input.click();
        return true;
      };
      const storageFilter = clickFilter('category', (value) => value === 'Storage');
      await wait(() => document.querySelector('input[data-filter="category"][value="Storage"]')?.checked);
      const credenzaFilter = clickFilter('subcategory', (value) => value.startsWith('Credenza'));
      await wait(() => [...document.querySelectorAll('input[data-filter="subcategory"]')]
        .some((input) => input.value.startsWith('Credenza') && input.checked));
      await wait(() => document.querySelectorAll('.product-image-button').length > 0);
      const filteredTotal = Number(document.querySelector('#resultCount').textContent.replace(/[^0-9]/g, ''));
      try {
        await wait(() => [...document.querySelectorAll('.product-image-button img')].some((img) => img.complete && img.naturalWidth > 0), 10000);
      } catch {
        // External image hosts can be slow or blocked in headless Chrome; interaction is still testable.
      }
      const cardCount = document.querySelectorAll('.product-card').length;
      const first = [...document.querySelectorAll('.product-image-button')]
        .find((button) => {
          const img = button.querySelector('img');
          return img?.complete && img.naturalWidth > 0;
        }) || document.querySelector('.product-image-button');
      first.click();
      await wait(() => !document.querySelector('#imageViewer').classList.contains('hidden'));
      await wait(() => {
        const img = document.querySelector('#viewerImage');
        return (img.complete && img.naturalWidth > 0) || document.querySelector('.viewer-stage.failed');
      }, 10000);
      const beforeCounter = document.querySelector('#viewerCounter').textContent;
      const beforeSrc = document.querySelector('#viewerImage').src;
      const beforeWidth = document.querySelector('#viewerImage').naturalWidth;
      const viewer = document.querySelector('#imageViewer');
      try {
        const startTouch = new Touch({ identifier: 1, target: viewer, clientX: 340, clientY: 420 });
        const endTouch = new Touch({ identifier: 1, target: viewer, clientX: 50, clientY: 420 });
        viewer.dispatchEvent(new TouchEvent('touchstart', { touches: [startTouch], changedTouches: [startTouch], bubbles: true }));
        viewer.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [endTouch], bubbles: true }));
      } catch {
        document.querySelector('#viewerNext').click();
      }
      await wait(() => {
        const img = document.querySelector('#viewerImage');
        return img.src !== beforeSrc && ((img.complete && img.naturalWidth > 0) || document.querySelector('.viewer-stage.failed'));
      }, 10000);
      const afterCounter = document.querySelector('#viewerCounter').textContent;
      const afterSrc = document.querySelector('#viewerImage').src;
      const afterWidth = document.querySelector('#viewerImage').naturalWidth;
      document.querySelector('#viewerInfoToggle').click();
      await new Promise((ok) => setTimeout(ok, 100));
      return {
        title: document.title,
        cardCount,
        viewerOpen: !document.querySelector('#imageViewer').classList.contains('hidden'),
        beforeCounter,
        afterCounter,
        filteredTotal,
        filteredCounterMatches: beforeCounter.endsWith('/ ' + filteredTotal) && afterCounter.endsWith('/ ' + filteredTotal),
        storageFilter,
        credenzaFilter,
        beforeWidth,
        afterWidth,
        imageChanged: beforeSrc !== afterSrc,
        infoExpanded: document.querySelector('#viewerInfo').classList.contains('expanded'),
        detailsText: document.querySelector('#viewerDetails').textContent,
        sourceHref: document.querySelector('#viewerSource').href
      };
    })()`,
  });

  console.log(JSON.stringify(result.result?.value ?? result.exceptionDetails ?? result, null, 2));
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  if (shot.result?.data) fs.writeFileSync('mobile-fullscreen-viewer.png', Buffer.from(shot.result.data, 'base64'));
  ws.close();
} finally {
  child.kill();
}
