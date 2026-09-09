# Design tokens

All tokens live in [`app/app.css`](../app/app.css). Build UI by selecting from these
only; add a token (and update this doc) when a genuine gap appears.

The per-element class mapping for the redesign screens is decided in the Claude Design
project `0e4d033e-2a90-464b-bd12-46825e56652e`, not here — read the design file for a
screen before implementing it. That one project holds all three flows
(`Flow A - Capture & Extract`, `Flow B - Review & Confirm`, `Flow C - Dashboard`).
Flow A's shared pieces live in `app/components/ui/` (`panel`, `status-badge`) and
`app/components/upload/`, with a dev-only gallery at `/dev/flow-a`.

For the dashboard (`Flow C`), the design-to-code gap and its token mapping are written
up in [`docs/dashboard-design-audit.md`](./dashboard-design-audit.md) — read that
before touching `app/routes/dashboard.tsx`. Its presentational primitives live in
`app/components/dashboard/` (`PanelCard`, `StatTile`, `MetricBar`, `BarList`,
`StackedBar`, `ColumnChart`), with a dev-only gallery at `/dev/flow-c`.

## Color — daisyUI `nord`

Light theme, pinned by value in `@plugin "daisyui/theme"`. Use the semantic
utilities, never raw hex/oklch:

| Role | Utilities |
| --- | --- |
| Surfaces | `bg-base-100` (page), `bg-base-200`, `bg-base-300` |
| Body text | `text-base-content`; `/70` is the muted floor on `base-100` (see below) |
| Brand | `primary`, `secondary`, `accent` (+ `-content` for text on them) |
| Neutral | `neutral` (+ `-content`) |
| Status | `info`, `success`, `warning`, `error` (+ `-content`) |

**`primary` is darkened from stock nord** (`oklch(50% 0.1 254.027)`, was `59.4% /
0.077`) so it works as an action colour: `btn-primary`'s near-white label clears
5.4:1 and `text-primary` as a link on `base-100` clears 5.2:1 — stock nord's
3.5:1 failed AA for both. `--color-primary-content` is near-white to match.
Everything else in the table is stock nord.

**Muted text floor.** `text-base-content/70` is 4.6:1 on `base-100` — the lightest
tint that still passes AA for body-size text there, and the default for muted
text. It also covers the translucent `bg-base-200/40`–`/60` washes, which sit
within a percent of `base-100`. On a solid darker ground — `bg-base-200`,
`bg-base-300`, or the `bg-primary/10` tint — `/70` slips to ~4.3:1, so **use `/80`
there**. `/60` and below (≈3.5:1 and under, anywhere) are for large text,
decorative separators, or non-text marks only — never for something a reader
needs to read at 13–16px.

## Chart ramp — `--spend-1..4`

Nord cannot supply a categorical chart palette — every non-status hue is below the
0.10 chroma floor, and its closest pair sits at ΔE 8.5 where 15 is the
normal-vision floor. So identity never rides on hue in a chart: a single series is
`bg-primary`, and identity otherwise comes from the row label.

The one exception is the dashboard's "Groceries vs the rest" split, an **ordinal**
ramp on `primary`'s own hue (254.027°):

| Token | Contrast on `base-100` |
| --- | --- |
| `--spend-1` | 5.88:1 |
| `--spend-2` | 4.37:1 |
| `--spend-3` | 3.26:1 |
| `--spend-4` | 2.46:1 |

Validated with the `dataviz` skill's `validate_palette.js --ordinal` (monotone L,
adjacent ΔL ≥ 0.06, light end ≥ 2.46:1, 1° hue spread). Applied only as
`style={{ background: "var(--spend-1)" }}` in the stacked-bar component — not
general surface/text colours, no `bg-*` utility.

**Only the two ends are in use.** The `StackedBar` first rendered all four buckets
as adjacent segments; at a realistic split (~84% Groceries, three slivers) the
inner ramp steps were indistinguishable and the legend dots read as one colour.
The bar is now genuinely two-part — `--spend-1` (Groceries) vs `--spend-4` (the
summed rest), the ramp's most-separated pair — and the four-way breakdown is
carried by the legend rows alone. `--spend-2` / `--spend-3` are kept defined for a
future chart that needs a mid-ramp step.

## Typography — IBM Plex

- Families: `font-sans` → IBM Plex Sans, `font-mono` → IBM Plex Mono. Base is 16px.
- Fonts are **self-hosted** via `@fontsource/*` — per-weight `latin` / `latin-ext`
  CSS imported in `app/root.tsx`; Vite bundles and fingerprints the woff2 files, so
  there are no third-party font requests. Add a weight import there before using it.
- Scale: **minor third (1.2) from `text-base` upward**, mapped onto Tailwind's names
  so `text-lg`, `text-2xl`, … follow the ramp. Below `base` it is deliberately **not**
  a continuation of that ramp but a **UI ladder at 12/13/14** — those rungs size
  controls and meta, and a 1.2 step there lands on values too small to read.
  Line-heights are baked into each step.

| Utility | Size | | Utility | Size |
| --- | --- | --- | --- | --- |
| `text-2xs` | 12px | | `text-3xl` | 33px |
| `text-xs` | 13px | | `text-4xl` | 40px |
| `text-sm` | 14px | | `text-5xl` | 48px |
| `text-base` | 16px | | `text-6xl` | 57px |
| `text-lg` | 19px | | `text-7xl` | 69px |
| `text-xl` | 23px | | `text-8xl` | 83px |
| `text-2xl` | 28px | | | |

Weights available: 400/500/600/700 (sans), 400/500/600 (mono).

### Which rung to reach for

`text-xs` and `text-sm` were both 13px until the ladder was split. That collapsed more
than half of the app's sizing decisions onto one value, and every `text-sm` → `text-xs`
hierarchy in the markup rendered flat. `text-sm` is now its own 14px rung, so the pairing
works — but it also means the choice between them is now load-bearing:

| Size | Utility | Use for |
| --- | --- | --- |
| 16px | `text-base` | body prose, panel and dialog titles, list-row labels, values the reader is here to read, input values |
| 14px | `text-sm` | form field labels, table headers and cells, buttons, inputs, badges, nav links, breadcrumbs, chart value labels, legends |
| 13px | `text-xs` | panel footers, captions, reconcile lines, method notes, axis labels |
| 12px | `text-2xs` | non-reading marks only — row ordinals, decorative chips. **Never running prose, never a form label, never a link.** |

`text-2xs` sits below the 13–16px range the muted-text floor above was validated for, which
is why it is restricted to marks. Only two shipping sites use it: the `aria-hidden` row
ordinal in `review-item-row.tsx` and the file-extension chip in `file-thumb.tsx`.

### daisyUI components

daisyUI sizes its own components with hardcoded rem literals that ignore these tokens —
`btn-sm` is 12px, `input-sm` 12px, `badge-xs` 10px, an unsized `.btn` 14px, `btn-lg` 18px.
A block at the end of `app/app.css` re-maps every one of them onto the scale, so
`btn`/`input`/`select`/`badge`/`tab`/`alert`/`card-body`/`fieldset` now land on token
values. Those overrides are zero-specificity `:where()` rules, so an explicit `text-*`
utility on the element still wins when you need to escape.

One known gap: iOS zooms on focus for any input under 16px, so `input-sm` at 14px still
triggers it. Fixing that means mapping `.input-sm` to `--text-base`, which the review row
grid cannot absorb without a height rework.

## Spacing — Tailwind 4-point scale

Kept as Tailwind ships it: `1` = 4px, `2` = 8px, `4` = 16px, `6` = 24px, `8` =
32px, … Use `p-*`, `m-*`, `gap-*`, `space-*`. The minor-third spacing ramp is
deliberately **not** adopted.

## Radius — 2 / 4 / 6 / 8px

`rounded-sm` 2px · `rounded-md` 4px · `rounded-lg` 6px · `rounded-xl` 8px
(`rounded-2xl` also 8px — the ceiling). daisyUI components use their own
`--radius-field` (4px) / `--radius-box` (8px) / `--radius-selector` (pill).

## Elevation — 3 steps

`shadow-sm` / `shadow-md` / `shadow-lg`, offsetY == blur (4 / 8 / 16px), tinted
with `base-content`. daisyUI's own `--depth` is 0 (flat), so reach for these
explicitly when a surface needs to lift.

## Sticky layout

The app nav (`app/routes/app/layout.tsx`) is `sticky top-0` with a fixed `h-14`
at every width, so `--app-nav-h` (`:root`, `app.css`) is just `3.5rem` — no
measuring. The dashboard header pins directly below it at
`top-[var(--app-nav-h)]`. z-order: **nav `z-40`, dashboard header `z-30`,
date-range popover `z-50`**.
