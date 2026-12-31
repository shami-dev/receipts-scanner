# Design tokens

All tokens live in [`app/app.css`](../app/app.css) and the two files it imports from
[`app/styles/`](../app/styles). Build UI by selecting from these only; add a token (and
update this doc) when a genuine gap appears.

## Roles — for the menu, toasts and every redesigned page

The app is being redesigned page by page. A redesigned page uses the roles in
[`roles.css`](../app/styles/roles.css); each has a value per theme, so no page needs a
`night:` rule of its own. The rest of this doc covers the pages whose turn hasn't come.

| Role | For |
| --- | --- |
| `bg-page`, `bg-card`, `bg-quiet`, `bg-band` | The ground, what lies on it, a pale fill, a strip across |
| `text-ink` | Headings, figures, chosen things (`bg-ink` with `text-card`). Text around them is `text-base-content` |
| `text-primary-ink` | Links. `primary` itself is a fill |
| `bg-danger`, `text-danger-ink` | Deleting, and what went wrong |
| `border-rule` | The edge of a field or a plain button |
| `bg-food-*` | The eight food groups, always beside a name, never as text |

[`shell.css`](../app/styles/shell.css) has the shapes: `bg-paper` with `paper-teeth-top` /
`-bottom`, `paper-slot`, `paper-rule`, `paper-feed-up` / `-down`, and `rounded-key` (10px) for
anything a thumb presses. Breakpoints: `wide` (700px, the menu moves into the header) and
`desk` (1000px). Icons are `line-icons.tsx`; pictures are SVG files in `app/assets/pictures/`.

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
`app/components/dashboard/` (`DashboardFrame`, `SpendingSlip`, `SlipComparison`, `SubcategoryList`, `StoreList`,
`MonthlySpendingSection`, `ChartTooltip`), over two shared ones in `app/components/ui/` (`ReceiptSlip`, `ListSection`),
with a dev-only gallery at `/dev/flow-c`. The layout has moved on since that audit: § "Dashboard" below is the current one.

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

- **`primary-content` is white.** On stock winter's blue (`#0069ff`) that is 4.7:1;
  stock's pale blue label was 3.6:1, under AA. As a link the blue falls short on a tint,
  so links are `text-primary-ink` (`#0056d1`, 6.5:1).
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
| `--color-track` | 10% | 1.19:1 / 1.23:1 | store bar and progress tracks, filter and category chips |
| `--color-wash` | 5% | 1.09:1 / 1.10:1 | row hover, expanded-row ground, preset hover, dropzone dragging, empty-state box |

These are non-text contrast ratios (borders and fills, not body copy) — the
1–1.4:1 range is deliberate, a visible-but-quiet line rather than a loud one.
Night was the forcing case: its old `border-base-300` sat at ~1.06:1, nearly
invisible against `base-100`, because night's `base-300` is *darker* than its
`base-100`.

## Dark theme — daisyUI `night`

`winter` pairs with daisyUI `night`, also pinned by value in a second
`@plugin "daisyui/theme"` block (`prefersdark: true`). It applies two ways:

- **Explicit choice** — Appearance in the account menu (Light / Dark / System) writes a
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
section above exists to hold the line against. The dashboard's slip
(`app/components/dashboard/spending-slip.tsx`) has a row per category ranked by
spend, each with its swatch, and a barcode under them whose stripes take each
category's colour for its share of the width. The rows are labelled directly and
the barcode is decoration, in the rows' order, so colour never
carries identity alone ("Top subcategories" marks each row with its parent's
swatch). It stays as the one cue that holds still across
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
| `--cat-pantry` | amber brown | `53.4% 0.116 78` | 5.26:1 | `66.7% 0.146 78` | 5.81:1 |
| `--cat-produce` | green | `44.1% 0.100 158.1` | 7.34:1 | `66.6% 0.136 161.5` | 6.25:1 |
| `--cat-snacks` | plum | `46.9% 0.120 319.6` | 7.31:1 | `54.6% 0.246 325.6` | 3.15:1 |
| `--cat-other` | violet | `52.0% 0.278 293.7` | 6.45:1 | `53.9% 0.269 292.3` | 3.04:1 |
| `--cat-uncategorised` | — (achromatic) | `58% 0.012 255.8` | 4.26:1 | `56% 0.014 255.8` | 3.84:1 |

Every value clears the `dataviz` gates that apply per colour: OKLCH lightness
inside the mode's band (0.43–0.77 light, 0.48–0.67 dark), chroma ≥ 0.10, and
≥ 3:1 against that theme's `base-100`. Night keeps each category within 8° of
its winter hue, so this is one palette lifted onto the dark surface rather than
two palettes.

Pantry is set by hand: hue 78 rather than the olive (≈110) the search produced, which
sat too close to Nutrition's lime. The search script's Pantry window still covers only
olive, so a re-run would bring it back. At hue 78 both values fall just outside sRGB,
so its two ratios are for the clipped colour.

`base-100` is the surface these were validated against. In light mode the slip is that
same white. The night slip is lighter than night's `base-100`, so ratios on it are lower: Bakery
(2.58:1) and Snacks (2.66:1) fall under 3:1 there. Their swatches sit beside a printed name,
amount and share, so nothing depends on seeing them. The lighter winter token `--cat-dairy`
(2.85:1) falls just under 3:1 on `base-200`, so the `/dev/flow-c` gallery — whose own ground is a wash tint —
previews the chart on a `base-100` block.

No category sits on the theme's blue. `--color-primary` (hue ≈258 in winter, ≈233 in
night) marks links and the selected period, so a category swatch in that band would read
as primary. Nutrition (lime, ≈130°)
and Frozen (rose, ≈340°) were moved out of the 205–285° band; both lose some
separation from their new neighbours (worst pair ≈0.55 of the floor, against ≈1.0
for the blues), which the chart's labels and glyphs already cover.

### Which pairs the palette has to separate

All of them. The rows are ranked by spend, so any two categories can end up
next to each other from one period to the next. The search
(annealing over hue window, lightness and chroma per category) maximises the
worst pair over **all 66 pairs**, each scored as the worse of CVD ΔE / 6 and
normal ΔE / 12. CVD is protanopia and deuteranopia simulated with
Machado-Oliveira-Fernandes 2009 at severity 1.0 — the same model
`validate_palette.js` uses, with its thresholds. Computed on the shipped values
with the script's port of that validator:

| Pairlist | worst CVD ΔE (floor 6) | worst normal ΔE (floor 12) |
| --- | --- | --- |
| all pairs, winter | 4.2 (Nutrition / Pantry) | 9.5 (Deli / Pantry) |
| all pairs, night | 3.4 (Deli / Nutrition) | 7.3 (Deli / Pantry) |

For comparison, the eleven-colour palette this replaced — searched for a donut's
ring neighbours, not all pairs — measured 5.7 / 11.4 (winter) and 5.2 / 10.2
(night) on the same pairlist.

All pairs fails the normal-vision floor in both modes, **by construction, and
that is not a defect to fix**: the skill caps all-pairs forms at about three
series, and no re-stepping makes twelve colours pairwise-distinct. It is
acceptable because the chart never asks colour to tell two categories apart on
its own:

- **Swatches never touch.** Each is in its own row. The barcode's groups do sit side
  by side, with a gap between them, but it repeats the rows and is hidden from a
  screen reader.
- **Every row is labelled:** name, amount and share are printed at every width,
  with nothing waiting on a hover.

Those are the secondary encoding the validator's floor band asks for.

### The uncategorised swatch is hatched, not grey

`--cat-uncategorised` is achromatic on purpose — the remainder is not a
category and must not read as one. For the same reason it is always the **last**
row, whatever its size, rather than ranked among the categories. But grey is
the one value that cannot be told from the teal/green end under simulated
protanopia at *any* lightness (against the shipped values its worst CVD ΔE is
0.9 winter / 1.9 night, both against `--cat-beverages`). So the slip draws that
swatch — and a category id the taxonomy no longer knows, which wears the same
grey — as a 45° hatch rather than a flat fill: texture, the same channel
"Monthly spending" uses for a period still running, which survives both a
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
is why it is restricted to marks. Only one shipping site uses it: the file-extension chip
in `file-thumb.tsx`. The
dashboard had drifted to seven more (chart ticks, month labels, the category tag); they
are all on `text-xs` now, and `app/lib/spacing-rhythm.test.ts` keeps `text-2xs` off the
dashboard, the nav, and the upload and review flows, except that site.

### daisyUI components

daisyUI sizes its own components with hardcoded rem literals that ignore these tokens —
`btn-sm` is 12px, `input-sm` 12px, `badge-xs` 10px, an unsized `.btn` 14px, `btn-lg` 18px.
A block at the end of `app/app.css` re-maps every one of them onto the scale, so
`btn`/`input`/`select`/`badge`/`tab`/`alert`/`card-body`/`fieldset` now land on token
values. Those overrides are zero-specificity `:where()` rules, so an explicit `text-*`
utility on the element still wins when you need to escape.

On touch screens (`pointer: coarse`) `input-sm` and `select-sm` are 16px instead of 14px:
iOS zooms the page into any focused field with smaller text and doesn't zoom back out. Don't
put a `text-*` utility under 16px on a text field or a `<select>`, as it would win over that
rule.

**daisyUI re-declares `color`, too, and that one bites inside an `alert`.** `.btn`
sets `color: var(--btn-fg)` and `.btn-ghost` sets it to `--color-base-content` outright —
the *page's* ink. A filled alert (`alert-success`, `alert-error`, …) switches its own text
to the matching `*-content`, so a button dropped inside one is painted in a colour chosen
for a different background. A close button measured **1.15:1** on night's
`success` fill that way. The fix is `text-current` on the button, so it inherits the
alert's ink (10.4:1 night, 9.6:1 winter) — Tailwind's colour utilities are unlayered
inside `@layer utilities` while daisyUI's component rules sit in a sublayer, so the
utility wins with no `!important`. Any control inside a **filled** alert needs it. The
app's alerts are all `alert-soft` now (status is never a solid fill), where the same
`text-current` keeps the control in the tone's ink rather than the page's; a tinted
`bg-{role}/10` wash keeps `base-content` and does not need it.

### Filter controls

The `/receipts` search box and the date-range trigger share one quiet field look: a field border, `text-sm`, `h-8` (32px), 44px tall below
`sm`. The search box's text is 16px on touch screens. `input-sm` already lands there via the
sizing block above; the trigger is a plain `<button>`, not an `input`, so it reads the
same geometry off daisyUI's own field variables through the `field-trigger` utility in
`app/app.css` instead (and sets its label `font-semibold`). `focus-ring` covers its
keyboard focus, replacing the input focus style it opts out of by not being a real `.input`.

### Text link

An inline action inside running text — the review Items footer's "Add item", the
receipt-detail "Edit to fix" — uses the `text-link` utility: inherited colour and
weight, a hairline underline that solidifies to the current colour on hover,
`focus-ring` for keyboard focus. The one blue link in the app is the dashboard's
"View all prices"; the `/dev/flow-a` gallery has leftovers from before this pass
and is left alone.

A standalone back link ("← Receipts", "Back to dashboard") keeps its own muted
`text-base-content/70` with underline-on-hover look — it is not running prose, so it
does not switch to `text-link`.

### Whole-row links

A row that holds other controls, or whose link is only part of it, takes
`row-link-host`, and its one link takes `row-link`, which stretches the link over the
row. The hover wash and focus ring are the row's; a control beside the link needs
`relative z-10`.

A row in a list with no box around it — the dashboard's — is the `<a>` or `<button>`
itself with `row-wash`: the same wash and ring, reaching 8px past the text on both sides
so neither ends up touching it. A `<tr>` can't be a link, so its one link takes
`row-link row-wash-link` and the row `relative isolate`.

## Spacing — the 4px grid

Tailwind's scale as it ships: `1` = 4px, `2` = 8px, `4` = 16px, `6` = 24px, `8` =
32px, … The minor-third spacing ramp is deliberately **not** adopted.

**Every padding, margin, gap, inset and size is a multiple of 4px** — `p-*`, `m-*`,
`gap-*`, `space-*`, `inset-*` / `top-*` / `left-*`, `size-*`, and `h-*` / `w-*` on
icons, bars and marks. That rules out Tailwind's fractional steps: no `1.5`, `2.5`,
`3.5` (6 / 10 / 14px), and no quarter steps. Arbitrary values follow the same rule in
rem (`1.75rem`, not `1.6rem`).

- **The one exception is `0.5` (2px), and only as an optical nudge:** vertical padding
  inside a chip or pill, the gap between a nav link and its underline, and lining a
  checkbox, badge or icon up with the first line of its text.
- **When two siblings need matching heights** — a panel header with a bare title beside
  one with a 32px `select-sm` — give both a grid-aligned `min-h-*` rather than
  fractional padding.
- **An off-grid class already in the code is a bug to fix, not a precedent.**

`app/lib/spacing-rhythm.test.ts` fails on a fractional step (and on `text-2xs` outside
its two sanctioned sites) in the dashboard route, `app/components/dashboard/`, the app
menu (`app/components/shell/`), `app/routes/upload.tsx`, and
`app/components/upload/`, `app/components/review/` and `app/components/ui/`; the `0.5`
nudges and the `text-2xs` site it allows are listed there by file.

## Dashboard

One receipt slip leads `/dashboard`: the period's total, how it compares, and where the
money went. Everything else is a plain list. From `lg` the slip sits in a tinted column
(`bg-slip-ground`, `base-300`, bled to the window's left edge) with the lists on
`base-100` beside it; below `lg` it is stacked above them on the same tint. The page
is one centred `max-w-7xl` column. `DashboardFrame` is that
layout, and `ListColumns` puts Top subcategories and Where you shopped side by side
wherever each gets 18.75rem.

**Receipt slip** (`ui/receipt-slip.tsx`) — a sheet with two torn edges, Plex Mono
throughout, in sentence case. `SlipRule` is its dashed rule. At night it is lifted dark
paper, not a white sheet.

| Token | winter / night on `slip-paper` | Role |
| --- | --- | --- |
| `slip-ink` | 11.8:1 / 12.3:1 | text, this period's bar |
| `slip-muted` | 6.0:1 / 7.3:1 | counts, dates, shares, the earlier period's figures |
| `slip-past` | 2.2:1 / 2.7:1 | the earlier period's bar; its amount is printed beside it |
| `--slip-rule` | 3.0:1 / 3.1:1 | dashed rules |

| Element | Recipe |
| --- | --- |
| Page total | `text-4xl sm:text-5xl font-semibold`, centred, with receipts · items under it. The dates join them only where nothing else on the page gives them. |
| Comparison | A sentence and two bars (`SlipComparison`). Bar labels sit beside the bars, or above both when either is over 12 characters. Receipt counts and exact dates are in a box on hover, focus or tap, and always read out. With nothing to compare, one sentence says why. |
| Category row | A button: swatch, name, share, amount without its €. It filters Top subcategories; the active one takes the wash and semibold, the other swatches and stripes fade. The total is what was paid; where the items come to more, a last "Discounts and refunds" row takes the rest off. |
| List section | `ListSection` (`ui/list-section.tsx`): a `text-base font-semibold` `h2` over a hairline, rows of 44px or more with a hairline under each, no box. |
| Row figure | `text-sm font-mono tabular-nums` — amounts and shares. |
| Header control | "All categories" (`CategoryFilterMenu`): plain text with a chevron, 44px tall. |
| Monthly spending | Last 6 months only: a column per month (`monthly-spending.tsx`) at the head of the lists. A month still running is hatched. |
| Prices | A table of up to six products, or three short rows where its column is under 32rem. Every sparkline covers the same months. |

**Mono only for numbers.** Off the slip, Plex Mono is for figures a reader compares down a
column — amounts, counts, shares, axis ticks. Captions, names, month labels and eyebrows
are sans, even when they contain a number. A slip is mono all through, like the till
receipt it stands for.

**Empty states.** A period with no receipts keeps the slip (€0.00 and its dates) and the
list titles, each over one muted sentence (`ListEmpty`). Before the first receipt, the
page is a blank slip with the way to upload one (`FirstReceiptSlip`). Prices shows
skeleton rows while it streams in, and isn't drawn at all when it has nothing or fails.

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

A slip of coloured paper printed by the menu's bar (`app/components/ui/toast.tsx`): up out
of the bottom one on a phone (out of the save bar on the two editors), down out of the
header from 700px. For the outcome of something the user just did, never for what they have
to read at leisure or what belongs next to a field: that stays on the page.

- `success` (green) and `neutral` (slate: it happened, but isn't a win) close after 6
  seconds. The barcode at the foot is the timer, and waits while a finger, the mouse or the
  keyboard is on the slip (WCAG 2.2.1).
- `warning` (amber: have a look) and `error` (red: it failed) stay until closed.
- The colours are the same in both themes, and the one solid use of a status colour.
- Give it a `picture`, a `title` without a full stop, and if needed one `text` sentence and
  one `action`. `toastWords` splits a message written elsewhere.
- One shows at a time, the newest first; the next peeks out behind it (`toast-queue.ts`).
  `patient` lets the others go first and stays until closed: the email notice.
- Across a redirect: `redirectWithToast` and `FlashToast`.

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

`AppFrame` (`app/components/shell/app-frame.tsx`) draws the header and the phone's bottom
bar. Under 700px the header scrolls away and the bar stays; from 700px the header stays and
there is no bar. The two receipt editors have their own bar in its place (`hasOwnBar`).

Anything pinned reads what the bars cover from the root: `top-(--head)`, `bottom-(--foot)`.
A page as tall as the window is `100dvh - var(--bars)`. Never write 56 or 64px yourself.

Stacking: a page's own pinned parts up to `z-30`, the bars 40, toasts 45, the dimmer 50, the
bar whose menu is open 60, the loading line 70. Modal dialogs are in the top layer.

## Loading states — one rule

Three kinds of wait, three answers. Decide which one a new screen is in before giving
it any spinner of its own:

- **A move to another page** shows the app's one loading bar: a coloured barcode rolling by
  along the top of the window (`app/components/page-loading-bar.tsx`). It fades in only
  after 150ms, so a fast page or one from the loader cache shows nothing. The link to that
  page gets its mark at 40% straight away. Under reduced motion the bars stand still.
- **A reload of the same page** (a new period, a search, Load more) keeps that page's own
  in-place state and shows no bar: the dashboard dims its slip and lists, and `/receipts`
  turns its Load more button into "Loading…".
- **A form submission** keeps its own button busy (`loading loading-spinner`), through
  the redirect that ends it, and shows no bar either.

"Same page" means the same pathname, whatever the search says. The rule is one pure
function, `pageChangeTarget` in `app/lib/app-shell.ts`, and both the bar and the links
read it, so a page never shows two loading states at once.
