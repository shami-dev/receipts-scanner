# Flow C — Dashboard: design audit

> The dashboard this describes was replaced at the end of 2026. The current one is in
> [`docs/design-tokens.md`](./design-tokens.md) § "Dashboard". Kept as a record.

What the design says, what the app does today, and what closing the gap costs.
Written before any dashboard code changes, so the nine implementation branches
review against one document instead of re-reading the canvas each time.

- **Design:** `Flow C - Dashboard.dc.html`, Claude Design project
  `0e4d033e-2a90-464b-bd12-46825e56652e`, mirrored in-repo at
  [`docs/design/flow-c-dashboard.dc.html`](./design/flow-c-dashboard.dc.html). A single
  desktop artboard; variants are props (`thinCorpus`, `zeroReceipts`, `smallScreen`,
  `showDesignNotes`) rather than separate boards. The mirrored copy is excluded from
  Biome (`docs/design` in `biome.json`) — its `{{ … }}` interpolation is canvas
  syntax, not JavaScript, and Biome reports 54 parse errors on it otherwise.
- **Code:** [`app/routes/dashboard.tsx`](../app/routes/dashboard.tsx),
  `app/components/spending-breakdown.tsx` and `app/lib/insights.ts` (both since removed),
  [`app/lib/date-range.ts`](../app/lib/date-range.ts),
  [`app/lib/receipts.server.ts`](../app/lib/receipts.server.ts).
- **Tokens:** [`docs/design-tokens.md`](./design-tokens.md) → [`app/app.css`](../app/app.css).

> This document supersedes the never-committed `docs/dashboard-vision.md`. That
> brief was drafted in a chat and never landed in the repo (`git log --all` has
> no record of it); its conclusions that still hold are folded in below.

## The dashboard today

The one part of this document that tracks the current app; everything after it is the
record of the original audit.

- A sticky header with the period's name, its total and the period picker.
- **By category** — a ranked bar per category; picking one filters the panel beside it.
- **Top subcategories** — ranked, each row opening into its products and their receipts.
- **Where you shopped** — stores ranked by spend, with visits and the average per visit.
- **Monthly spending** — the period beside an equivalent one, or a column per month for
  Last 6 months.
- **Prices** — the first few products from `/prices`, with a link to the rest.

The first four form a 2×2 grid from `lg` and stack below it; Prices spans both columns
underneath. With no saved receipts, one empty state replaces the whole page. Layout,
type and spacing are in
[`docs/design-tokens.md` § "Dashboard panels"](./design-tokens.md#dashboard-panels).

---

> **Historical from the teardown onward.** The page this audits — the stat-tile
> row, the "Spend breakdown" drill-down, "One thing worth knowing", "The Mirror"
> and the relevance split — has since been removed, along with `insights.ts`,
> `StatTile` and `StackedBar`. Read the sections below as the record of what was
> measured and why, not as a description of the current route.

---

## 1. The shape of the change

The shipped dashboard is **four tabs over one bar list**. Categories,
Subcategories, Products and Diversity all render through `SpendingBreakdown`, and
Diversity even reuses the title `"Subcategories"`
([`dashboard.tsx:442`](../app/routes/dashboard.tsx:442)). Above them sits a
daisyUI `stats` row carrying three unrelated figures, one of which — opportunity
cost — is the most interesting thing on the page and is styled exactly like the
other two.

The design replaces this with **one page, no tabs**:

| # | Section | Status |
| --- | --- | --- |
| 1 | Header + period tabs | change |
| 2 | KPI row (3 tiles) | change |
| 3 | Spend breakdown — drill-down | replaces 3 tabs |
| 4 | One thing worth knowing (opportunity cost) | promoted from a stat tile |
| 5 | Groceries vs the rest | new |
| 6 | The Mirror | replaces the Diversity tab |
| 7 | Monthly spend | new |
| 8 | Spend by chain | new |
| 9 | Under the hood — resolution coverage | **not built yet** |

Feature priority, which is what decides layout weight:

- **Hero** — drill-down breakdown, The Mirror, opportunity cost.
- **Core** — relevance split, monthly trend, spend by chain, KPI row.
- **Deferred** — the coverage panel. It needs alias-hit and per-receipt-cost
  instrumentation (a `resolution_events` log) that does not exist. Nothing else
  on the page depends on it.

---

## 2. Discrepancy matrix

### 2.1 Removed

| Thing | Where it lives now | Why it goes |
| --- | --- | --- |
| The 4 tabs + roving-tabindex keyboard handler | `dashboard.tsx:34`, `:188` | Three of them are one hierarchy; the fourth is a different question entirely. Drill-down and the Mirror replace them. |
| The 9-colour bar cycle | `spending-breakdown.tsx:8` (`bg-primary/40 … bg-accent/20`) | Colour carries no meaning here — the rows are one series ranked by magnitude. Cycling hue implies a categorical encoding that does not exist. |
| daisyUI `stats` + `shadow` | `dashboard.tsx:325` | The theme sets `--depth: 0`; the whole design is flat 1px borders with **zero** `shadow-*` classes. |
| `rounded-2xl`, `max-w-[520px]` | `spending-breakdown.tsx:48` | Radius ceiling is 8px (`rounded-box`); the breakdown is a two-column band, not a fixed-width card. |
| `h-8` bars with an inline `%` label | `spending-breakdown.tsx:69` | One bar style page-wide: `h-2.5`, fully rounded, `bg-base-300/70` track. |

### 2.2 Added

| Thing | What it needs |
| --- | --- |
| Drill-down: category → subcategory → product, with an `All categories / {cat} / {sub}` breadcrumb, a per-level total, and "Back up one level" | Parent-filtered queries + child counts |
| Coverage line — `Covers €X of €Y · €Z uncategorised` | A second aggregate per level |
| Receipt-basis caveat under the product level ("From one receipt — …") | The distinct receipt count for that subcategory |
| "Groceries vs the rest" stacked bar + 4-row legend | New pure bucketing module + query |
| Monthly column chart, current month highlighted | Month-bucket query |
| Spend by chain, muted "Independent / other" tail | `chainOf()` normalizer + query (no migration — see §5) |
| Opportunity cost as a card: meter, method line, locked/thin variant | Two more fields off `opportunityCost()` |
| Mirror as a 2-column grid with "N of M kinds by spend" | Copy split only — the maths already exists |
| KPI sub-line "N line items, all confirmed by you" | A count on the totals query |

### 2.3 Changed

| | Now | Design |
| --- | --- | --- |
| Page title | "Dashboard" | **"What you bought"** |
| Subtitle | none | Period range + "every figure below is the sum of confirmed line items, not an estimate" |
| Period options | current-month · month · custom · 6months · year (`date-range.ts:59`) | Current month · 3 · 6 · 12 months · All time · Custom — the canvas was amended to carry Custom rather than dropping it from the app |
| Avg-month stat | YTD total ÷ month ordinal (`dashboard.tsx:157`) | Selected period total ÷ that period's months — so it moves with the tabs like everything else |
| Opportunity cost | a third `stat` tile | The page's one tinted, `border-primary/40` card |
| Nav | wordmark + quota chip + email + sign-out (`app/routes/app/layout.tsx`) | Adds Upload / Dashboard links and a flat bottom border. **No Receipts link** — that route does not exist. |

### 2.4 Token drift — the canvas inlines colour

The canvas hardcodes four colour literals. Every one of them is already a token
in `app/app.css`, so **no hex, `rgba()` or `oklch()` literal reaches the app**:

| Canvas literal | Is | Use instead |
| --- | --- | --- |
| `oklch(59.435% 0.077 254.027)` | *(superseded — see note below)* | `bg-primary` / `text-primary`, and `stroke-primary` on SVG |
| `rgba(94,129,172,0.58)` | *(superseded)* | `bg-primary/60` |
| `rgba(94,129,172,0.09)` | *(superseded)* | `bg-primary/10` |
| `rgba(46,52,64,0.45 / .34 / .28 / .17)` | `#2E3440` = `--color-base-content` | `bg-base-content/45` · `/35` · `/30` · `/15` |
| `oklch(49% 0.085 254.027)` (link hover) | hand-darkened, **no token behind it** | Use `hover:text-primary` + opacity, or add a token deliberately |

_Update:_ the theme moved from nord to daisyUI `winter` and `--color-primary` was
darkened to `oklch(50% 0.18 257.57)` for WCAG AA (see `docs/design-tokens.md`), so
the whole `#5E81AC` canvas block above no longer matches the token — use
`bg-primary` / `bg-primary/N` and let the token carry the value, never the old
literals.

Two more type notes:

- The canvas uses `text-[10px]`. The scale's floor is `text-2xs` = 11px. **Collapse
  10px onto `text-2xs`** rather than adding a token for a 1px difference.
  _Update:_ shipping the canvas 1:1 left the whole page sitting at 11–13px with
  nothing at `text-base`. A legibility pass raised the floor one rung — meta
  `text-2xs` → `text-xs`, primary text (panel titles, bar-row labels, insight and
  empty-state body) `text-sm`/`text-xs` → `text-base` — so `text-2xs` no longer
  appears in the shipped dashboard. The edits are in `app/routes/dashboard.tsx` and
  the shared `app/components/dashboard/` primitives, so `/dev/flow-c` moves with
  them. The global scale is unchanged; `--text-xs` and `--text-sm` are still both
  13px.
- Radius: daisyUI's `rounded-box` (8px) and the repo's `rounded-xl` (8px) are the
  same value. Prefer `rounded-box`/`rounded-field` so the markup reads like the
  canvas.

### 2.5 Data-honesty flags — where the canvas did not reconcile

The design's own stated rule is that every figure derives from one seed table.
The original canvas broke that rule in a few places. **All of these were fixed in
the canvas revision of 2026-09-02**; they are kept here because the numbers still
circulate in older screenshots and notes:

1. **The opportunity card is entirely hardcoded** — €248/yr on Snacks, ≈11 months
   of Claude Pro, "43% of your €579 annual discretionary spend", 61 receipts,
   €22/month. The canvas's own seed table puts Snacks at **€212.40** over 12
   months, so €248 reconciles with nothing on the page, and the card does not
   respond to the period tabs. **Fixed:** the card is now derived from the same
   seed as everything else and moves with the period tabs (€212/yr at 12 months,
   matching Snacks' €212.40).
2. **The reference price disagrees with the code.** Canvas says €22/month;
   `OPPORTUNITY_COST_REFERENCE` in `insights.ts` says
   `1800` (€18). **Fixed:** the canvas now uses €18, the value the app actually
   stores, and states it in the method line.
3. **The coverage panel was hardcoded** to n = 128 receipts / 1,792 line items /
   91.6% / €0.012 regardless of period. **Fixed:** replaced with an explicit
   "Not built yet — blocked on instrumentation" placeholder, so there is nothing
   left to copy by mistake.
4. The canvas's "All time" total (€6,684.20) is a literal while its month chart
   still shows the same 12 seeded months. Retained deliberately — the footer says
   "the last 12 of 17 months on record", which is the honest reading.

Also: `itemsFor` in the canvas logic was dead code, removed in the same revision.
Bar widths still differ by section — the breakdown and chain lists are
**max-relative** (widest row = 100%) while the split is **total-relative**. That
distinction is deliberate and must survive into the components.

### 2.6 Missing states

The canvas has a thin-corpus prop that swaps one card, a "not enough receipts"
box inside the breakdown, and a muted grouped-chain row. It does **not** have:

- a zero-receipt dashboard (every tile and chart assumes data);
- a small-viewport variant — even though the design context doc calls for a
  "works best on a larger screen" banner, which Flow B already ships as
  `ReviewSmallScreenNote`;
- a loading state (the skeleton bars in the locked card are a *locked* state; the
  `hint-placeholder-*` attributes are canvas scaffolding, not design);
- an error state — though `RouteErrorBoundary` already covers the route.

**All four were added to the canvas on 2026-09-02** (zero receipts, page-wide thin
corpus, small viewport, and an explicit "not built yet" panel), and are built in
`feat/dashboard-states`. Loading is handled by holding the previous render at
reduced opacity on a period change rather than flashing a skeleton.

---

### 2.7 The chart ramp — a token the theme does not have yet

The colour pass was run with the `dataviz` validator rather than by eye, and it
returned a hard result: **Nord cannot supply a categorical palette.** Every
non-status hue is under the 0.10 chroma floor (0.035–0.077), and the closest pair
sits at ΔE 8.5 where 15 is the normal-vision floor. No re-ordering fixes that —
it is what a low-chroma theme is.

So identity never rides on hue in this design. The one multi-series mark, the
relevance split, takes an **ordinal ramp on primary's own hue** (254.027°),
ordered by relevance rather than by value — swapping two buckets changes what the
chart says, which is what makes it ordinal rather than a value-ramp on nominal
categories. It passes all four ordinal checks (monotone L, adjacent ΔL ≥ 0.06,
light end 2.46:1, hue spread 1°):

| Slot | Bucket | OKLCH | Contrast on `base-100` |
| --- | --- | --- | --- |
| `--spend-1` | Groceries | `oklch(47.0% 0.072 254.027)` | 5.88:1 |
| `--spend-2` | Food service | `oklch(54.1% 0.077 254.027)` | 4.37:1 |
| `--spend-3` | Household | `oklch(61.2% 0.074 254.027)` | 3.26:1 |
| `--spend-4` | Other | `oklch(68.3% 0.064 254.027)` | 2.46:1 |

**`feat/flow-c-primitives` must add these four to `app/app.css` and document them
in `docs/design-tokens.md`** — they are the one genuine token gap this design
opens, and the alternative is four literals loose in a component.

_Update (2026-09-03):_ the four-segment bar did not survive contact with real
data — at ~84% Groceries the other three buckets are slivers and `--spend-2..4`
are not far enough apart to read as distinct there (or in the legend dots). The
`StackedBar` is now two-part: `--spend-1` Groceries vs `--spend-4` for the summed
rest — the ramp's most-separated pair — with the four-way breakdown carried by the
legend rows. `--spend-2` / `--spend-3` stay defined but unused.

Three other marks failed their contrast floor and were re-stepped: the Mirror's
grey `/45 → /55` (2.19:1 → 3.08:1), the muted chain row `/28 → /45` (1.55:1 →
2.42:1), and the trend's "other months" tint, which was **removed entirely** — no
alpha of primary reaches 3:1 on this surface (85% tops out at 2.79), so the trend
is one series in one colour and the in-progress month is marked with a 45° hatch
instead. Texture, not a weaker colour.

Also from that pass, and binding on the implementation: breakdown rows lose their
"% of level" line (a bar, a euro figure and a percentage state one fact three
times); the trend direct-labels only its highest and current columns; the KPI
figures drop mono, because equal-width digits read loose at 33px; stacked segments
are separated by a 2px surface gap, never a border; and the trend chart carries a
hover **and keyboard-focus** tooltip plus a table view, so no value is reachable
only by pointing at it.

_Update (2026-09-10):_ the theme moved from nord to daisyUI `winter`. The ramp is
re-derived on winter's primary hue (257.57°) — same L/C ladder, still validated
`--ordinal` — and on the now-pure-white `base-100` the four steps measure 6.83 /
5.04 / 3.76 / 2.84:1. The current values live in `app/app.css` and
`docs/design-tokens.md`; the table above is the nord-era record.

_Update (2026-09-10, dark mode):_ `winter` now pairs with daisyUI `night`,
applied on `[data-theme="night"]` (an explicit choice, cookie-backed) and under
`@media (prefers-color-scheme: dark)` for OS-follow. `@plugin "daisyui"` is set
to `themes: false` so daisyUI's own `dark` no longer leaks in under prefers-dark.
Night needs no colour deviations — every stock value clears AA on the dark ground
(`text-primary` link 8.3:1, `btn-primary` label 9.2:1, `text-base-content/70`
5.9:1 on `base-100`, the status roles as 1px cue borders 6–11:1). The `--spend`
ramp is re-derived on night's primary hue (232.661°), inverted to run light→dark
so every step stays lighter than the dark surface: 9.68 / 6.33 / 3.92 / 2.56:1,
still `--ordinal`-clean. The nord "no dark variant" line no longer holds.

_Update (2026-09-03):_ the design put per-row share figures on a hover tooltip in
`BarList` — "% of level" for the breakdown, "% of spend" for spend-by-chain. That
popup was distracting on every row and the share is tertiary (each row already
carries the euro figure and the rank bar; the breakdown's drilldown is itself the
composition view, and the chain panel's footer states coverage). Both tooltips
were removed with no replacement. The Mirror's tooltip carried a "N of M kinds by
spend" concentration stat that *is* load-bearing, so it moved into the permanent
`meta` line instead.

`ColumnChart` kept its tooltip one PR longer, since it was the only disclosure for
the ten unlabelled columns — then that changed too: every column now carries its
value above it (the tallest and current month at full weight, the rest muted), so
the tooltip is gone there as well. The table view stays for the per-month receipt
counts.

---

## 3. Data readiness per section

| Section | Exists today | Needed |
| --- | --- | --- |
| KPI row | `getTotalsForUserInRange` → `totalSpentCents`, `receiptCount` (`receipts.server.ts:24`) | + line-item count; avg-month arithmetic moves to the selected period |
| Period tabs | `resolveDateRange` (5 options) | + `3months`, `12months`, `all-time`; keep `custom` |
| Drill-down | `getSpendingsBy{Category,Subcategory,Product}ForUserInRange` — **all unfiltered by parent** | Parent filters, child counts, per-level covered/uncategorised totals |
| The Mirror | `subcategoryDiversity` + `computeConcentration` already return `topName`, `topShare`, `effectiveCount`, `memberCount` | Copy only: split `describeConcentration` into the design's two strings |
| Opportunity cost | `opportunityCost`, `MIN_MONTHS_FOR_PROJECTION`, `annualizeCents` | + discretionary annual total (the meter's denominator) + the receipt count behind the figure |
| Groceries vs the rest | `receipts.receiptKind`, `receipts.pantryRelevant`, `receiptItems.pantryRelevant`, `RECEIPT_KINDS` | New pure `relevance-buckets.ts` + one query |
| Monthly trend | — | Month-bucket query (month granularity only — roughly 1 in 7 receipts carries the wrong day) |
| Spend by chain | `stores.name` is user-confirmed at review | `chainOf()` + one query. **No migration** — see §5 |
| Coverage panel | — | `resolution_events` instrumentation. Deferred. |

**No section in the built scope requires a schema change.** Migrations `0008` and
`0009` are still owed on production Turso; this work adds nothing to that debt.

---

## 4. The reconciliation contract

The design's strongest idea is that the page cannot contradict itself. This is
the correctness test for the whole track, and it is worth asserting on real data
rather than on seed values:

```
KPI total spent
  == monthly-trend footer sum
  == breakdown level-0 (covered + uncategorised)
  == sum of the four relevance buckets
```

Two figures are deliberately **outside** it, and each says so in its own copy:
the Mirror and the opportunity cost are groceries-only, so they are smaller than
the KPI total by design.

---

## 5. Spend by chain — why there is no migration

The earlier plan of record called for a `stores.chain` column, a deterministic
chain map, a backfill, and a re-score of `storeName` on the extraction bench
before the view could be trusted. That reasoning was premised on the *model*
supplying the store name. It does not survive contact with the review step:

- `/upload/review` exposes editable **store name** and **store address** inputs
  ([`review-details-panel.tsx:70`](../app/components/review/review-details-panel.tsx:70));
- a name is required to save ([`receipt-draft.ts:410`](../app/lib/receipt-draft.ts:410));
- `findOrCreateStore` ([`receipts.server.ts:267`](../app/lib/receipts.server.ts:267))
  dedupes on `(name, address)`.

So five Lidl branches are five `stores` rows carrying **one confirmed name**, and
grouping by `stores.name` is already a chain grouping. Extraction accuracy stops
being the gate the moment a human confirms the field — which means **no bench
re-score is required before shipping this view**.

What remains is legacy noise (`PINGO DOCE - LOJA 0421`), handled by a pure,
tested `chainOf()` normalizer applied at read time — reversible, and cheap to
change when a chain is missing. An unmatched name keeps itself rather than being
thrown into "other"; only the small tail collapses into the design's muted
"Independent / other" row. Persisting the mapping as a column is a later decision
that needs its own justification.

---

## 6. Status

| Section | Branch |
| --- | --- |
| Design audit (this document) | shipped, #79 |
| Canvas revision — dataviz pass, missing states | shipped |
| Primitives + `/dev/flow-c` gallery | shipped, `feat/flow-c-primitives`, #82 |
| Shell, period tabs, KPI row, nav | shipped, `feat/flow-c-shell`, #83 |
| Drill-down breakdown | shipped, `feat/dashboard-drilldown`, #84 |
| The Mirror | shipped, `feat/dashboard-mirror`, #85 |
| Groceries vs the rest | shipped, `feat/dashboard-relevance-split`, #87 |
| Monthly spend | shipped, `feat/dashboard-monthly-trend`, #88 |
| One thing worth knowing | shipped, `feat/dashboard-opportunity-card`, #89 |
| Spend by chain | shipped, `feat/dashboard-spend-by-chain`, #90 |
| Empty + small-screen states, navigation dim | shipped, `feat/dashboard-states` |
| Under the hood — resolution coverage | **deferred**, needs `resolution_events` |

The thin-corpus treatment the canvas sketches (the opportunity card locked, the
Mirror's "not enough repeat purchases yet") shipped with those two sections
themselves (#85, #89); `feat/dashboard-states` adds the zero-receipt page, the
`sm:hidden` advisory banner, and the reduced-opacity hold on a period switch.
The error state stays covered by `RouteErrorBoundary` (wired in #83).
