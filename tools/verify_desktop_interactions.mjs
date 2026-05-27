import { spawn } from 'node:child_process';
import fs from 'node:fs';

const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9334;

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
  '--window-size=1440,1000',
  'http://127.0.0.1:4173/?verify=desktop',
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
  await cdp.send('Page.navigate', { url: 'http://127.0.0.1:4173/?verify=desktop' });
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
      await wait(() => document.querySelectorAll('.product-card').length > 0);
      const firstFit = getComputedStyle(document.querySelector('.product-image-button img')).objectFit;
      const openCategoryNames = [...document.querySelectorAll('.tree-category.open .tree-name')].map((node) => node.textContent.trim());
      const seatingInput = document.querySelector('input[data-filter="category"][value="Seating"]');
      seatingInput.click();
      await wait(() => seatingInput.checked);
      const visibleSubs = [...document.querySelectorAll('.tree-category.open .tree-sub span')].map((node) => node.textContent.trim());
      const visibleSubcategoryOnlySeating = visibleSubs.length > 0 && !visibleSubs.some((text) => /Table|Desk|Storage|Credenza|Cabinet|Workstation/.test(text));
      document.querySelector('[data-view-target="pure"]').click();
      const density = document.querySelector('#densitySelect');
      density.value = 'dense';
      density.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(() => document.querySelectorAll('.pure-tile').length > 0);
      const pureActive = !document.querySelector('#pureView').classList.contains('hidden');
      const pureFit = getComputedStyle(document.querySelector('.pure-tile img')).objectFit;
      const pureColumns = getComputedStyle(document.querySelector('#pureView')).gridTemplateColumns.split(' ').length;
      document.querySelector('.pure-tile').click();
      await wait(() => !document.querySelector('#imageViewer').classList.contains('hidden'));
      const viewerCounter = document.querySelector('#viewerCounter').textContent;
      document.querySelector('#closeViewer').click();
      document.querySelector('[data-view-target="gallery"]').click();
      await wait(() => document.querySelectorAll('.product-image-button').length > 0);
      document.querySelector('.product-image-button').click();
      await wait(() => !document.querySelector('#productModal').classList.contains('hidden'));
      const modalBefore = document.querySelector('#modalBasic h3').textContent;
      const modalCounterBefore = document.querySelector('#modalCounter').textContent;
      document.querySelector('#nextImage').click();
      await wait(() => document.querySelector('#modalBasic h3').textContent !== modalBefore);
      const modalAfter = document.querySelector('#modalBasic h3').textContent;
      const modalCounterAfter = document.querySelector('#modalCounter').textContent;
      return {
        title: document.title,
        totalProducts: document.querySelector('#resultCount').textContent,
        openCategoryNames,
        visibleSubcategoryOnlySeating,
        visibleSubCount: visibleSubs.length,
        firstFit,
        pureActive,
        pureFit,
        pureColumns,
        viewerCounter,
        modalBefore,
        modalAfter,
        modalCounterBefore,
        modalCounterAfter,
        modalChangedProduct: modalBefore !== modalAfter
      };
    })()`,
  });

  console.log(JSON.stringify(result.result?.value ?? result.exceptionDetails ?? result, null, 2));
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  if (shot.result?.data) fs.writeFileSync('desktop-interactions.png', Buffer.from(shot.result.data, 'base64'));
  ws.close();
} finally {
  child.kill();
}
