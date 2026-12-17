const HIDE = `const s=document.createElement('style');s.textContent='.tools,#notes{display:none!important}';document.head.appendChild(s)`;
export default async (t) => {
  const { go, js, shot, size } = t;
  await size(1440, 900);
  await go('/', 3000); await js(`btn('reseed')`); await new Promise((r) => setTimeout(r, 4000)); await js(HIDE);
  await js(`btn('chin-toggle'); document.getElementById('sidebar').remove(); await wait(7000)`);
  console.log(await js(`return JSON.stringify(all().filter(e=>e.matches('button')&&e.getRootNode()!==document).map(e=>{const r=e.getBoundingClientRect();return [(e.getAttribute('aria-label')||e.textContent).slice(0,50),Math.round(r.x),Math.round(r.y)]}))`));
  await shot('10-corner-pill-fallback');
  await js(`all().find(e=>e.matches('button')&&e.getRootNode()!==document).click(); await wait(1000)`);
  await shot('11-corner-pill-panel');
};
