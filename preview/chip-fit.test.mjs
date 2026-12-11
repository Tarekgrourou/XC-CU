import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ComposerLineForm } from '../src/content/ComposerLineForm';
import { fitComposerLine, LINE_FORMS } from '../src/shared/surfaces';
import { BRAND } from '../src/shared/brand';

const chrome = [
  process.env.CHROME_BIN,
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
  process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(path => path && existsSync(path));

const states = [
  { label: 'Session 22%', time: 'resets 17:40', chat: null },
  { label: 'Weekly 84%', time: 'out Fri ~08:00', chat: 'Heavy chat' },
  { label: 'Session 96%', time: '~1 reply left', chat: 'Heavy chat' },
  { label: 'Session out', time: 'back at 17:40', chat: null },
  { label: 'Using credits', time: '$3.40 since 14:10', chat: null },
];

function fixtures() {
  const widths = [600, 460, 340, 260, 220, 219];
  const lines = states.flatMap((line, state) => widths.map(width => {
    const forms = LINE_FORMS.map(form => renderToStaticMarkup(React.createElement(
      ComposerLineForm, { form, line: { ...line, pct: [22, 84, 96, 100, null][state] }, tone: state === 0 ? '' : 'is-warn', label: BRAND.name },
    ))).join('');
    return `<section data-row="${width}" data-state="${state}" style="width:${width}px">${forms}</section>`;
  }));
  const heads = ['On track', 'Weekly is running fast', 'Session almost out', 'Session out until 17:40', 'Opus weekly out until Mon 09:00', 'Using credits · session out', `Welcome to ${BRAND.name}`];
  const surfaces = [340, 360].flatMap(width => heads.map(head =>
    `<div class="xc-panel" style="width:${width}px"><div class="xc-head" data-check data-height="44"><i class="xc-dot"></i><span class="xc-text">${head}</span><button class="xc-icon-btn">⌄</button><button class="xc-icon-btn">⚙</button></div></div>`));
  const chips = [
    ...['22%', 'Weekly 84%', 'Session 96%', 'Back 17:40'].map(label => ['xc-chip', 22, 108, label]),
    ...states.map(line => ['xc-pill', 34, 230, line.label + (line.label.endsWith('%') ? ' used' : '') + ' · ' + line.time]),
    ...['Notify me at 17:40', 'Ways back'].map(label => ['xc-chip is-action', 28, 135, label]),
    ...['84', '96', '72m', '$'].map(label => ['xc-badge', 18, 40, label]),
  ].map(([cls, height, width, label]) => `<div style="width:${width}px"><span class="${cls}" data-check data-height="${height}">${label}</span></div>`);
  const tiles = ['expires Dec 10', 'Off · $12 of $50 used'].map((meta, i) =>
    `<div class="xc-tile"><span>${i ? 'Usage credits' : 'Free resets'}</span><span class="xc-tile-figure">${i ? '$42.10' : '1'}</span><span class="xc-tile-meta" data-check>${meta}</span></div>`);
  const buttons = ['<button class="xc-btn is-primary" data-check data-height="40">Continue in new chat</button>', '<button class="xc-btn is-small" data-check data-height="36">Export my data</button>'];
  return [...lines, ...surfaces, ...chips, ...buttons, `<div class="xc-panel xc-popup"><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${tiles.join('')}</div></div>`].join('');
}

// Runs inside Chromium. Range rectangles expose wrapping and clipped glyphs even on flex items.
function measurePage() {
  function inspect(el) {
    const problems = [];
    const box = el.getBoundingClientRect();
    if (getComputedStyle(el).whiteSpace !== 'nowrap') problems.push('wrappable copy');
    const parent = el.parentElement.getBoundingClientRect();
    if (box.right > parent.right + 0.5 || box.left < parent.left - 0.5) problems.push('overflows parent');
    if (el.dataset.height && box.height !== Number(el.dataset.height)) problems.push('wrong height');
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let previousRight = -Infinity;
    let top = -Infinity;
    let bottom = Infinity;
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0);
      for (const rect of rects) {
        top = Math.max(top, rect.top);
        bottom = Math.min(bottom, rect.bottom);
        if (rect.top < box.top - 1 || rect.bottom > box.bottom + 1) problems.push('vertical clipping');
        if (rect.left < previousRight - 1) problems.push('overlaps preceding text');
        previousRight = rect.right;
        for (let node = walker.currentNode.parentElement; node; node = node.parentElement) {
          const boundary = node.getBoundingClientRect();
          if (rect.left < boundary.left - 1 || rect.right > boundary.right + 1) {
            problems.push('clipped by ' + node.className);
            break;
          }
          if (node === el) break;
        }
      }
    }
    if (top >= bottom) problems.push('multiple lines');
    return problems;
  }

  const rows = [...document.querySelectorAll('[data-row]')].map(row => {
    const forms = {};
    for (const el of row.children) {
      forms[el.dataset.form] = { width: Math.ceil(el.getBoundingClientRect().width), issues: inspect(el) };
    }
    return { row: Number(row.dataset.row), state: Number(row.dataset.state), forms };
  });
  const issues = [...document.querySelectorAll('[data-check]')].flatMap(el =>
    inspect(el).map(issue => el.textContent + ' — ' + issue));
  const dark = document.querySelector('[data-theme="dark"]');
  const style = selector => getComputedStyle(dark.querySelector(selector));
  const palette = {
    scheme: getComputedStyle(dark).colorScheme,
    surface: style('.xc-panel').backgroundColor,
    section: style('.xc-section').backgroundColor,
    hero: style('.xc-num').color,
    heroSize: style('.xc-num').fontSize,
    head: style('.xc-head').color,
    criticalTint: style('.xc-head').backgroundColor,
    progress: style('.xc-bar > i').backgroundColor,
    primary: style('.is-primary').backgroundColor,
    primaryInk: style('.is-primary').color,
    secondary: style('.xc-btn:not(.is-primary)').backgroundColor,
    secondaryLine: style('.xc-btn:not(.is-primary)').borderTopColor,
  };
  document.querySelector('output').textContent = JSON.stringify({ rows, issues, palette });
}

it('fits the board strings in Chromium with production layout CSS', async () => {
  if (!chrome) throw new Error('Set CHROME_BIN to an installed Chrome or Chromium executable to run the layout test.');
  const scratch = await mkdtemp(join(tmpdir(), 'xc-cu-layout-'));
  try {
    const css = await Promise.all(['design/tokens', 'design/components', 'base'].map(name =>
      readFile(new URL(`../src/styles/${name}.css`, import.meta.url), 'utf8')));
    const dark = `<div class="cu-root" data-theme="dark">
      <div class="xc-panel">
        <span class="xc-head is-crit">Session out until 17:40</span>
        <span class="xc-num is-warn">84%</span>
        <div class="xc-bar xc-panel-meter"><i></i></div>
        <div class="xc-section">
          <button class="xc-btn is-primary">Continue in new chat</button>
          <button class="xc-btn">Open Settings</button>
        </div>
      </div>
    </div>`;
    const html = `<!doctype html><meta charset="utf-8"><style>${css.join('\n')} [data-row] .cu-line {width:max-content}</style><main class="cu-root" data-theme="light">${fixtures()}</main>${dark}<output></output><script>(${measurePage.toString()})();</script>`;
    const file = join(scratch, 'fit.html');
    await writeFile(file, html);
    const flags = ['--headless', '--disable-gpu', '--disable-background-networking', '--disable-breakpad', '--no-first-run'];
    if (process.env.CHROME_NO_SANDBOX === '1') flags.push('--no-sandbox');
    const { stdout } = await promisify(execFile)(chrome, [...flags, '--user-data-dir=' + join(scratch, 'profile'), '--dump-dom', pathToFileURL(file).href], { windowsHide: true, timeout: 25000, maxBuffer: 8 * 1024 * 1024 });
    const result = JSON.parse(stdout.match(/<output>([^<]+)<\/output>/)?.[1] ?? 'null');
    expect(result, 'browser fixture did not finish').toBeTruthy();
    expect(result.issues).toEqual([]);
    expect(result.palette).toEqual({
      scheme: 'dark',
      surface: 'rgb(24, 24, 27)',
      section: 'rgb(34, 34, 38)',
      hero: 'rgb(251, 191, 36)',
      heroSize: '56px',
      head: 'rgb(252, 165, 165)',
      criticalTint: 'rgba(239, 68, 68, 0.14)',
      progress: 'rgb(161, 161, 170)',
      primary: 'rgb(244, 244, 245)',
      primaryInk: 'rgb(24, 24, 27)',
      secondary: 'rgba(0, 0, 0, 0)',
      secondaryLine: 'rgb(63, 63, 70)',
    });
    expect(result.rows).toHaveLength(states.length * 6);
    for (const { forms, row, state } of result.rows) {
      const widths = Object.fromEntries(LINE_FORMS.map(key => [key, forms[key].width]));
      const selected = fitComposerLine(widths, row, row, Boolean(states[state].chat));
      if (row < 220) expect(selected).toBe('none');
      else {
        expect(selected).not.toBe('none');
        expect(forms[selected].issues, states[state].label + ' at ' + row).toEqual([]);
      }
    }
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}, 35000);
