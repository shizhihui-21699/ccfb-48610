/* CDP  ground-truth 截图：node tools/cdp-shot.mjs [mobile|desktop] */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'file:///Users/shizhihui/ccfb/runs/48610/workspace/thangka-grid/index.html';
const mode = process.argv[2] || 'mobile';
const PORT = 9334;
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=/tmp/thangka-ref/cdp-shot-${process.pid}`,
  'about:blank',
], { stdio: 'ignore' });
process.on('exit', () => { try { chrome.kill(); } catch {} });

async function http(path, method = 'GET') {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method });
  return r.json();
}
for (let i = 0; i < 60; i++) { try { await http('/json/version'); break; } catch { await sleep(250); } }
let targets = await http('/json/list');
let page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
let mid = 0; const pending = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const id = ++mid; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });

await send('Page.enable');
if (mode === 'mobile') {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
} else {
  await send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 1050, deviceScaleFactor: 1, mobile: false });
}
await send('Page.navigate', { url: BASE });
await sleep(2600);
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(`/Users/shizhihui/ccfb/runs/48610/workspace/thangka-grid/shots/cdp-${mode}.png`, Buffer.from(shot.result.data, 'base64'));
const sw = await send('Runtime.evaluate', { expression: 'JSON.stringify({vw:innerWidth,sw:document.documentElement.scrollWidth})', returnByValue: true });
console.log(mode, sw.result.result.value);
chrome.kill();
process.exit(0);
