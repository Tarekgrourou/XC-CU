// Minimal CDP driver: headless Chrome + built-in WebSocket (Node 24). No dependencies.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const OUT = process.argv[2];
const BASE = 'http://localhost:5178';
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${process.env.TEMP}/cdp-prof-${Date.now()}`, '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tabs;
for (let i = 0; i < 50; i++) {
  try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (tabs.length) break; } catch {}
  await sleep(200);
}
const page = tabs.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0,400)); if (m.method === 'Runtime.consoleAPICalled' && m.params.type==='error') console.log('CONSOLE', JSON.stringify(m.params.args).slice(0,300)); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send('Page.enable'); await send('Runtime.enable');
async function size(w, h) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false }); }
async function go(url, wait = 2500) { await send('Page.navigate', { url: BASE + url }); await sleep(wait); }
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${DEEP};${expr}})()`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) console.log('JS error:', JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
}
async function shot(name, clip) {
  const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64'));
  console.log('saved', name);
}
// Finds elements across all open shadow roots.
const DEEP = `const all=(root=document)=>{const out=[];const walk=(r)=>{for(const el of r.querySelectorAll('*')){out.push(el);if(el.shadowRoot)walk(el.shadowRoot)}};walk(root);return out};
const q=(sel)=>all().find(e=>e.matches(sel));
const byText=(t,sel='button,a')=>all().find(e=>e.matches(sel)&&e.textContent.trim().includes(t));
const btn=(id)=>document.getElementById(id).click();
const wait=(ms)=>new Promise(r=>setTimeout(r,ms))`;

const steps = (await import(process.argv[3])).default;
try { await steps({ go, js, shot, size, sleep }); } finally { ws.close(); chrome.kill(); }
