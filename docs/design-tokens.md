# Lekka design tokens

One system for the Quench theme and the Lekka brand. Source of truth: `src/renderer/index.css`. Tailwind names: `tailwind.config.ts`.

## Rules

1. **Accent is for action and attention.** Filled accent marks the one primary action in a view (`bg-accent text-accent-foreground shadow-ledge`). Accent text (`text-accent-text`) marks links and overdue amounts. Nothing decorative is accent.
2. **Brand colours are identity only.** Gold, maroon and palm-leaf appear in the logo, the wordmark, the Kannada script and the tagline. Never on a button, badge or chart.
3. **Age has its own ramp.** `age-0` to `age-3` mean 0–30, 31–60, 61–90 and over 90 days, and are used for nothing else. Always paired with a label or legend, never colour alone.
4. **Device colours stay on the device.** `led-*` and `lcd` belong to the collection controller; `paper-*` to the day slip and receipt previews.
5. **The sidebar is graphite in both themes.** Use the `sidebar-*` tokens there, not the page tokens.
6. **Status colours keep their meaning.** `danger` only for destructive or failing states, `warning` for low stock and partial payment, `success` for paid and finalized. Each ships with an icon or word.

## Type

| Role                                       | Font              | Tailwind                                         |
| ------------------------------------------ | ----------------- | ------------------------------------------------ |
| Interface, tables, numbers                 | Hanken Grotesk    | `font-sans` (default), `tabular-nums` on amounts |
| Brand wordmark, page titles, hero sentence | Fraunces          | `font-display text-title` / `text-display`       |
| Kannada script (ಲೆಕ್ಕ)                       | Noto Sans Kannada | `font-kannada text-brand-text`                   |
| Controller digits only                     | Doto              | `font-led`                                       |

Sizes: `text-caption` 12, `text-small` 13, `text-body` 14, `text-lead` 16, `text-heading` 17, `text-title` 28, `text-display` 44. Nothing interactive below 12px; inputs render at 16px on phones.

## Motion

| Token              | Value                             | Use                                                     |
| ------------------ | --------------------------------- | ------------------------------------------------------- |
| `--duration-press` | 150ms                             | Button press (`scale(0.96)`), hover colour              |
| `--duration-fast`  | 200ms                             | Small swaps, exits                                      |
| `--duration-base`  | 300ms                             | Row entrance, Overdue/All switch, re-rank               |
| `--duration-slow`  | 650ms                             | Number roll, bead and bar fills, first load only        |
| `--stagger`        | 80ms                              | Between rows on first load                              |
| `--ease-out`       | `cubic-bezier(0.23, 1, 0.32, 1)`  | Everything entering or responding                       |
| `--ease-in-out`    | `cubic-bezier(0.77, 0, 0.175, 1)` | Things moving on screen (re-rank, slip printing, beads) |

Reduced motion: movement becomes instant; opacity changes stay.

## Shape and depth

`--radius` 12px for cards and inputs (`rounded-lg`), 10px and 8px for `rounded-md` and `rounded-sm`, `--radius-xl` 20px for hero panels. `shadow-soft` on cards, `shadow-raised` on popovers and the controller, `shadow-ledge` under the primary button.

## Tokens

### Light (Quench daylight)

| Token                  | Hex       | HSL                 |
| ---------------------- | --------- | ------------------- |
| `--background`         | `#DCE3E0` | `154.3 11.1% 87.6%` |
| `--foreground`         | `#142020` | `180.0 23.1% 10.2%` |
| `--surface`            | `#F7F9F8` | `150.0 14.3% 97.3%` |
| `--surface-raised`     | `#FFFFFF` | `0.0 0.0% 100.0%`   |
| `--muted`              | `#EDF1EF` | `150.0 12.5% 93.7%` |
| `--muted-foreground`   | `#4E5B58` | `166.2 7.7% 33.1%`  |
| `--border`             | `#CBD5D2` | `162.0 10.6% 81.6%` |
| `--input`              | `#7A8885` | `167.1 5.6% 50.6%`  |
| `--ring`               | `#B4501A` | `21.0 74.8% 40.4%`  |
| `--primary`            | `#142020` | `180.0 23.1% 10.2%` |
| `--primary-foreground` | `#F7F9F8` | `150.0 14.3% 97.3%` |
| `--accent`             | `#B4501A` | `21.0 74.8% 40.4%`  |
| `--accent-foreground`  | `#FFFFFF` | `0.0 0.0% 100.0%`   |
| `--accent-ledge`       | `#6E2E0C` | `20.8 80.3% 23.9%`  |
| `--accent-text`        | `#A8430F` | `20.4 83.6% 35.9%`  |
| `--success`            | `#1E7A4C` | `150.0 60.5% 29.8%` |
| `--warning`            | `#8A5A00` | `39.1 100.0% 27.1%` |
| `--danger`             | `#B8231A` | `3.4 75.2% 41.2%`   |
| `--danger-foreground`  | `#FFFFFF` | `0.0 0.0% 100.0%`   |
| `--brand-text`         | `#8A5512` | `33.5 76.9% 30.6%`  |
| `--age-0`              | `#9AA6A3` | `165.0 6.3% 62.7%`  |
| `--age-1`              | `#C99A5B` | `34.4 50.5% 57.3%`  |
| `--age-2`              | `#D9692A` | `21.6 69.7% 50.8%`  |
| `--age-3`              | `#A8430F` | `20.4 83.6% 35.9%`  |

### Dark (Quench, default)

| Token                  | Hex       | HSL                 |
| ---------------------- | --------- | ------------------- |
| `--background`         | `#0D1515` | `180.0 23.5% 6.7%`  |
| `--foreground`         | `#EFE7D8` | `39.1 41.8% 89.2%`  |
| `--surface`            | `#152020` | `180.0 20.8% 10.4%` |
| `--surface-raised`     | `#1B2828` | `180.0 19.4% 13.1%` |
| `--muted`              | `#1B2828` | `180.0 19.4% 13.1%` |
| `--muted-foreground`   | `#A7AFA6` | `113.3 5.3% 66.9%`  |
| `--border`             | `#263332` | `175.4 14.6% 17.5%` |
| `--input`              | `#5E6E6B` | `168.8 7.8% 40.0%`  |
| `--ring`               | `#FFB27A` | `25.3 100.0% 73.9%` |
| `--primary`            | `#EFE7D8` | `39.1 41.8% 89.2%`  |
| `--primary-foreground` | `#0D1515` | `180.0 23.5% 6.7%`  |
| `--accent`             | `#FF8A3D` | `23.8 100.0% 62.0%` |
| `--accent-foreground`  | `#1A0F06` | `27.0 62.5% 6.3%`   |
| `--accent-ledge`       | `#9A4E22` | `22.0 63.8% 36.9%`  |
| `--accent-text`        | `#FFB27A` | `25.3 100.0% 73.9%` |
| `--success`            | `#5CCB8F` | `147.6 51.6% 57.8%` |
| `--warning`            | `#F2C14E` | `42.1 86.3% 62.7%`  |
| `--danger`             | `#FF6B5B` | `5.9 100.0% 67.8%`  |
| `--danger-foreground`  | `#1A0F06` | `27.0 62.5% 6.3%`   |
| `--brand-text`         | `#F2B94B` | `39.5 86.5% 62.2%`  |
| `--age-0`              | `#5E6E6B` | `168.8 7.8% 40.0%`  |
| `--age-1`              | `#B9874F` | `31.7 43.1% 51.8%`  |
| `--age-2`              | `#E0782E` | `24.9 74.2% 52.9%`  |
| `--age-3`              | `#FF8A3D` | `23.8 100.0% 62.0%` |

### Shared

| Token                  | Hex       | HSL                 |
| ---------------------- | --------- | ------------------- |
| `--sidebar`            | `#111A1A` | `180.0 20.9% 8.4%`  |
| `--sidebar-foreground` | `#EFE7D8` | `39.1 41.8% 89.2%`  |
| `--sidebar-muted`      | `#A7AFA6` | `113.3 5.3% 66.9%`  |
| `--sidebar-border`     | `#263332` | `175.4 14.6% 17.5%` |
| `--sidebar-accent`     | `#FF8A3D` | `23.8 100.0% 62.0%` |
| `--sidebar-active`     | `#3A2416` | `23.3 45.0% 15.7%`  |
| `--brand-gold`         | `#F2B94B` | `39.5 86.5% 62.2%`  |
| `--brand-gold-deep`    | `#C9822A` | `33.2 65.4% 47.6%`  |
| `--brand-maroon`       | `#8E1B3A` | `343.8 68.0% 33.1%` |
| `--brand-leaf`         | `#F7E3B5` | `41.8 80.5% 83.9%`  |
| `--brand-leaf-deep`    | `#D9A85B` | `36.7 62.4% 60.4%`  |
| `--led-red`            | `#FF6A3D` | `13.9 100.0% 62.0%` |
| `--led-green`          | `#7CF0A8` | `142.8 79.5% 71.4%` |
| `--lcd`                | `#070B0B` | `180.0 22.2% 3.5%`  |
| `--paper`              | `#F2ECDF` | `41.1 42.2% 91.2%`  |
| `--paper-foreground`   | `#2A2620` | `36.0 13.5% 14.5%`  |
| `--paper-muted`        | `#6B6356` | `37.1 10.9% 37.8%`  |

## Contrast (measured)

| Theme | Pair                                     | Ratio | Minimum | Use                          |
| ----- | ---------------------------------------- | ----- | ------- | ---------------------------- |
| Dark  | `foreground` on `background`             | 15.06 | 4.5     | body text on page            |
| Dark  | `foreground` on `surface`                | 13.57 | 4.5     | body text on cards           |
| Dark  | `foreground` on `surface-raised`         | 12.38 | 4.5     | text on raised               |
| Dark  | `muted-foreground` on `surface`          | 7.41  | 4.5     | secondary text on cards      |
| Dark  | `muted-foreground` on `background`       | 8.21  | 4.5     | secondary text on page       |
| Dark  | `muted-foreground` on `muted`            | 6.75  | 4.5     | secondary text on muted      |
| Dark  | `accent-foreground` on `accent`          | 8.03  | 4.5     | primary button label         |
| Dark  | `accent-text` on `surface`               | 9.45  | 4.5     | links and accent text        |
| Dark  | `primary-foreground` on `primary`        | 15.06 | 4.5     | inverted chips               |
| Dark  | `success` on `surface`                   | 8.25  | 4.5     | success text                 |
| Dark  | `warning` on `surface`                   | 9.94  | 4.5     | warning text                 |
| Dark  | `danger` on `surface`                    | 5.96  | 4.5     | danger text                  |
| Dark  | `danger-foreground` on `danger`          | 6.73  | 4.5     | danger button label          |
| Dark  | `brand-text` on `surface`                | 9.38  | 4.5     | Kannada and tagline on cards |
| Dark  | `input` on `surface`                     | 3.11  | 3.0     | field borders (UI)           |
| Dark  | `ring` on `surface`                      | 9.45  | 3.0     | focus ring (UI)              |
| Dark  | `ring` on `background`                   | 10.48 | 3.0     | focus ring on page (UI)      |
| Dark  | `accent` on `surface`                    | 7.11  | 3.0     | filled button edge (UI)      |
| Dark  | `sidebar-foreground` on `sidebar`        | 14.41 | 4.5     | sidebar text                 |
| Dark  | `sidebar-muted` on `sidebar`             | 7.86  | 4.5     | sidebar secondary            |
| Dark  | `sidebar-foreground` on `sidebar-active` | 11.84 | 4.5     | active nav item              |
| Dark  | `brand-gold` on `sidebar`                | 9.96  | 4.5     | wordmark script on sidebar   |
| Dark  | `led-red` on `lcd`                       | 6.95  | 4.5     | controller display           |
| Dark  | `led-green` on `lcd`                     | 14.02 | 4.5     | controller display           |
| Dark  | `paper-foreground` on `paper`            | 12.77 | 4.5     | day slip text                |
| Dark  | `paper-muted` on `paper`                 | 5.03  | 4.5     | day slip secondary           |
| Light | `foreground` on `background`             | 12.81 | 4.5     | body text on page            |
| Light | `foreground` on `surface`                | 15.80 | 4.5     | body text on cards           |
| Light | `foreground` on `surface-raised`         | 16.70 | 4.5     | text on raised               |
| Light | `muted-foreground` on `surface`          | 6.71  | 4.5     | secondary text on cards      |
| Light | `muted-foreground` on `background`       | 5.44  | 4.5     | secondary text on page       |
| Light | `muted-foreground` on `muted`            | 6.22  | 4.5     | secondary text on muted      |
| Light | `accent-foreground` on `accent`          | 5.12  | 4.5     | primary button label         |
| Light | `accent-text` on `surface`               | 5.72  | 4.5     | links and accent text        |
| Light | `primary-foreground` on `primary`        | 15.80 | 4.5     | inverted chips               |
| Light | `success` on `surface`                   | 5.04  | 4.5     | success text                 |
| Light | `warning` on `surface`                   | 5.61  | 4.5     | warning text                 |
| Light | `danger` on `surface`                    | 6.03  | 4.5     | danger text                  |
| Light | `danger-foreground` on `danger`          | 6.38  | 4.5     | danger button label          |
| Light | `brand-text` on `surface`                | 5.86  | 4.5     | Kannada and tagline on cards |
| Light | `input` on `surface`                     | 3.49  | 3.0     | field borders (UI)           |
| Light | `ring` on `surface`                      | 4.84  | 3.0     | focus ring (UI)              |
| Light | `ring` on `background`                   | 3.93  | 3.0     | focus ring on page (UI)      |
| Light | `accent` on `surface`                    | 4.84  | 3.0     | filled button edge (UI)      |
| Light | `sidebar-foreground` on `sidebar`        | 14.41 | 4.5     | sidebar text                 |
| Light | `sidebar-muted` on `sidebar`             | 7.86  | 4.5     | sidebar secondary            |
| Light | `sidebar-foreground` on `sidebar-active` | 11.84 | 4.5     | active nav item              |
| Light | `brand-gold` on `sidebar`                | 9.96  | 4.5     | wordmark script on sidebar   |
| Light | `led-red` on `lcd`                       | 6.95  | 4.5     | controller display           |
| Light | `led-green` on `lcd`                     | 14.02 | 4.5     | controller display           |
| Light | `paper-foreground` on `paper`            | 12.77 | 4.5     | day slip text                |
| Light | `paper-muted` on `paper`                 | 5.03  | 4.5     | day slip secondary           |
