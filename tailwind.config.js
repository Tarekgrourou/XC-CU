/** Colors resolve to CSS variables (src/styles/tokens.css), so light/dark is a
 *  variable swap on `.cu-root` rather than `dark:` variants on every element. */
const token = (name) => `rgb(var(--cu-${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: { relative: true, files: ['./src/**/*.{ts,tsx,html}'] },
  darkMode: ['selector', '.cu-dark'],
  // Preflight targets `html`/`body`, which don't exist inside a shadow root.
  // tokens.css carries a reset scoped to `.cu-root` instead.
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        surface: token('surface'),
        'surface-2': token('surface-2'),
        sunken: token('sunken'),
        ink: { DEFAULT: token('ink'), 2: token('ink-2'), 3: token('ink-3') },
        line: token('line'),
        meter: token('meter'),
        accent: token('accent'),
        danger: token('danger'),
        good: token('good'),
        caution: token('caution'),
        opus: token('opus'),
        sonnet: token('sonnet'),
        haiku: token('haiku'),
        other: token('other'),
      },
      fontFamily: {
        ui: ['var(--cu-font)'],
      },
      fontSize: {
        '2xs': ['11px', '14px'],
        xs: ['12px', '16px'],
        sm: ['13px', '18px'],
        base: ['14px', '20px'],
      },
      boxShadow: {
        panel: '0 0 0 0.5px rgb(var(--cu-line) / 0.14), 0 4px 20px rgb(0 0 0 / var(--cu-shadow-a))',
        pill: '0 0 0 0.5px rgb(var(--cu-line) / 0.16), 0 2px 10px rgb(0 0 0 / var(--cu-shadow-a))',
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
        'cu-slide-right': { from: { opacity: '0', transform: 'translateX(28px)' }, to: { opacity: '1', transform: 'none' } },
        'cu-slide-left': { from: { opacity: '0', transform: 'translateX(-28px)' }, to: { opacity: '1', transform: 'none' } },
        'cu-drawer': { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
        'cu-pulse': { '0%, 100%': { transform: 'scale(1)', opacity: '1' }, '50%': { transform: 'scale(1.08)', opacity: '0.8' } },
      },
      animation: {
        'cu-in': 'cu-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1) both',
        'cu-fade': 'cu-fade 160ms ease-out both',
        'cu-slide-right': 'cu-slide-right 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both',
        'cu-slide-left': 'cu-slide-left 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both',
        'cu-drawer': 'cu-drawer 240ms cubic-bezier(0.2, 0.8, 0.2, 1) both',
        'cu-pulse': 'cu-pulse 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
