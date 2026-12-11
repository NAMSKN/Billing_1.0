import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# Run from the repo root: python3 tokens/generate.py, then format the .ts files with Prettier.
from palette import SHARED, DARK, LIGHT, hsl, cr, CHECKS, SHARED_CHECKS
def block(d, indent='    '):
    return '\n'.join(f'{indent}--{k}: {hsl(v)}; /* {v} */' for k,v in d.items())
css = f'''@tailwind base;
@tailwind components;
@tailwind utilities;

/*
  Lekka design tokens: Quench theme + Lekka brand, one system.
  Generated from tokens/palette.py; every text pair is checked to 4.5:1 and
  every border and focus ring to 3:1 in both themes (see docs/design-tokens.md).

  Colour tokens are HSL channels so Tailwind's <alpha-value> works.
  Light and dark swap by toggling `.dark` on <html>.

  Roles, in one line each:
    accent        actions and "needs attention" (overdue). One filled accent button per view.
    brand-*       identity only: logo, wordmark, Kannada script, tagline. Never on controls.
    age-0..3      the age of money (0-30, 31-60, 61-90, 90+ days). Nothing else.
    led-*, lcd    the collection controller display only.
    paper-*       the printed day slip and receipt previews only.
    sidebar-*     the navigation rail. Graphite in both themes.
*/
@layer base {{
  :root {{
    /* Light: "Quench daylight" */
{block(LIGHT)}

    /* Shared in both themes */
{block(SHARED)}

    /* Type */
    --font-sans: 'Hanken Grotesk', 'Segoe UI', system-ui, sans-serif;
    --font-display: 'Fraunces', Georgia, serif;
    --font-kannada: 'Noto Sans Kannada', 'Nirmala UI', sans-serif;
    --font-led: 'Doto', ui-monospace, 'Cascadia Mono', monospace;

    /* Shape */
    --radius: 0.75rem;     /* 12px: cards, inputs (rounded-lg) */
    --radius-xl: 1.25rem;  /* 20px: hero panels */

    /* Depth */
    --shadow-soft: 0 1px 0 rgb(255 255 255 / 0.8) inset, 0 1px 2px rgb(20 32 32 / 0.06), 0 6px 18px rgb(20 32 32 / 0.07);
    --shadow-raised: 0 18px 40px rgb(20 32 32 / 0.16);

    /* Motion */
    --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
    --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
    --duration-press: 150ms;  /* button press, hover colour */
    --duration-fast: 200ms;   /* small swaps, exits */
    --duration-base: 300ms;   /* row entrances, view switches */
    --duration-slow: 650ms;   /* number rolls, bar fills, first load only */
    --stagger: 80ms;          /* between rows in a first-load entrance */
  }}

  .dark {{
    /* Dark: "Quench" (default) */
{block(DARK)}

    --shadow-soft: inset 0 1px 0 rgb(255 255 255 / 0.03), 0 8px 24px rgb(0 0 0 / 0.28);
    --shadow-raised: 0 24px 48px rgb(0 0 0 / 0.45);
  }}

  * {{
    @apply border-border;
  }}

  html,
  body,
  #root {{
    height: 100%;
  }}

  body {{
    @apply bg-background text-foreground font-sans antialiased;
    user-select: text;
  }}

  /* Keep interactive controls neat while allowing content selection */
  button,
  select {{
    user-select: none;
  }}

  /* Amounts, dates and counters never jitter */
  table,
  .tabular-nums {{
    font-variant-numeric: tabular-nums;
  }}

  :focus-visible {{
    outline: 2px solid hsl(var(--ring));
    outline-offset: 2px;
  }}

  ::selection {{
    background: hsl(var(--accent) / 0.3);
  }}

  /* No colour smear while the theme swaps (useTheme adds this class for one frame) */
  .theme-switching,
  .theme-switching * {{
    transition: none !important;
  }}

  /* Thermal receipt printing: while body has .printing-thermal, print only the
     receipt (see ThermalReceiptModal). Other printing is unaffected. */
  @media print {{
    body.printing-thermal * {{
      visibility: hidden;
    }}
    body.printing-thermal #thermal-printable-area,
    body.printing-thermal #thermal-printable-area * {{
      visibility: visible;
    }}
    body.printing-thermal #thermal-printable-area {{
      position: fixed;
      left: 0;
      top: 0;
      box-shadow: none;
    }}
  }}

  @media (prefers-reduced-motion: reduce) {{
    *,
    *::before,
    *::after {{
      animation-duration: 1ms !important;
      animation-delay: 0ms !important;
      transition-duration: 1ms !important;
      transition-delay: 0ms !important;
      scroll-behavior: auto !important;
    }}
  }}

  ::-webkit-scrollbar {{
    width: 10px;
    height: 10px;
  }}
  ::-webkit-scrollbar-thumb {{
    @apply rounded-full bg-muted-foreground/25;
  }}
  ::-webkit-scrollbar-thumb:hover {{
    @apply bg-muted-foreground/40;
  }}
}}
'''
open('src/renderer/index.css','w').write(css)

tw = r"""import type { Config } from 'tailwindcss';

/*
  Lekka Tailwind theme. Merge `theme.extend` into the existing config and keep
  its `content`, `darkMode` and `plugins` lines. Every colour reads a token
  from src/renderer/index.css, so classes like `bg-accent/12` keep working.
*/
const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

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
        paper: { DEFAULT: token('paper'), foreground: token('paper-foreground'), muted: token('paper-muted') },
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        display: ['var(--font-display)'],
        kannada: ['var(--font-kannada)'],
        led: ['var(--font-led)'],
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
} satisfies Config;
"""
open('tailwind.config.ts','w').write(tw)

hook = """import { useEffect, useState } from 'react';

/**
 * Light/dark theme persisted in localStorage. Defaults to dark (Quench) and
 * falls back to memory when storage is unavailable. Transitions are switched
 * off for one frame during the swap so colours change at once, not smeared.
 */
function readStoredDark(): boolean {
  try {
    const stored = localStorage.getItem('theme');
    return stored ? stored === 'dark' : true;
  } catch {
    return true;
  }
}

export function useTheme() {
  const [dark, setDark] = useState<boolean>(readStoredDark);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.classList.toggle('dark', dark);
    void root.offsetWidth; // apply the new colours before transitions return
    const frame = requestAnimationFrame(() => root.classList.remove('theme-switching'));
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch {
      /* storage unavailable: keep the choice for this session only */
    }
    return () => cancelAnimationFrame(frame);
  }, [dark]);

  return { dark, toggle: () => setDark((d) => !d) };
}
"""
open('src/renderer/hooks/useTheme.ts','w').write(hook)

# docs
rows=[]
for name,P in (("Dark",{**SHARED,**DARK}),("Light",{**SHARED,**LIGHT})):
    for f,b,mn,why in CHECKS+SHARED_CHECKS:
        rows.append(f"| {name} | `{f}` on `{b}` | {cr(P[f],P[b]):.2f} | {mn} | {why} |")
def table(d): return '\n'.join(f"| `--{k}` | `{v}` | `{hsl(v)}` |" for k,v in d.items())
doc=f"""# Lekka design tokens

One system for the Quench theme and the Lekka brand. Source of truth: `src/renderer/index.css`. Tailwind names: `tailwind.config.ts`.

## Rules

1. **Accent is for action and attention.** Filled accent marks the one primary action in a view (`bg-accent text-accent-foreground shadow-ledge`). Accent text (`text-accent-text`) marks links and overdue amounts. Nothing decorative is accent.
2. **Brand colours are identity only.** Gold, maroon and palm-leaf appear in the logo, the wordmark, the Kannada script and the tagline. Never on a button, badge or chart.
3. **Age has its own ramp.** `age-0` to `age-3` mean 0–30, 31–60, 61–90 and over 90 days, and are used for nothing else. Always paired with a label or legend, never colour alone.
4. **Device colours stay on the device.** `led-*` and `lcd` belong to the collection controller; `paper-*` to the day slip and receipt previews.
5. **The sidebar is graphite in both themes.** Use the `sidebar-*` tokens there, not the page tokens.
6. **Status colours keep their meaning.** `danger` only for destructive or failing states, `warning` for low stock and partial payment, `success` for paid and finalized. Each ships with an icon or word.

## Type

| Role | Font | Tailwind |
|---|---|---|
| Interface, tables, numbers | Hanken Grotesk | `font-sans` (default), `tabular-nums` on amounts |
| Brand wordmark, page titles, hero sentence | Fraunces | `font-display text-title` / `text-display` |
| Kannada script (ಲೆಕ್ಕ) | Noto Sans Kannada | `font-kannada text-brand-text` |
| Controller digits only | Doto | `font-led` |

Sizes: `text-caption` 12, `text-small` 13, `text-body` 14, `text-lead` 16, `text-heading` 17, `text-title` 28, `text-display` 44. Nothing interactive below 12px; inputs render at 16px on phones.

## Motion

| Token | Value | Use |
|---|---|---|
| `--duration-press` | 150ms | Button press (`scale(0.96)`), hover colour |
| `--duration-fast` | 200ms | Small swaps, exits |
| `--duration-base` | 300ms | Row entrance, Overdue/All switch, re-rank |
| `--duration-slow` | 650ms | Number roll, bead and bar fills, first load only |
| `--stagger` | 80ms | Between rows on first load |
| `--ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | Everything entering or responding |
| `--ease-in-out` | `cubic-bezier(0.77, 0, 0.175, 1)` | Things moving on screen (re-rank, slip printing, beads) |

Reduced motion: movement becomes instant; opacity changes stay.

## Shape and depth

`--radius` 12px for cards and inputs (`rounded-lg`), 10px and 8px for `rounded-md` and `rounded-sm`, `--radius-xl` 20px for hero panels. `shadow-soft` on cards, `shadow-raised` on popovers and the controller, `shadow-ledge` under the primary button.

## Tokens

### Light (Quench daylight)
| Token | Hex | HSL |
|---|---|---|
{table(LIGHT)}

### Dark (Quench, default)
| Token | Hex | HSL |
|---|---|---|
{table(DARK)}

### Shared
| Token | Hex | HSL |
|---|---|---|
{table(SHARED)}

## Contrast (measured)

| Theme | Pair | Ratio | Minimum | Use |
|---|---|---|---|---|
""" + '\n'.join(rows) + "\n"
open('docs/design-tokens.md','w').write(doc)
print("written")
