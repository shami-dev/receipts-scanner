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
`app/components/dashboard/` (`PanelCard`, `MetricBar`, `BarList`, `ColumnChart`), with a dev-only gallery at `/dev/flow-c`.

## Color — daisyUI `winter`

Light theme, pinned by value in `@plugin "daisyui/theme"`. Use the semantic
utilities, never raw hex/oklch:

| Role | Utilities |
| --- | --- |
| Surfaces | `bg-base-100` (page, pure white), `bg-base-200`, `bg-base-300` |
| Body text | `text-base-content`; `/70` is the muted floor on `base-100` (see below) |
| Brand | `primary`, `secondary`, `accent` (+ `-content` for text on them) |
| Neutral | `neutral` (+ `-content`) |
| Status | `info`, `success`, `warning`, `error` (+ `-content`) |

Base values are stock winter (daisyUI v5.7), with three sets of deviations, all
for the app's own needs and noted in `app/app.css`:

- **`primary` / `primary-content` are hand-darkened.** `primary` →
  `oklch(50% 0.18 257.57)` (stock `56.9% / 0.255`): `btn-primary`'s near-white
  label clears 5.6:1 and `text-primary` as a link on `base-100` clears 6.2:1 —
  stock winter's label pairing failed AA at 3.6:1, and its chroma sat outside the
  sRGB gamut at that lightness. `--color-primary-content` is near-white to match.
- **`base-content` is hand-darkened** to `oklch(34% 0.053 255.824)` (stock
  `41.9%`, winter's cool hue/chroma kept) so the muted-text floor below still
  holds — stock winter would push `text-base-content/70` to 3.9:1, under AA.
- **The four status roles (`info` / `success` / `warning` / `error`, with their
  `-content`) are held at the previous nord values.** Winter ships them as pale
  fills for a filled `.alert`; this app leans on them both filled (`alert-error`,
  `badge-warning`, `btn-error`) and as mid-tone accents (1px cue borders, the
  `text-error` icon button, `bg-warning/10` washes) where winter's pale versions
  would drop the border cues to ~1.4:1. Nord's `*-content` still clears AA on the
  filled uses. `info` has no consumer in the app today.
- **Geometry** (`--radius-*`, `--border: 1px`, `--depth: 0`, `--noise: 0`) is
  held from nord — flat, tight corners.

**Muted text floor.** `text-base-content/70` is 4.7:1 on `base-100` — the lightest
tint that still passes AA for body-size text there, and the default for muted
text. It also covers the translucent `bg-base-200/40`–`/60` washes, which sit
within a couple of percent of `base-100`. On a solid darker ground —
`bg-base-200` (`/70` → 4.6:1), `bg-base-300` (→ 4.3:1), or the `bg-primary/10`
tint — **use `/80`** (5.6:1 on `base-300`). `/60` and below (≈3.6:1 on `base-100`
and under, anywhere) are for large text, decorative separators, or non-text marks
only — never for something a reader needs to read at 13–16px.

## Dark theme — daisyUI `night`

`winter` pairs with daisyUI `night`, also pinned by value in a second
`@plugin "daisyui/theme"` block (`prefersdark: true`). It applies two ways:

- **Explicit choice** — the nav toggle (winter → night → system) writes a
  `theme` cookie; the root loader reads it and server-renders
  `<html data-theme="night">`, so there is no flash. `"system"` clears the cookie.
- **OS-follow** — with no cookie, daisyUI's generated
  `@media (prefers-color-scheme: dark) { :root:not([data-theme]) { … } }` applies
  `night` on its own, no attribute and no blocking script. `@plugin "daisyui"`
  carries `themes: false` so daisyUI's own `dark` theme is not also emitted here.

**No colour deviations.** Unlike winter, every stock `night` value clears WCAG AA
on the dark ground, so the block is stock daisyUI plus the same geometry hold as
winter (flat, tight corners). Measured 2026-09-10: `text-primary` as a link on
`base-100` 8.3:1, `btn-primary` label 9.2:1, the four status roles as 1px cue
borders / `text-error` 6–11:1.

**Muted text floor (night).** `text-base-content/70` is **5.9:1** on `base-100`
(6.0 on `base-200`, 6.1 on `base-300`) — night's light `base-content` keeps muted
tints high-contrast, so `/70` is comfortable everywhere and even `/60` still
clears 4.7:1 on `base-100`. Keep `/70` as the convention; `/50` and below
(≈3.7:1) stay decorative-only.

## Chart ramp — `--spend-1..4`

Series identity is deliberately kept off hue in this app's charts — the brand
hues stay out of chart encoding. A single series is `bg-primary`; identity
otherwise comes from the row label. (Winter's brand hues would have the chroma
for a categorical palette — `primary`/`secondary`/`accent` are all ≥ 0.16 — but
using them that way would tie chart colour to the UI's action colour, so the
choice stands regardless of theme.)

The ramp is an **ordinal** scale on `primary`'s own hue — 257.57° in winter,
232.661° in night — kept defined for the multi-part marks the dashboard rebuild
brings back:

| Token | winter, on `base-100` | night, on `base-100` |
| --- | --- | --- |
| `--spend-1` | 6.83:1 | 9.68:1 |
| `--spend-2` | 5.04:1 | 6.33:1 |
| `--spend-3` | 3.76:1 | 3.92:1 |
| `--spend-4` | 2.84:1 | 2.56:1 |

Validated with the `dataviz` skill's `validate_palette.js --ordinal` (monotone L,
adjacent ΔL ≥ 0.06, light end above the tool's 2.0:1 floor, single hue). The night
ramp inverts direction — light→dark — so every step stays lighter than the dark
surface; its `[data-theme="night"]` / prefers-dark overrides sit next to the base
`:root` values in `app/app.css`. Applied only as
`style={{ background: "var(--spend-N)" }}` — never as general surface/text
colours, and there is no `bg-*` utility for it.

**Nothing consumes the ramp today.** Its only consumer was the "Groceries vs the
rest" `StackedBar`, removed with the dashboard teardown. That bar was also the
evidence for how far apart two ramp steps have to be: rendering all four buckets
as adjacent segments at a realistic split (~84% Groceries, three slivers) left
the inner steps indistinguishable and the legend dots reading as one colour, so
it ended up using only `--spend-1` and `--spend-4`, the most-separated pair. Any
new multi-part mark should assume the same — two steps read, four do not.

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

`shadow-sm` / `shadow-md` / `shadow-lg`, offsetY == blur (4 / 8 / 16px). daisyUI's
own `--depth` is 0 (flat), so reach for these explicitly when a surface needs to
lift. The tint is a runtime var (`--shadow-tint-*`), not a literal, because
Tailwind inlines `@theme` values into each utility: winter tints with the
`base-content` navy at low alpha, night with near-black at a stronger alpha (a
hue-tinted shadow disappears on the dark ground). Set per theme in `app.css`.

## Sticky layout

The app nav (`app/routes/app/layout.tsx`) is `sticky top-0` with a fixed `h-14`
at every width, so `--app-nav-h` (`:root`, `app.css`) is just `3.5rem` — no
measuring. The dashboard header pins directly below it at
`top-[var(--app-nav-h)]`. z-order: **nav `z-40`, dashboard header `z-30`,
date-range popover `z-50`**.
