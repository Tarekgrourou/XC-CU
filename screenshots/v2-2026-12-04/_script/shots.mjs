const HIDE = `const s=document.createElement('style');s.textContent='.tools,#notes{display:none!important}';document.head.appendChild(s)`;
const fresh = async ({ go, js }, url = '/') => {
  await go('/', 3000);
  await js(`btn('reseed')`); // reseed reloads
  await new Promise((r) => setTimeout(r, 4000));
  if (url !== '/') { await js(`history.pushState({},'',${JSON.stringify(url)})`); await new Promise((r) => setTimeout(r, 2500)); }
  await js(HIDE);
};
const openPanel = (js) => js(`q('[data-cu-sidebar]').shadowRoot.querySelector('button').click(); await wait(900)`);
const LONG = '/chat/LONG';

export default async (t) => {
  const { go, js, shot, size, sleep } = t;
  await size(1440, 900);

  await fresh(t);
  await shot('01-home-sidebar-row-and-composer-line');

  await fresh(t);
  const longId = await js(`btn('long-chat'); await wait(2500); return location.pathname`);
  console.log('long chat', longId);
  await js(HIDE);
  await shot('02-long-chat-composer-line');
  await openPanel(js);
  await shot('03-panel-open-light');

  await js(`btn('theme'); await wait(1200)`);
  await shot('04-panel-open-dark');
  await js(`btn('theme'); await wait(800)`);

  // Continue in new chat
  await js(`const b=byText('Continue in new chat'); if(b) b.click(); await wait(1200)`);
  await shot('05-continue-in-new-chat-dialog');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await wait(500)`);

  // Near limit
  await fresh(t);
  await js(`btn('long-chat'); await wait(2000); btn('cross'); await wait(2000)`);
  await js(HIDE);
  await shot('06-near-limit-95-composer-line');
  await openPanel(js);
  await shot('07-near-limit-95-panel');

  // Limits broken -> health notice
  await fresh(t);
  await js(`btn('break'); await wait(2500)`);
  await js(HIDE);
  await openPanel(js);
  await shot('08-limits-unreadable-notice');

  // Rail sidebar
  await fresh(t);
  await js(`btn('rail'); await wait(1500)`);
  await shot('09-sidebar-rail-64px');

  // Corner pill fallback: no sidebar row, no composer line
  await fresh(t);
  await js(`btn('collapse'); btn('chin-toggle'); await wait(2500)`);
  await shot('10-corner-pill-fallback');
  await js(`const p=all().find(e=>e.matches('button')&&(e.getAttribute('aria-label')||'').includes('XC-CU')&&e.closest('[data-cu-root]')===null); if(p) p.click(); else { const r=q('[data-cu-root]'); r && r.shadowRoot.querySelector('button')?.click(); } await wait(900)`);
  await shot('11-corner-pill-panel');

  // Popup
  await size(380, 620);
  await go('/popup.html', 4000);
  await shot('12-popup-history');
  await js(`byText('Models','[role=tab]').click(); await wait(800)`);
  await shot('13-popup-models');
  await js(`byText('30D','[role=tab],button')?.click(); await wait(800)`);
  await shot('14-popup-models-30d');

  // Options / settings
  await size(1100, 1400);
  await go('/options.html', 4000);
  await shot('15-options-settings');
};
