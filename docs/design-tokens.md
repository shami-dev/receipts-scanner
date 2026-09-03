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
- Scale: **minor third (1.2)**, mapped onto Tailwind's names so `text-sm`,
  `text-lg`, `text-2xl`, … already follow the scale. Line-heights are baked into
  each step.

| Utility | Size | | Utility | Size |
| --- | --- | --- | --- | --- |
| `text-2xs` | 11px | | `text-3xl` | 33px |
| `text-xs` | 13px | | `text-4xl` | 40px |
| `text-sm` | 13px | | `text-5xl` | 48px |
| `text-base` | 16px | | `text-6xl` | 57px |
| `text-lg` | 19px | | `text-7xl` | 69px |
| `text-xl` | 23px | | `text-8xl` | 83px |
| `text-2xl` | 28px | | | |

Weights available: 400/500/600/700 (sans), 400/500/600 (mono).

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
