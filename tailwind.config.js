/** Colours come from design/tokens.css (HANDOFF §7), switched by `data-theme` on the surface root.
 *  The tokens are plain hex, so opacity modifiers (`border-line/10`) go through color-mix. */
const token = (name) => `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`;
/** v1.2 model palette (base.css), until the popup moves to --data-1 / --data-2. */
const legacy = (name) => `rgb(var(--cu-${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: { relative: true, files: ['./src/**/*.{ts,tsx,html}'] },
  darkMode: ['selector', '[data-theme="dark"]'],
  // Preflight targets `html`/`body`, which don't exist inside a shadow root.
  // base.css carries a reset scoped to `.cu-root` instead.
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        page: token('page'),
        surface: token('surface'),
        'surface-2': token('surface-sunken'),
        sunken: token('surface-sunken'),
        ink: { DEFAULT: token('ink'), 2: token('ink-2'), 3: token('ink-3'), meta: token('ink-meta') },
        // v1.2 code draws hairlines as ink at low opacity (`border-line/10`); new code uses
        // components.css classes or the line-* tokens below.
        line: token('ink'),
        'line-soft': token('line-soft'),
        'line-head': token('line-head'),
        'line-control': token('line-control'),
        track: token('track'),
        neutral: token('neutral'),
        meter: token('fill-other'),
        primary: token('primary'),
        'on-primary': token('on-primary'),
        // Clay is gone (HANDOFF: monochrome; primary is ink). Old `accent` uses follow primary.
        accent: token('primary'),
        warn: { DEFAULT: token('warn'), ink: token('warn-ink'), tint: token('warn-tint'), line: token('warn-line') },
        crit: { DEFAULT: token('crit'), ink: token('crit-ink'), tint: token('crit-tint'), line: token('crit-line') },
        // v1.2 names: text-readable shades (warn-ink 4.6:1, crit-ink 6:1 on white).
        caution: token('warn-ink'),
        danger: token('crit-ink'),
        opus: legacy('opus'),
        sonnet: legacy('sonnet'),
        haiku: legacy('haiku'),
        other: legacy('other'),
      },
      fontFamily: {
        ui: ['var(--font-sans)'],
      },
      fontSize: {
        '2xs': ['11px', '14px'],
        xs: ['12px', '16px'],
        sm: ['13px', '18px'],
        base: ['14px', '20px'],
      },
      boxShadow: {
        panel: 'var(--shadow-panel)',
        pill: 'var(--shadow-pill)',
        dialog: 'var(--shadow-dialog)',
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      },
      keyframes: {
        'cu-in': {
          from: { opacity: '0', transform: 'translateY(6px) scale(0.98)' },
          to: { opacity: '1', transform: 'none' },
        },
        'cu-fade': { from: { opacity: '0' }, to: { opacity: '1' } },
        'cu-drawer': { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
        'cu-pulse': { '0%, 100%': { transform: 'scale(1)', opacity: '1' }, '50%': { transform: 'scale(1.08)', opacity: '0.8' } },
      },
      animation: {
        'cu-in': 'cu-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1) both',
        'cu-fade': 'cu-fade 160ms ease-out both',
        'cu-drawer': 'cu-drawer 240ms cubic-bezier(0.2, 0.8, 0.2, 1) both',
        'cu-pulse': 'cu-pulse 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
