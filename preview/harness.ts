import { parseUsageApi, parseUsageExtras } from '../src/shared/limits';
import defaultToolbarIcon from '../public/icons/icon32.png?url';
/* Runs the real background + content script against a mock Claude page. */
import './mock-chrome';
import './seed-run';
import { sendFromComposer, switchModel, toggleTransport } from './claude-api';
import '../src/injected/interceptor';
import '../src/background/index';
import '../src/content/index';
import { KEYS, PAGE_CHANNEL } from '../src/shared/constants';
import { LONG_CHAT_ID, seedData } from './seed';

const send = (msg: unknown) => (window as any).chrome.runtime.sendMessage(msg);

const html = document.documentElement;
const $ = (id: string) => document.getElementById(id)!;

$('theme').addEventListener('click', () => {
  html.dataset.mode = html.dataset.mode === 'dark' ? 'light' : 'dark';
});

$('welcome-fixture').addEventListener('click', () => {
  void chrome.storage.local.set({ [KEYS.welcomePending]: true });
});

$('simulate').addEventListener('click', () => {
  const now = Date.now();
  window.postMessage(
    {
      channel: PAGE_CHANNEL,
      type: 'completion',
      payload: {
        orgId: '00000000-0000-4000-8000-000000000000',
        conversationId: '11111111-1111-4111-8111-111111111111',
        kind: 'message',
        model: 'claude-opus-4-1-20250805',
        promptChars: 900,
        attachmentChars: 0,
        responseChars: 4200,
        thinkingChars: 0,
        toolChars: 0,
        startedAt: now - 9_000,
        finishedAt: now,
      },
    },
    location.origin,
  );
});

$('reseed').addEventListener('click', () => {
  for (const k of Object.keys(localStorage)) if (k.startsWith('mockchrome:cu.')) localStorage.removeItem(k);
  indexedDB.deleteDatabase('claude-usage');
  seedData(true);
  location.reload();
});

$('send').addEventListener('click', () => void sendFromComposer());
$('switch-model').addEventListener('click', () => {
  const model = switchModel();
  $('switch-model').textContent = `Model: ${model.includes('opus') ? 'Opus' : model.includes('sonnet') ? 'Sonnet' : model}`;
});
$('transport').addEventListener('click', () => {
  $('transport').textContent = `Transport: ${toggleTransport()}`;
});
$('stream').addEventListener('click', () => void sendFromComposer());

$('long-chat').addEventListener('click', () => {
  history.pushState({}, '', location.pathname.startsWith('/chat/') ? '/' : `/chat/${LONG_CHAT_ID}`);
});

$('break').addEventListener('click', async () => {
  for (let i = 0; i < 3; i++) await send({ type: 'cu/limits-failed', reason: 'parse' });
});

$('cross').addEventListener('click', async () => {
  const now = Date.now();
  await send({
    type: 'cu/limits',
    snapshot: {
      session: { utilization: 96, resetsAt: now + 25 * 60_000 },
      weekly: { utilization: 74, resetsAt: now + 41 * 3_600_000 },
      modelWeekly: [],
      source: 'api',
      fetchedAt: now,
    },
  });
});

document.addEventListener('mock-notification', (e) => {
  const { title, message } = (e as CustomEvent<{ title: string; message: string }>).detail;
  const el = document.createElement('div');
  el.className = 'mock-note';
  el.innerHTML = '<strong></strong><span></span>';
  el.querySelector('strong')!.textContent = title;
  el.querySelector('span')!.textContent = message;
  $('notes').prepend(el);
  setTimeout(() => el.remove(), 8_000);
});

$('collapse').addEventListener('click', () => $('sidebar').classList.toggle('collapsed'));

// The composer line's safe failure: hide the model selector, so the row no longer validates.
$('chin-toggle').addEventListener('click', () => {
  const broken = document.body.classList.toggle('bad-chin');
  // Like a React re-render of the row (the registry watches DOM changes, not classes).
  const chin = $('chin');
  chin.replaceWith(chin.cloneNode(true));
  $('chin-toggle').textContent = broken ? 'Fix chin' : 'Break chin';
});

const navList = () => $('frame-peek-popover');
const navItems = () => [...navList().children].filter((el) => el.hasAttribute('data-nav-item')) as HTMLElement[];

// Like React re-rendering the nav list: every child is replaced and anything it doesn't know (our row) is dropped;
// the registry must put our row back after the anchor, once.
$('rerender').addEventListener('click', () => {
  const nav = navList();
  nav.replaceChildren(...[...nav.children].filter((el) => !el.hasAttribute('data-cu-sidebar')).map((el) => el.cloneNode(true)));
});

// The lists paint after the top items (data-first-paint): our row must stay under the last top item either way.
$('more-late').addEventListener('click', () => {
  const recents = $('recents');
  const rows = [...recents.children];
  recents.setAttribute('data-first-paint', 'pending');
  rows.forEach((r) => r.remove());
  setTimeout(() => {
    recents.append(...rows);
    recents.setAttribute('data-first-paint', 'released');
  }, 600);
});

// "Edit sidebar…": reorder and hide top-level items; our row must still follow the last one.
let edits = 0;
$('edit-sidebar').addEventListener('click', () => {
  const items = navItems();
  edits += 1;
  if (edits % 3 === 1) navList().insertBefore(items[items.length - 1], items[0]); // move the last item to the top
  else if (edits % 3 === 2) items[items.length - 1].remove(); // remove the (new) last one
  else location.reload(); // back to the original order
});

// The nav itself narrowed to an icon rail (the row must become the icon), and a squashed anchor row (the row must be rejected).
$('rail').addEventListener('click', () => $('sidebar').classList.toggle('rail'));
$('squash').addEventListener('click', () => document.querySelector('.sb-panel')!.classList.toggle('squash'));

$('side-panel').addEventListener('click', () => $('sidepanel').classList.toggle('hidden'));

$('popup-toggle').addEventListener('click', () => {
  $('popup-frame').classList.toggle('hidden');
});

document.addEventListener('mock-icon', event => {
  const icon = (event as CustomEvent).detail;
  const canvas = $('ring') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 32, 32);
  if (icon.imageData) ctx.putImageData(icon.imageData[32], 0, 0);
  canvas.style.background = icon.path ? `url(${defaultToolbarIcon}) center / contain` : '';
});
document.addEventListener('mock-title', event => {
  $('toolbar-preview').title = (event as CustomEvent<string>).detail;
});

document.addEventListener('mock-badge-color', (e) => {
  $('badge').style.background = (e as CustomEvent<string>).detail;
});
document.addEventListener('mock-badge', (e) => {
  const text = (e as CustomEvent<string>).detail;
  $('badge').textContent = text;
  $('badge').hidden = !text;
});

// The fixture selects a cents-based adapter explicitly. Production usage never reads it.
const creditFixture = document.getElementById('credit-fixture');
let creditMode = 0;
creditFixture?.addEventListener('click', async () => {
  creditMode = (creditMode + 1) % 4;
  const now = Date.now();
  const hour = 3_600_000;
  const spending = creditMode === 3;
  const out = creditMode !== 1;
  const extras = creditMode === 0 ? {} : {
    free_reset: { count: 1, expires_at: now + 2 * hour },
    usage_credits: {
      currency: 'USD', enabled: spending, spending,
      spending_since: now - 3.5 * hour, spent_since_cents: 340,
      balance_cents: spending ? 3870 : 4210, month_spent_cents: spending ? 1540 : 1200, month_cap_cents: 5000,
      free_credit: { amount_cents: 2000, expires_at: now + 7 * 24 * hour },
    },
  };
  const snapshot = parseUsageApi({
    five_hour: { utilization: out ? 100 : 38, resets_at: now + 72 * 60_000 },
    seven_day: { utilization: out ? 61 : 84, resets_at: now + 4 * 24 * hour },
    ...extras,
  }, now, parseUsageExtras);
  if (snapshot) await (window as any).chrome.runtime.sendMessage({ type: 'cu/limits', snapshot });
  creditFixture.textContent = `Credits: ${['missing', 'off', 'out', 'spending'][creditMode]}`;
});

document.getElementById('recap-fixture')?.addEventListener('click', () => {
  const frame = $('popup-frame') as HTMLIFrameElement;
  const recap = !frame.src.includes('recap=1');
  frame.src = recap ? '/popup.html?recap=1#history' : '/popup.html';
  frame.classList.remove('hidden');
});
