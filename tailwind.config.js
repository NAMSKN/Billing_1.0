// Lekka theme. Colours read tokens from src/renderer/index.css.

const token = (name) => `hsl(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: token('background'),
        foreground: token('foreground'),
        surface: { DEFAULT: token('surface'), raised: token('surface-raised') },
        muted: { DEFAULT: token('muted'), foreground: token('muted-foreground') },
        border: token('border'),
        input: token('input'),
        ring: token('ring'),
        primary: { DEFAULT: token('primary'), foreground: token('primary-foreground') },
        accent: {
          DEFAULT: token('accent'),
          foreground: token('accent-foreground'),
          ledge: token('accent-ledge'),
          text: token('accent-text'),
        },
        success: token('success'),
        warning: token('warning'),
        danger: { DEFAULT: token('danger'), foreground: token('danger-foreground') },
        sidebar: {
          DEFAULT: token('sidebar'),
          foreground: token('sidebar-foreground'),
          muted: token('sidebar-muted'),
          border: token('sidebar-border'),
          accent: token('sidebar-accent'),
          active: token('sidebar-active'),
        },
        brand: {
          gold: token('brand-gold'),
          'gold-deep': token('brand-gold-deep'),
          maroon: token('brand-maroon'),
          leaf: token('brand-leaf'),
          'leaf-deep': token('brand-leaf-deep'),
          text: token('brand-text'),
        },
        age: { 0: token('age-0'), 1: token('age-1'), 2: token('age-2'), 3: token('age-3') },
        led: { red: token('led-red'), green: token('led-green') },
        lcd: token('lcd'),
        paper: {
          DEFAULT: token('paper'),
          foreground: token('paper-foreground'),
          muted: token('paper-muted'),
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        display: ['var(--font-display)'],
        kannada: ['var(--font-kannada)'],
        led: ['var(--font-led)'],
        mono: ['Consolas', 'monospace'],
      },
      fontSize: {
        // role: [size, { lineHeight, letterSpacing, fontWeight }]
        caption: ['0.75rem', { lineHeight: '1.4' }],
        small: ['0.8125rem', { lineHeight: '1.45' }],
        body: ['0.875rem', { lineHeight: '1.5' }],
        lead: ['1rem', { lineHeight: '1.55' }],
        heading: ['1.0625rem', { lineHeight: '1.3', fontWeight: '700' }],
        title: ['1.75rem', { lineHeight: '1.2', letterSpacing: '-0.015em', fontWeight: '700' }],
        display: ['2.75rem', { lineHeight: '1.08', letterSpacing: '-0.02em', fontWeight: '700' }],
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        xl: 'var(--radius-xl)',
      },
      boxShadow: {
        card: '0 4px 24px -8px rgb(15 23 42 / 0.12)', // legacy, remove once unused
        soft: 'var(--shadow-soft)',
        raised: 'var(--shadow-raised)',
        ledge: '0 3px 0 hsl(var(--accent-ledge))',
      },
      transitionTimingFunction: {
        out: 'var(--ease-out)',
        'in-out': 'var(--ease-in-out)',
      },
      transitionDuration: {
        press: '150ms',
        fast: '200ms',
        base: '300ms',
        slow: '650ms',
      },
      keyframes: {
        'row-in': { from: { opacity: '0', transform: 'translateY(8px)' } },
        'fade-in': { from: { opacity: '0' } },
      },
      animation: {
        'row-in': 'row-in 300ms var(--ease-out) both',
        'fade-in': 'fade-in 200ms ease both',
      },
    },
  },
  plugins: [],
};

