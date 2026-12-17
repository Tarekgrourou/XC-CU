const HIDE = `const s=document.createElement('style');s.textContent='.tools,#notes{display:none!important}';document.head.appendChild(s)`;
const fresh = async ({ go, js }) => {
  await go('/', 3000);
  await js(`btn('reseed')`);
  await new Promise((r) => setTimeout(r, 4000));
  await js(HIDE);
};
export default async (t) => {
  const { js, shot, size } = t;
  await size(1440, 900);
  await fresh(t);
  await js(`btn('collapse'); btn('chin-toggle'); await wait(7000)`);
  console.log(await js(`return JSON.stringify(all().filter(e=>e.matches('button')&&e.getRootNode()!==document).map(e=>{const r=e.getBoundingClientRect();return [(e.getAttribute('aria-label')||e.textContent).slice(0,50),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),getComputedStyle(e).opacity]}))`));
  await shot('10-corner-pill-fallback');

  // Popup inside the harness (same storage + background as the page)
  await fresh(t);
  await js(`btn('popup-toggle'); const f=document.getElementById('popup-frame'); f.style.top='12px'; f.style.height='860px'; await wait(3500)`);
  const clip = { x: 1440 - 12 - 400, y: 12, width: 400, height: 860 };
  await shot('12-popup-history', clip);
  await js(`const d=document.getElementById('popup-frame').contentDocument; [...d.querySelectorAll('[role=tab]')].find(b=>b.textContent.includes('Models')).click(); await wait(1000)`);
  await shot('13-popup-models', clip);
  await js(`const d=document.getElementById('popup-frame').contentDocument; [...d.querySelectorAll('[role=tab]')].find(b=>b.textContent.includes('90D')).click(); await wait(1000)`);
  await shot('14-popup-models-90d', clip);
};
