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
project `0e4d033e-2a90-464b-bd12-46825e56652e`, not here. None of its flows is in the app
any more; what is left of them are shared pieces in `app/components/ui/` (`panel`, `badge`).
`ui/toast` and `ui/banner` are described in § "Transient confirmations" and § "Badges and
banners" below.

The rules of the redesigned pages are in § "Dashboard", § "To review", § "Upload", § "Receipts",
§ "Prices" and § "Export" below.
[`docs/dashboard-design-audit.md`](./dashboard-design-audit.md) is the record of the one
before it.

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
`/40`–`/60` panel grounds carried over unchanged — a follow-up, not part of this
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

Only the public page's picture still uses these. Signed-in pages group food by the eight
`food-*` roles (§ "Roles"), always beside a printed name.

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
is why it is restricted to marks. No shipping site uses it at the moment. The
dashboard had drifted to seven (chart ticks, month labels, the category tag); they
are all on `text-xs` now, and `app/lib/spacing-rhythm.test.ts` keeps `text-2xs` off the
dashboard, the nav, and the upload and review flows.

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

### Text link

An inline action inside running text uses the `text-link` utility: inherited colour and
weight, a hairline underline that solidifies to the current colour on hover,
`focus-ring` for keyboard focus.

A standalone back link ("← Receipts", "Back to dashboard") keeps its own muted
`text-base-content/70` with underline-on-hover look — it is not running prose, so it
does not switch to `text-link`.

### Whole-row links

A row that holds other controls, or whose link is only part of it, takes
`row-link-host`, and its one link takes `row-link`, which stretches the link over the
row. The hover wash and focus ring are the row's; a control beside the link needs
`relative z-10`.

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

`app/lib/spacing-rhythm.test.ts` fails on a fractional step (and on `text-2xs`) in the
dashboard route, `app/components/dashboard/`, the app menu (`app/components/shell/`),
`app/routes/upload.tsx`, and `app/components/upload/`, `app/components/review/` and
`app/components/ui/`; the `0.5` nudges it allows are listed there by file.

## Dashboard

A paper receipt leads `/dashboard`: what was spent, when, and on what. The cards beside it
each say one thing about the shopping. From `wide` (700px) the receipt stays in view on the
`band` while the cards scroll; under it they follow each other on `page`. Everything
is in `app/components/dashboard/` and `app/styles/dashboard.css`.

- **What the cards say** is worked out in `app/lib/insights/` (`buildPeriodView`), on the
  server, with no markup in it. A card with nothing fair to say is `null` and the next one
  moves up, so no card is ever empty or says that data is missing. A price is compared only
  for the same product, name, size and store, at full price, within a year.
- **Sizes.** Cards are `square`, `tall`, `wide` or a `strip`. `toBlocks` keeps the ones that
  fill a row together and `toColumns` puts each block on the shortest of one to three
  columns. A card's insides follow its own width (container units), never the window's.
- **Food** has one map: `app/lib/foods.ts` says which group, colour and picture a product
  has. Draw it with `<FoodPicture name="…" />`; the pictures are one sprite,
  `app/assets/pictures/foods.svg`. A product without a picture gets its group's.
- **Drawing colours** (`--draw-*`, `--scene-*`) are only for the drawings, each with a night
  value. `washed` gives a card the pale background of its `--hue`.
- **Lists.** Every card and row opens the receipts behind it in a `BottomSheet`. The open one
  is in the address (`#see-meat`), so the phone's back gesture closes it and coming back from
  a receipt lands on it again. Open one with `SheetLink`, read it with `useOpenSheet`.
- **Periods** are `?period=2026-12` or `?period=2026`; without one it is the latest month
  with receipts.

**Mono only for numbers.** Off the paper, Plex Mono is for figures: amounts, counts, sizes.
Names, captions and labels are sans. A receipt is mono all through.

**Nothing to show.** Before the first receipt, for a period without any, and when loading
fails, the page is one `Poster` (`app/components/ui/poster.tsx`): a scene, what is going on,
and what to do about it.

**Focus.** Custom controls use the two utilities in `app/app.css`, a 1px solid
`base-content` outline on `:focus-visible` only:

- `focus-ring` (offset 1px) for buttons, nav links and text links;
- `focus-ring-inset` (offset −1px) for full-bleed rows and menu items, whose outer edge
  sits flush with a panel or popover border.

Every other focusable element gets the same 1px width: a base `:focus-visible` rule
covers controls with no ring of their own (instead of the browser's blue `auto` ring),
and daisyUI's controls (`btn`, `input`, `select`, `checkbox`, `toggle`, `tab`, `link`, …)
are narrowed from their 2px. daisyUI keeps its own offset and colour.

## To review

Receipts that wait hang from a rail as paper tickets, and one opens over the list on a phone
or beside it from `desk` (1000px). The list is `app/components/to-review/`, the open receipt
`app/components/review/`, and both are styled in `app/styles/review.css`.

- **One set of questions.** `app/lib/review-questions.ts` says what to ask about a receipt.
  The page asks it and the ticket counts it, so the two always agree. Only a date no receipt
  can have holds Save back.
- **Nothing is saved from the list.** Totals that match say nothing about the categories, and
  a wrong one is used again for later receipts. So each receipt is opened before it is saved.
- **Amber asks, red refuses.** A question sits where its answer goes, inside the item or
  under the receipt's head, and one tap answers it. "2 to check" in the bar goes to the next.
- **Rows** are two lines tall and open in place, one at a time. The row that was pressed
  keeps its place on the screen (`useRows` in `open-receipt.tsx`). Fields are `Cell`s: the
  label is inside the box, and the whole box is the target.
- **The photo follows the list.** The scan doesn't say where an item is on the photo, so
  `app/lib/photo-follow.ts` works it out: the edges of the paper, how far down a store's first
  item is, and how many lines each item takes. Dragging the photo corrects it for that store,
  on that device (`print-habits.ts`). `photo-follower.ts` moves the photo straight on the
  page, so nothing in React may set its place or size.
- **Undo.** A saved or discarded review stays in the database for a minute (`UNDO_MS`),
  marked as ended, and `/to-review/undo` brings it back. A discarded photo is deleted after
  that minute.

## Upload

A machine that reads receipts. A photo goes in on top of its metal bar and sinks while it is
read, and the receipt comes out below as the same ticket that To review hangs up. The page is
`app/components/upload/` and `app/styles/upload.css`.

- **Each photo goes its own way.** `app/lib/upload-queue.ts` has them all: checked, uploaded,
  read, ready. It lives beside the page, so photos go on uploading while the user looks at
  another page. Five are on their way at once, and more wait for their turn.
- **One request starts one scan** (`/api/scan-receipt`) and answers at once. The scan goes on
  on the server, and the page asks `/resources/scan-progress` how it is doing. What is being
  read and what failed is in `app/lib/scan-log.server.ts`, so a reload shows it again.
- **Say whether the page can be closed.** Amber until the last photo is uploaded, a tick from
  then on. `app/lib/upload-words.ts` has that, the count and what the main button does next.
- **Nothing is lost.** Picked files stay in the browser (`saved-upload-files.ts`) until they
  are read, removed or a week old. The Add menu leads back to them.
- **A tap on a photo** opens a sheet with what can be done about it. One that is ready opens
  its review instead.
- **Dropping files** works on every page (`shell/drop-files.tsx`), except on a form.

## Receipts

Saved receipts hang in the order they were bought, a week to a slip of paper, and one opens
over the list on a phone or beside it from `desk`. The parts are in `app/components/receipts/`,
styled in `app/styles/receipts.css`.

- **The address holds everything**: the period and how far the list is opened are in the
  query, and a receipt's own address carries them along (`app/lib/receipts-link.ts`). So back,
  reload and a shared link show the same list. `?chain=` and `?productType=` narrow it to one
  store or product over every month: "See all 42 receipts" and the search lead there, and the
  search box says which one it is.
- **The search is the one on Prices** (§ "Prices"), with the answer where the receipt would be.
  It loads what it looks in when it is opened (`use-price-book.ts`).
- **What the list says** is worked out in `app/lib/receipts-list.ts`, with no markup in it: a
  month by weeks, a year by months, one store or product by months over every receipt. Weeks are
  shown until there are about eight receipts, then "Show 1–6 December".
- **A copy** (a second photo of a receipt, kept at its review) is listed too, marked "Looks like
  a copy", and not added up (`repeatsIn`), so the sums agree with the dashboard. Opened, it
  leads to the other one and can be deleted.
- **From `desk` the latest receipt is open** without being asked for. The browser goes there
  once it knows how wide the screen is, so a phone never loads it.
- **The editor is the open review** (`OpenReceipt`) with another bar. What only makes sense
  before saving is left out by its props, not by a copy.
- **Deleting asks nothing and has Undo.** The receipt leaves `receipts` at once and waits a
  minute in `pending_receipts`, marked as deleted (`app/lib/receipt-removal.server.ts`), so no
  other query has to know about it. Its photo is deleted after that minute.

## Prices

What everything costs, and where. Mostly used standing in a store with something in hand, so
the search comes first and works without signal once the page is there. The numbers are in
`app/lib/prices/`, the parts in `app/components/prices/`, styled in `app/styles/prices.css`.

- **One price book.** The server reads every receipt once into `PriceBook`
  (`price-book.server.ts`) and the browser works out the rest: search, comparisons, sheets. An
  _article_ is one printed name and size in one store; a _thing_ is a product, or a kind of it
  that has prices of its own (`kinds.ts`: plum tomatoes, fish fillets).
- **A price is the full one**, before offers and card discounts. What was paid is only in the
  list of receipts.
- **Only the same is compared.** Fresh food of one kind by the kilo, eggs by the dozen, packs by
  printed name and size. Not compared: packs without a printed weight, two prices for one name
  on one day, and prices over a year old. 10% is the least that counts as cheaper (`CLEARLY`).
  Different brands stand side by side by the kilo or litre, and none is called the cheapest.
- **"Find a price"** (`use-find.ts`, `find.ts`) is the same on Receipts. It is open whenever the
  address has a `q`, with `item` for the result that was picked, and no loader reads either
  (`onlyFindChanges`). On a phone it takes the whole screen, header and tab bar included, so that
  the answer fits over the keyboard. From `desk` the list and the answer stand side by side.
- **One match is the answer at once**, and so is a name typed in full. A brand is found where the
  receipts print it; where they don't, the search says so and answers for the rest.
- **The stores come first**, cheapest on top, right under the price: on the left from 860px of
  room, and over the sizes on a phone. Picking a size on the shelf fades the other prices and
  marks the cheapest of that size, and nothing moves.
- **"Price here"** checks a price on the shelf against the same size first, then by the kilo or
  litre. Nothing typed there is saved.
- **Yellow is the cheapest** (`price-rate[data-best]`), only where there is a clear one.
- **A store keeps its colour** by its rank in money spent, on awnings and in lists.

## Export

"Export receipts" in the menu, under Your account, and once more before an account is deleted. The
files are made in `app/lib/export/`, the view is `shell/export-receipts.tsx`.

- **The browser makes the file**, from all receipts at once (`/resources/export`). A phone opens its
  share sheet only right at the tap, so nothing may be waited for between the tap and
  `navigator.share`. iPhones and iPads share, everything else downloads (`hand-over.ts`).
- **CSV and Excel have one row per item** (`table.ts`), JSON one entry per receipt. Deposits,
  discounts on a whole receipt and money no item accounts for get rows of their own, so that "Price
  paid" adds up to what the dashboard says. Excel has a second sheet with one row per receipt.
- **A copy of a receipt stays out** (`repeatsIn`), as it does from every sum, and so do photos, the
  name and what is in To review. The view says so, with their number.
- **Excel is there because of CSV.** With many European settings it puts a row with commas into one
  column. The Excel file has real dates and numbers, shown the way the reader's country writes them.
- **Text from a receipt never runs as a formula**: CSV gets an apostrophe before `=`, `+`, `-`
  and `@`.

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
- Across a redirect: `redirectWithToast` and `FlashToast`. Its `action` is a page to open, or
  `{ label: "Undo", undo: { review: token } }` for a review that just ended, and
  `{ receipt: id }` for a receipt just deleted.
- On an open receipt it comes out on the left from 700px, over the list, as the next receipt's
  first items are on the right.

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
genuinely destructive action (delete) stays solid `btn-error` regardless of
the banner's own tone.

## Sticky layout

`AppFrame` (`app/components/shell/app-frame.tsx`) draws the header and the phone's bottom
bar. Under 700px the header scrolls away and the bar stays; from 700px the header stays and
there is no bar. The two receipt editors have their own bar in its place (`hasOwnBar`), and
an open review its own header on a phone too (`hasOwnHeader`).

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
  in-place state and shows no bar: the dashboard dims its receipt and cards, and `/receipts`
  turns its Load more button into "Loading…".
- **A form submission** keeps its own button busy (`loading loading-spinner`), through
  the redirect that ends it, and shows no bar either.

"Same page" means the same pathname, whatever the search says. The rule is one pure
function, `pageChangeTarget` in `app/lib/app-shell.ts`, and both the bar and the links
read it, so a page never shows two loading states at once.
