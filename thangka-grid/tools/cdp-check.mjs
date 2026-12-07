/* CDP 交互/溢出自检：node tools/cdp-check.mjs
 * 启动本机 Chrome，加载 index.html，在桌面与 390px 移动视口下：
 *  - 测量横向溢出及肇事元素
 *  - 模拟点击类别 / 姿式 / 选项卡 / 图层开关
 *  - 收集页面异常与 console.error
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = 'file:///Users/shizhihui/ccfb/runs/48610/workspace/thangka-grid/index.html';
const PORT = 9333;
const PROFILE = '/tmp/thangka-ref/cdp-profile-' + process.pid;

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--window-size=1680,1050',
  URL,
], { stdio: 'ignore' });

process.on('exit', () => { try { chrome.kill(); } catch {} });

async function http(path, method = 'GET') {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method });
  return r.json();
}
for (let i = 0; i < 60; i++) {
  try { await http('/json/version'); break; } catch { await sleep(250); }
}

let targets = await http('/json/list');
let page = targets.find((t) => t.type === 'page' && t.url.includes('index.html')) || targets.find((t) => t.type === 'page');
if (!page) { console.error('no page target', targets); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

let mid = 0;
const pending = new Map();
const issues = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') {
    const e = m.params.exceptionDetails;
    issues.push('EXCEPTION: ' + (e.exception?.description || e.text));
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    issues.push('CONSOLE.ERROR: ' + m.params.args.map((a) => a.value || a.description || '').join(' '));
  }
});
const send = (method, params = {}) => new Promise((res) => {
  const id = ++mid; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.text };
  return r.result?.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
await sleep(2200);

const overflowExpr = `(() => {
  const vw = window.innerWidth;
  const off = [];
  document.querySelectorAll('*').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    if (r.right > vw + 1 || r.left < -1) {
      const cls = typeof el.className === 'string' ? el.className : (el.className?.baseVal || '');
      off.push(el.tagName.toLowerCase() + '.' + cls.slice(0, 46) + ' right=' + Math.round(r.right) + ' w=' + Math.round(r.width));
    }
  });
  return JSON.stringify({ vw, sw: document.documentElement.scrollWidth, overflow: document.documentElement.scrollWidth > vw, off: off.slice(0, 18) });
})()`;

console.log('== 桌面 1680 ==');
console.log(await evalJs(overflowExpr));

// 交互：切到坐姿 + 忿怒 + 布局选项卡 + 关一个图层
const interact = await evalJs(`(async () => {
  const log = [];
  const click = (sel) => { const el = document.querySelector(sel); if (!el) { log.push('MISSING ' + sel); return; } el.click(); };
  click('[data-posture="seat"]');
  click('[data-cat="wrathful"]');
  await new Promise(r => setTimeout(r, 300));
  log.push('seatActive=' + document.querySelector('[data-posture="seat"]').classList.contains('active'));
  log.push('wrathActive=' + document.querySelector('[data-cat="wrathful"]').classList.contains('active'));
  log.push('cartouche=' + (document.querySelector('#svg .cartouche-title')?.textContent || '?'));
  click('[data-tab="layout"]');
  await new Promise(r => setTimeout(r, 200));
  log.push('layoutTabActive=' + document.querySelector('[data-tab="layout"]').classList.contains('active'));
  log.push('layoutPaneVisible=' + document.getElementById('pane-layout').classList.contains('active'));
  log.push('layoutHasClearance=' + document.getElementById('pane-layout').textContent.includes('距身光'));
  click('[data-layer="halos"]');
  await new Promise(r => setTimeout(r, 200));
  log.push('halosGroupHidden=' + !document.querySelector('#svg .halos'));
  click('#attToggle');
  await new Promise(r => setTimeout(r, 200));
  log.push('attGroups=' + document.querySelectorAll('#svg .att-group').length);
  click('[data-tab="source"]');
  await new Promise(r => setTimeout(r, 150));
  log.push('sourceLinks=' + document.querySelectorAll('#pane-source a').length);
  // 自定义尺寸
  const w = document.getElementById('customW'), h = document.getElementById('customH');
  w.value = '55'; h.value = '82'; w.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 400));
  log.push('customChip=' + document.getElementById('summaryChips').textContent.replace(/\\s+/g, ' ').trim().slice(0, 120));
  return log.join('\\n');
})()`);
console.log('== 交互测试 ==\n' + interact);

// 移动视口
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(900);
console.log('== 移动 390 ==');
console.log(await evalJs(overflowExpr));
// 移动端点击类别与选项卡
console.log('== 移动端交互 ==');
console.log(await evalJs(`(() => {
  document.querySelector('[data-cat="tara"]').click();
  document.querySelector('[data-tab="measure"]').click();
  return 'taraActive=' + document.querySelector('[data-cat="tara"]').classList.contains('active') +
    ' measurePane=' + document.getElementById('pane-measure').classList.contains('active') +
    ' glyph=' + document.querySelector('.spec-glyph')?.textContent;
})()`));

await send('Emulation.clearDeviceMetricsOverride');
await sleep(500);
console.log('== 回到桌面 ==');
console.log(await evalJs(overflowExpr));

await sleep(300);
console.log('== 页面问题 ==');
console.log(issues.length ? issues.join('\n') : '无异常');
chrome.kill();
process.exit(issues.length ? 1 : 0);
