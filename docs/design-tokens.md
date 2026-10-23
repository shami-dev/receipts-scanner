# Design tokens

All tokens live in [`app/app.css`](../app/app.css). Build UI by selecting from these
only; add a token (and update this doc) when a genuine gap appears.

The per-element class mapping for the redesign screens is decided in the Claude Design
project `0e4d033e-2a90-464b-bd12-46825e56652e`, not here — read the design file for a
screen before implementing it. That one project holds all three flows
(`Flow A - Capture & Extract`, `Flow B - Review & Confirm`, `Flow C - Dashboard`).
Flow A's shared pieces live in `app/components/ui/` (`panel`, `badge`) and
`app/components/upload/`, with a dev-only gallery at `/dev/flow-a`. `ui/toast` and
`ui/banner` also live there but belong to no one flow — see § "Transient
confirmations" and § "Badges and banners" below.

For the dashboard (`Flow C`), the design-to-code gap and its token mapping are written
up in [`docs/dashboard-design-audit.md`](./dashboard-design-audit.md) — read that
before touching `app/routes/dashboard.tsx`. Its presentational primitives live in
`app/components/dashboard/` (`PanelCard`, `MetricBar`, `CategoryColumns`, `ChartTooltip`, `SpendingHeader`, `SubcategoryList`,
`StoreTable`, `ColumnChart`), with a dev-only gallery at `/dev/flow-c`.

## Color — daisyUI `winter`

Light theme, pinned by value in `@plugin "daisyui/theme"`. Use the semantic
utilities, never raw hex/oklch:

| Role | Utilities |
| --- | --- |
| Surfaces | `bg-base-100` (page, pure white); `bg-base-200`/`bg-base-300` only for the translucent `/40`–`/60` panel grounds noted below — borders, dividers, tracks and solid fills use the hairline tokens instead (see "Hairlines and fills") |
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
  `-content`) are a dedicated semantic scale** — see "Status colours" below.
- **Geometry** (`--radius-*`, `--border: 1px`, `--depth: 0`, `--noise: 0`) is
  held from nord — flat, tight corners. `--radius-selector` is 4px, not nord's
  pill: at 1rem a 20px `checkbox-sm` rendered as a circle and read as a radio.

### Status colours

Status colours are for **status only**; `primary` stays reserved for actions and
focus. Three rules:

1. **Each role sits on its own hue, well away from primary's** (winter 257.57°,
   night 232.661°) and the same in both themes: info violet 305°, success green
   155–160°, warning amber 62–68°, error red 20–25°. Stock night's `info` (237°)
   sat 5° from its own primary — the reason this scale exists.
2. **A status is a soft tint with role-coloured ink, never a solid fill** —
   `badge-soft`, `alert-soft`, `bg-{role}/10` washes, `text-{role}`, `border-{role}`
   cue edges. A solid fill is what an action looks like. A destructive *button*
   (`btn-error`) is an action, so it may be solid; a checked `checkbox-{role}` is a
   control state and may be too.
3. **Every role clears WCAG AA (4.5:1) as text**, on `base-100` and on its own soft
   tint, in both themes. Light roles are dark mid-tones so they read as ink on white;
   night lifts and desaturates the same hues so they don't vibrate on the dark
   ground (warning goes amber, not yellow).

| Role | winter | night |
| --- | --- | --- |
| `info` | `oklch(50% 0.16 305)` | `oklch(78% 0.1 305)` |
| `success` | `oklch(50% 0.12 155)` | `oklch(80% 0.11 160)` |
| `warning` | `oklch(53% 0.115 62)` | `oklch(80% 0.12 68)` |
| `error` | `oklch(52% 0.18 25)` | `oklch(74% 0.13 20)` |
| `*-content` | `oklch(98% 0.01 <hue>)` | `oklch(18% 0.03 <hue>)` |

Measured live 2026-09-23 (browser-resolved colours, not text search):

| Pair | winter info / success / warning / error | night info / success / warning / error |
| --- | --- | --- |
| `text-{role}` on `base-100` | 6.46 / 5.62 / 5.46 / 6.05 | 8.61 / 10.02 / 9.40 / 7.31 |
| `badge-soft badge-{role}` | 5.74 / 5.03 / 4.88 / 5.39 | 7.66 / 8.83 / 8.33 / 6.57 |
| `-content` on solid `{role}` | 6.09 / 5.34 / 5.15 / 5.69 | 9.11 / 10.46 / 9.92 / 7.74 |

`neutral` (+ `-content`) isn't one of the four status roles above, but
`badge-soft badge-neutral` (`Badge`'s `tone="neutral"`, § "Badges and banners")
uses `--color-neutral` the same way — as soft-badge ink against an auto-mixed
tint of itself. Night's stock value (`oklch(27.949% 0.036 260.03)`, kept
unquestioned when the four status roles got their own scale) is dark text on
the dark auto-mixed ground: measured live 2026-09-23 at **1.21:1**, far under
AA. Fixed by hand-lightening night's `neutral` to `oklch(78% 0.036 260.03)`
(same hue/chroma, `info`'s L) — now **7.92:1**. `neutral-content` was
correspondingly darkened to `oklch(18% 0.03 260.03)` for a solid neutral fill,
which nothing currently renders but should still pair correctly if something
does. Winter's `neutral` was unaffected (dark ink already, light theme) —
measured **15.19:1**, no change needed.

**Muted text floor.** `text-base-content/70` is 4.7:1 on `base-100` — the lightest
tint that still passes AA for body-size text there, and the default for muted
text. It also covers the translucent `bg-base-200/40`–`/60` panel grounds, which
sit within a couple of percent of `base-100`, and `bg-track`/`bg-wash` (both
mixed from `base-content`, so lighter than the `base-200`/`base-300` shades they
replaced). On a solid darker ground — `bg-primary/10`, or text sitting directly
on `bg-track` — **use `/80`** (5.6:1 on `base-300`, the closest stock swatch to
`bg-track`'s 10% mix). `/60` and below (≈3.6:1 on `base-100` and under, anywhere)
are for large text, decorative separators, or non-text marks only — never for
something a reader needs to read at 13–16px.

## Hairlines and fills — `--color-hairline` / `-soft` / `--color-track` / `--color-wash`

Panel borders, row dividers, bar tracks and hover/expanded fills all read from
one family, each a `color-mix(in oklab, var(--color-base-content) N%, transparent)`
defined in `@theme inline` (`app/app.css`) so it re-derives per theme instead of
freezing at build time — see the block comment there. They replaced
`border-base-300`, `border-base-200`, `divide-base-200` and `bg-base-300`
app-wide; `app/lib/hairline-tokens.test.ts` guards against those utilities
coming back. `bg-base-200`/`bg-base-300` remain, but only for the translucent
`/40`–`/60` panel grounds carried over unchanged (PanelCard's `dashed`/`deferred`
tones and similar boxes across review/upload) — a follow-up, not part of this
pass.

| Token | Mix | winter / night vs `base-100` | Role |
| --- | --- | --- | --- |
| `--color-hairline` | 14% | 1.28:1 / 1.36:1 (was 1.22 / 1.06) | panel borders, header/footer rules, nav and header bottom, popovers, table head, chart baseline |
| `--color-hairline-soft` | 8% | 1.15:1 / 1.17:1 | row dividers, `divide-*`, gridlines, menu `<hr>` |
| `--color-track` | 10% | 1.19:1 / 1.23:1 | `MetricBar` track, review-strip segments, category tag chip |
| `--color-wash` | 5% | 1.09:1 / 1.10:1 | row hover, expanded-row ground, preset hover, dropzone dragging, empty-state box |

These are non-text contrast ratios (borders and fills, not body copy) — the
1–1.4:1 range is deliberate, a visible-but-quiet line rather than a loud one.
Night was the forcing case: its old `border-base-300` sat at ~1.06:1, nearly
invisible against `base-100`, because night's `base-300` is *darker* than its
`base-100`.

## Dark theme — daisyUI `night`

`winter` pairs with daisyUI `night`, also pinned by value in a second
`@plugin "daisyui/theme"` block (`prefersdark: true`). It applies two ways:

- **Explicit choice** — the nav's theme menu (Light / Dark / System) writes a
  `theme` cookie; the root loader reads it and server-renders
  `<html data-theme="night">`, so there is no flash. `"system"` clears the cookie.
- **OS-follow** — with no cookie, daisyUI's generated
  `@media (prefers-color-scheme: dark) { :root:not([data-theme]) { … } }` applies
  `night` on its own, no attribute and no blocking script. `@plugin "daisyui"`
  carries `themes: false` so daisyUI's own `dark` theme is not also emitted here.

**No colour deviations — text only.** Unlike winter, every stock `night` text
value clears WCAG AA on the dark ground, so the block is stock daisyUI plus the
same geometry hold as winter (flat, tight corners). Measured 2026-09-10:
`text-primary` as a link on `base-100` 8.3:1, `btn-primary` label 9.2:1. (The
status roles have since been replaced by the semantic scale — see "Status
colours".) This did **not** hold for
non-text contrast: night's stock `base-300` is *darker* than its `base-100`, so
a `border-base-300` hairline measured ~1.06:1 — the gap the hairline tokens
above close.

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

## Category palette — `--cat-*`

The one place in this app where hue carries identity, and the exception the
section above exists to hold the line against. "By category"
(`app/components/dashboard/category-columns.tsx`) is twelve columns ranked by
spend, separated by position and length and labelled directly, so colour never
carries identity alone. It stays as the one cue that holds still across
periods: a category's rank, and with it its position, moves from month to
month; its colour does not.

Consumed only through `CATEGORY_COLOR_VAR` / `UNCATEGORISED` in
[`app/lib/category-visuals.ts`](../app/lib/category-visuals.ts). Like
`--spend-*` these are applied as `var(--cat-…)` on a mark; there is no `bg-*`
utility, and they are never text or surface colours. Token names follow the
taxonomy's category ids (`MEAT_SEAFOOD` → `--cat-meat-seafood`).

### The values

| Token | Hue intent | winter (light) | on `base-100` | night (dark) | on `base-100` |
| --- | --- | --- | --- | --- | --- |
| `--cat-baby` | pink | `63.6% 0.208 358.2` | 3.81:1 | `65.9% 0.272 349.9` | 4.96:1 |
| `--cat-bakery` | terracotta | `61.8% 0.102 45.3` | 3.81:1 | `51.6% 0.100 36.6` | 3.04:1 |
| `--cat-beverages` | teal | `58.6% 0.105 178.1` | 3.96:1 | `54.6% 0.100 177.7` | 3.81:1 |
| `--cat-dairy` | gold | `66.0% 0.139 103.3` | 3.07:1 | `55.4% 0.116 101.6` | 3.77:1 |
| `--cat-deli` | roast brown | `44.7% 0.106 59.0` | 7.81:1 | `63.0% 0.101 53.0` | 4.94:1 |
| `--cat-nutrition` | lime | `58.1% 0.14 130` | 4.09:1 | `66.5% 0.14 129.8` | 6.09:1 |
| `--cat-frozen` | rose | `66% 0.119 340` | 3.30:1 | `60.4% 0.12 339.9` | 4.32:1 |
| `--cat-meat-seafood` | crimson | `49.7% 0.168 12.2` | 6.66:1 | `58.7% 0.209 6.1` | 3.84:1 |
| `--cat-pantry` | olive | `53.4% 0.116 109.8` | 5.09:1 | `66.7% 0.146 110.2` | 6.00:1 |
| `--cat-produce` | green | `44.1% 0.100 158.1` | 7.34:1 | `66.6% 0.136 161.5` | 6.25:1 |
| `--cat-snacks` | plum | `46.9% 0.120 319.6` | 7.31:1 | `54.6% 0.246 325.6` | 3.15:1 |
| `--cat-other` | violet | `52.0% 0.278 293.7` | 6.45:1 | `53.9% 0.269 292.3` | 3.04:1 |
| `--cat-uncategorised` | — (achromatic) | `58% 0.012 255.8` | 4.26:1 | `56% 0.014 255.8` | 3.84:1 |

Every value clears the `dataviz` gates that apply per colour: OKLCH lightness
inside the mode's band (0.43–0.77 light, 0.48–0.67 dark), chroma ≥ 0.10, and
≥ 3:1 against that theme's `base-100`. Night keeps each category within 8° of
its winter hue, so this is one palette lifted onto the dark surface rather than
two palettes.

`base-100` is the surface these were validated against because that is what the
category chart's panel sits on. The lighter winter token `--cat-dairy`
(2.85:1) falls just under 3:1 on `base-200`, so the `/dev/flow-c` gallery — whose own ground is a wash tint —
previews the chart on a `base-100` block.

No category sits on the theme's blue. `--color-primary` (hue ≈258 in winter, ≈233 in
night) marks selected and running state and the comparison columns in "Monthly
spending", so a category bar in that band read as primary. Nutrition (lime, ≈130°)
and Frozen (rose, ≈340°) were moved out of the 205–285° band; both lose some
separation from their new neighbours (worst pair ≈0.55 of the floor, against ≈1.0
for the blues), which the chart's labels and glyphs already cover.

### Which pairs the palette has to separate

All of them. The columns are ranked by spend, so any two categories can end up
side by side from one period to the next. The search
(annealing over hue window, lightness and chroma per category) maximises the
worst pair over **all 66 pairs**, each scored as the worse of CVD ΔE / 6 and
normal ΔE / 12. CVD is protanopia and deuteranopia simulated with
Machado-Oliveira-Fernandes 2009 at severity 1.0 — the same model
`validate_palette.js` uses, with its thresholds. Measured on the shipped values
with `validate_palette.js --pairs all`:

| Pairlist | worst CVD ΔE | worst normal ΔE | validator |
| --- | --- | --- | --- |
| all pairs, winter | 6.4 (Bakery / Beverages) | 12.8 (Bakery / Dairy) | CVD WARN (floor band), normal FAIL |
| all pairs, night | 5.8 (Bakery / Dairy) | 11.7 (Baby / Meat & Seafood) | CVD FAIL, normal FAIL |

For comparison, the eleven-colour palette this replaced — searched for a donut's
ring neighbours, not all pairs — measured 5.7 / 11.4 (winter) and 5.2 / 10.2
(night) on the same pairlist.

All pairs fails the normal-vision floor in both modes, **by construction, and
that is not a defect to fix**: the skill caps all-pairs forms at about three
series, and no re-stepping makes twelve colours pairwise-distinct. It is
acceptable because the chart never asks colour to tell two categories apart on
its own:

- **Bars never touch.** Each is 60% of its column (at most 48px), so at least
  two-fifths of a column of panel ground separates any two fills.
- **Every column is labelled on the mark:** its share over the bar, a short
  name wherever the columns are wide enough, and the full name, amount and share in the tooltip on hover and on keyboard focus.
  Below `sm` the chart is a ranked list printing the full name, amount and share
  on every row.

Those are the secondary encoding the validator's floor band asks for.

### The uncategorised column is hatched, not grey

`--cat-uncategorised` is achromatic on purpose — the remainder is not a
category and must not read as one. For the same reason it is always the **last**
column, whatever its size, rather than ranked among the categories. But grey is
the one value that cannot be told from the teal/green end under simulated
protanopia at *any* lightness (against the shipped values its worst CVD ΔE is
0.9 winter / 1.9 night, both against `--cat-beverages`). So the chart draws that
column — and a category id the taxonomy no longer knows, which wears the same
grey — as a 45° hatch rather than a flat fill: texture, the same channel
`ColumnChart` uses for the in-progress month, which survives both a
colour-blind check and greyscale.

### Re-running the search

[`scripts/derive-category-palette.mjs`](../scripts/derive-category-palette.mjs)
is the search, vendored so the table above is reproducible rather than merely
recorded:

```
node scripts/derive-category-palette.mjs light   # hues, lightness, chroma
node scripts/derive-category-palette.mjs night   # night, on light's hues
```

Light goes first: it decides the hues, and night is derived from them. Paste
light's output into `app/app.css` and into the script's own `LIGHT` constant,
then run night. Annealing starts at random, so runs differ; the shipped night
values are the best of three runs (0.973, against 0.964 and 0.955), light is a
single run (1.069). Check either result with the `dataviz` skill's own
`validate_palette.js --pairs all` — that tool has the final say — passing the
hexes and the theme's `base-100` as the surface.

Changing one token by hand invalidates every row of both tables above. Adding a
category means a hue window for it in the script and a full re-derivation of
both modes.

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
ordinal in `review-item-row.tsx` and the file-extension chip in `file-thumb.tsx`. The
dashboard had drifted to seven more (chart ticks, month labels, the category tag); they
are all on `text-xs` now, and `app/lib/spacing-rhythm.test.ts` keeps `text-2xs` off the
dashboard, the nav, and the upload and review flows, except those two sites.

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

**daisyUI re-declares `color`, too, and that one bites inside an `alert`.** `.btn`
sets `color: var(--btn-fg)` and `.btn-ghost` sets it to `--color-base-content` outright —
the *page's* ink. A filled alert (`alert-success`, `alert-error`, …) switches its own text
to the matching `*-content`, so a button dropped inside one is painted in a colour chosen
for a different background. The toast's close button measured **1.15:1** on night's
`success` fill that way. The fix is `text-current` on the button, so it inherits the
alert's ink (10.4:1 night, 9.6:1 winter) — Tailwind's colour utilities are unlayered
inside `@layer utilities` while daisyUI's component rules sit in a sublayer, so the
utility wins with no `!important`. Any control inside a **filled** alert needs it. The
app's alerts are all `alert-soft` now (status is never a solid fill), where the same
`text-current` keeps the control in the tone's ink rather than the page's; a tinted
`bg-{role}/10` wash keeps `base-content` and does not need it.

### Filter controls

The `/receipts` search box, the dashboard date-range trigger and the "All categories"
select share one quiet field look: a field border, regular `text-sm`, `h-8` (32px).
`input-sm`/`select-sm` already land there via the sizing block above; the date-range
trigger is a plain `<button>`, not an `input`/`select`, so it reads the same geometry
off daisyUI's own field variables through the `field-trigger` utility in `app/app.css`
instead. `focus-ring` covers its keyboard focus, replacing the input focus style it
opts out of by not being a real `.input`.

### Text link

An inline action inside running text — the review Items footer's "Add item", the
receipt-detail "Edit to fix" — uses the `text-link` utility: inherited colour and
weight, a hairline underline that solidifies to the current colour on hover,
`focus-ring` for keyboard focus. It is the store table's link look, pulled into a
shared recipe. `link-primary` (blue, bold) isn't used in any app route; the `/dev/flow-a`
gallery has leftovers from before this pass and is left alone.

A standalone back link ("← Receipts", "Back to dashboard") keeps its own muted
`text-base-content/70` with underline-on-hover look — it is not running prose, so it
does not switch to `text-link`.

## Spacing — the 4px grid

Tailwind's scale as it ships: `1` = 4px, `2` = 8px, `4` = 16px, `6` = 24px, `8` =
32px, … The minor-third spacing ramp is deliberately **not** adopted.

**Every padding, margin, gap, inset and size is a multiple of 4px** — `p-*`, `m-*`,
`gap-*`, `space-*`, `inset-*` / `top-*` / `left-*`, `size-*`, and `h-*` / `w-*` on
icons, bars and marks. That rules out Tailwind's fractional steps: no `1.5`, `2.5`,
`3.5` (6 / 10 / 14px), and no quarter steps. Arbitrary values follow the same rule in
rem (`1.75rem`, not `1.6rem`).

- **The one exception is `0.5` (2px), and only as an optical nudge:** vertical padding
  inside a chip or pill, and the gap between a nav link and its underline.
- **When two siblings need matching heights** — a panel header with a bare title beside
  one with a 32px `select-sm` — give both a grid-aligned `min-h-*` rather than
  fractional padding.
- **An off-grid class already in the code is a bug to fix, not a precedent.**

`app/lib/spacing-rhythm.test.ts` fails on a fractional step (and on `text-2xs` outside
its two sanctioned sites) in the dashboard route, `app/components/dashboard/`, the app
nav and its menus, `app/routes/upload.tsx` and `upload.review.tsx`, and
`app/components/upload/`, `app/components/review/` and `app/components/ui/`; the `0.5`
nudges and `text-2xs` sites it allows are listed there by file.

## Dashboard panels

`/dashboard` is four peer `PanelCard`s in a **2×2 grid from `lg`** — By category | By
subcategory, then By store | By month — stacked in that order below `lg`
(`app/routes/dashboard.tsx`). Rows keep the grid's default `items-stretch`, so two
panels side by side are always one height. The nav's content, the sticky "Spending"
header and the grid share one centred `max-w-7xl` column, so their left and right
edges line up.

| Element | Recipe |
| --- | --- |
| Panel title | `h2`, `text-base font-medium` (16 / 500). One weight for every panel. |
| Header row | `min-h-14 px-5 py-2 items-center` — 56px with a bare title or a 32px `select-sm`, so the header rules of side-by-side panels align. `py-3` would make the select's header 57px (32 + 24 + the 1px rule). |
| Meta / caption | `text-xs text-base-content/70`, sans. Hidden when the panel has no data. |
| Header control label | `text-sm` ("Filtered by"); its toggle button `btn-sm`. |
| Row label | `text-base`, regular (16 / 400) — subcategory and store names. |
| Row figure | `text-sm font-mono tabular-nums` (14) — amounts, counts, shares. |
| Tag chip | `text-xs` on `bg-track`, `/80` ink, a fixed `h-5`. |
| Chart ticks | `text-xs font-mono`; month and year labels `text-xs` sans, years `/70`. |
| Chart tooltip | `ChartTooltip` (`chart-tooltip.tsx`), shared by both column charts: inverted ink, a `text-xs /80` title over a `text-sm` mono figure, on hover and keyboard focus. |
| Category columns | An `h-52` plot with `top-5` headroom for the tallest bar's share label (`text-xs` mono `/70`); under each bar a 20px glyph and a `text-xs` short name. The body comes to 296px with `py-5`, `PanelEmpty`'s floor. |
| Month columns | By month (`column-chart.tsx`) runs over the months up to the period's end, by quarter past two years. The plot, band and label row share one grid template: a month or quarter is `minmax(0,1fr)`, and a folded run of empty months is `minmax(2rem,0.6fr)` with a skewed `h-3 w-2` break mark across the baseline in `base-content/60`, the lightest step that clears 3:1 in both themes (3.6:1 winter, 4.7:1 night). `monthly-trend.ts` decides the labels: every slot up to 12; past that, every other month from `sm` (Jan / Apr / Jul / Oct below it), with folds unlabelled. A year sits under the first label and wherever the year changes, giving way to a year in the very next slot; a window inside one calendar year has no year line at all, since there is no boundary to mark and the meta line names the year. A fold's two month names outgrow its slot in a plot under 32rem (the 380px half panel at 1024px), so it falls back on its initials, `M–A`. Tooltips use `responsiveTooltipAlign`, since this is the one chart with tooltips on a phone: there the right third pins to its right edge. The body is 296px at every width and slot count. |
| Page total | In the sticky header between "Spending" and the period picker: `text-2xl sm:text-3xl font-mono font-semibold`, plus a `text-xs /70` "total · 3 receipts · 12 items" caption from `md`. Its own row below `sm`. It is By category's total, so it equals the sum of the columns. |
| Body inset | `px-5`, the header's own inset, so a title and its content start at one x. Lists `py-2`, tables `py-3`, charts `py-5`. |

**Mono only for numbers.** Plex Mono is for figures a reader compares down a column —
amounts, counts, shares, axis ticks. Captions, names, month labels and eyebrows are
sans, even when they contain a number ("3 receipts · 12 items").

**Empty state.** A panel with nothing to show for the period keeps its title, drops its
meta and renders `PanelEmpty` (`panel-card.tsx`) as its body: centred `text-base /70`
copy, `flex-1` inside the panel's flex column, never shorter than its `min-h`. With a
56px header on every panel, an empty period shows frames of one size rather than four
different collapses. Every panel's empty branch goes through `PanelEmpty`.

**Focus.** Custom controls use the two utilities in `app/app.css`, a 1px solid
`base-content` outline on `:focus-visible` only:

- `focus-ring` (offset 1px) for chart columns, nav links and text links;
- `focus-ring-inset` (offset −1px) for full-bleed rows and menu items, whose outer edge
  sits flush with a panel or popover border.

Every other focusable element gets the same 1px width: a base `:focus-visible` rule
covers controls with no ring of their own (instead of the browser's blue `auto` ring),
and daisyUI's controls (`btn`, `input`, `select`, `checkbox`, `toggle`, `tab`, `link`, …)
are narrowed from their 2px. daisyUI keeps its own offset and colour.

## Radius — 2 / 4 / 6 / 8px

`rounded-sm` 2px · `rounded-md` 4px · `rounded-lg` 6px · `rounded-xl` 8px
(`rounded-2xl` also 8px — the ceiling). daisyUI components use their own
`--radius-field` (4px) / `--radius-box` (8px) / `--radius-selector` (4px — square
checkboxes, 4px badges; never a pill, so a checkbox can't read as a radio).

## Elevation — 3 steps

`shadow-sm` / `shadow-md` / `shadow-lg`, offsetY == blur (4 / 8 / 16px). daisyUI's
own `--depth` is 0 (flat), so reach for these explicitly when a surface needs to
lift. The tint is a runtime var (`--shadow-tint-*`), not a literal, because
Tailwind inlines `@theme` values into each utility: winter tints with the
`base-content` navy at low alpha, night with near-black at a stronger alpha (a
hue-tinted shadow disappears on the dark ground). Set per theme in `app.css`.

## Transient confirmations — `Toast`

The outcome of something the user just did and has already navigated away from —
"Receipt saved", "Receipt discarded" — is a `Toast` (`app/components/ui/toast.tsx`),
never a `Panel` in the flow: an in-flow banner pushed the whole page down on arrival
and then sat there for the rest of the session. daisyUI's own `toast` positioner
(fixed, bottom-right) plus `alert` for the body, `shadow-lg` for the lift, `z-50` to
clear the nav, and an `<output>` so the message is announced politely without taking
focus. It dismisses itself after 6s — held while it is hovered or holds focus, so
reading it or tabbing to its `X` never races the timer (WCAG 2.2.1; the reasoning is
on `TOAST_DURATION_MS`).

Its close button carries `text-current` so it inherits the alert's own ink rather
than the page's. See § "daisyUI components" above.

Every tone is `alert-soft` — a status is never a solid fill (see "Status colours").
`success` (`alert-soft alert-success`) for an affirmative outcome, `neutral`
(`alert-soft`) for one that merely happened — a discard is not a win; `warning` and
`error` for the transient failures that stay up until dismissed.
Anything the user has to *act* on, or read at leisure, stays a `Panel` or an
in-flow `alert`, because a toast is gone in six seconds.

## Badges and banners — `Badge`, `Banner`

`Badge` (`app/components/ui/badge.tsx`) is a status word beside other content —
a file's scan state, a receipt line's "Not food" flag, a totals-match
verdict. `Banner` (`app/components/ui/banner.tsx`) is the in-flow cue shape —
icon, title, one detail line, actions — for something the user has to read or
act on where it happened, rather than in a `Toast`. Both replaced ad-hoc
markup that had drifted apart on size, radius, padding and icon presence
across call sites; see § "Status colours" for the tone rule both follow
(soft tint, role-coloured ink, never a solid fill).

**`Badge` tones:** `neutral` / `info` / `success` / `warning` / `danger`, one
size (`badge-sm`), one 12px icon slot. "Checking…" is `tone="neutral"` with a
spinner passed as `icon`, not its own tone — a spinner is a mechanism, not a
status. `danger` maps to daisyUI's `badge-error`; named `danger` here (and in
`Banner`) to keep it distinct from a JS/HTTP "error", and reserved for a
badge that means the thing actually failed.

**`Banner` tones:** `success` / `info` / `warning` / `danger` for a status,
plus `neutral` for a banner that states a fact or constraint rather than a
status (the review flow's small-screen note). Icon → tone, by convention:

| Tone | Icon |
| --- | --- |
| `success` | a filled check-circle glyph (no call site yet — add one to `app/components/icons.tsx` when the first `tone="success"` `Banner` needs it) |
| `info` | `InfoIcon` |
| `warning` | `WarningIcon` |
| `danger` | `XCircleIcon` |
| `neutral` | `InfoIcon` (muted) |

Icons are Phosphor, bold weight (the app's one stroke weight, set in
`app/components/icons.tsx`), sized `h-5 w-5` in a `Banner` and `h-3 w-3` /
`h-4 w-4` elsewhere — round caps and joins, `currentColor`, ≈1.5px stroke at
16px. One radius (`rounded-box`) and padding (`px-5 py-4`) for every banner,
one button size (`btn-sm`) for its actions. A non-destructive action is
`btn-outline` or `btn-ghost` — never a solid tone colour (`btn-warning` etc.),
which reads as more consequential than "leave it" or "add a line" is; a
genuinely destructive action (discard) stays solid `btn-error` regardless of
the banner's own tone.

The review flow's item-row status ring (`ReviewItemRow`'s `TONE_CIRCLE`) uses
a `border-[1.5px]` ring to match the icons' own stroke weight, rather than
Tailwind's 1px default `border`.

## Sticky layout

The app nav (`app/routes/app/layout.tsx`) is a fixed `h-14` at every width and
scrolls away with the page. The bar and its rule span the viewport, but its
content sits in an inner `mx-auto max-w-7xl` column — the dashboard's — so on a
wide screen the wordmark and the user menu line up with the "Spending" header and
the panel edges. Only the dashboard header is sticky: `sticky top-0`, sitting
below the nav at rest and pinning to the viewport edge once the nav has scrolled
off. z-order: **dashboard header `z-30`, page loading bar `z-40`, date-range popover and toast `z-50`** — both are the top layer, and they can
meet there: the popover is `absolute` under the header and scrolls, the toast is
`fixed` to the viewport's bottom-right, so on a short screen an open popover can
reach it. The dashboard renders the toast after the page for that reason, so at
the shared step the later element — the transient one — paints over.

The page loading bar (`PageLoadingBar`) is a zero-height sticky strip right after
the nav, so it pins to the top edge over the dashboard header once the nav has
scrolled away. See § "Loading states".

## Loading states — one rule

Three kinds of wait, three answers. Decide which one a new screen is in before giving
it any spinner of its own:

- **A move to another page** shows the app's one loading bar: daisyUI's indeterminate
  `progress`, 2px, on the nav's bottom edge (`app/components/page-loading-bar.tsx`).
  It fades in only after 150ms, so a fast page or one from the loader cache shows
  nothing. The nav tab for that page gets its active underline at 40% (`border-primary/40`)
  straight away. Upload is a button, not a tab, so it gets no underline, and nor
  does the ☰ menu, which closes on the tap; the bar covers both. Under reduced motion the bar stays still and fills the width.
- **A reload of the same page** (a new period, a search, Load more) keeps that page's own
  in-place state and shows no bar: the dashboard dims its panels, and `/receipts`
  turns its Load more button into "Loading…".
- **A form submission** keeps its own button busy (`loading loading-spinner`), through
  the redirect that ends it, and shows no bar either.

"Same page" means the same pathname, whatever the search says. The rule is one pure
function, `pageChangeTarget` in `app/lib/app-shell.ts`, and both the bar and the tab
read it, so a page never shows two loading states at once.
