# Design tokens

All tokens live in [`app/app.css`](../app/app.css) and the files it imports from
[`app/styles/`](../app/styles). Build UI by selecting from these only; add a token (and
update this doc) when a genuine gap appears.

## Roles

Every page is drawn in the roles of [`roles.css`](../app/styles/roles.css); each has a value
per theme, so no page needs a `night:` rule of its own. `app/lib/old-styles.test.ts` fails on
the names from before them (`bg-base-200`, `text-error`, the hairline tokens).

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

The rules of each page are in its own section below.
[`docs/dashboard-design-audit.md`](./dashboard-design-audit.md) is the record of the dashboard
before this design.

## Color — daisyUI `winter`

Light theme, pinned by value in `@plugin "daisyui/theme"`. The roles above are built on it. Of
daisyUI itself the app uses `btn`, `checkbox` and `modal`. These of its colours are used by name:

| Role | Utilities |
| --- | --- |
| Body text | `text-base-content`; `/70` is the muted floor (see below) |
| Brand | `primary` (+ `primary-content` for text on it) |

Base values are stock winter (daisyUI v5.7), with three sets of deviations, all
for the app's own needs and noted in `app/app.css`:

- **`primary-content` is white.** On stock winter's blue (`#0069ff`) that is 4.7:1;
  stock's pale blue label was 3.6:1, under AA. As a link the blue falls short on a tint,
  so links are `text-primary-ink` (`#0056d1`, 6.5:1).
- **`base-content` is hand-darkened** to `oklch(34% 0.053 255.824)` (stock
  `41.9%`, winter's cool hue/chroma kept) so the muted-text floor below still
  holds — stock winter would push `text-base-content/70` to 3.9:1, under AA.
- **The four status roles** (`info` / `success` / `warning` / `error`) are pinned with values of
  their own, as daisyUI needs them, but no page uses them. What went wrong is
  `text-danger-ink`; toasts have their own colours (§ "Transient confirmations").
- **Geometry** (`--radius-*`, `--border: 1px`, `--depth: 0`, `--noise: 0`) is
  held from nord — flat, tight corners. `--radius-selector` is 4px, not nord's
  pill: at 1rem a 20px `checkbox-sm` rendered as a circle and read as a radio.

**Muted text floor.** `text-base-content/70` is 4.7:1 on `base-100` — the lightest
tint that still passes AA for body-size text there, and the default for muted
text. On a darker ground use `/80`. `/60` and below (≈3.6:1 and under) are for
large text, decorative separators or non-text marks only, never for something a reader needs
to read at 13–16px.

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
`text-primary` as a link on `base-100` 8.3:1, `btn-primary` label 9.2:1. Night's `base-300` is
*darker* than its `base-100`, so a line in it is nearly invisible: that is what `border-rule` and
`border-quiet` are for.

**Muted text floor (night).** `text-base-content/70` is **5.9:1** on `base-100`
(6.0 on `base-200`, 6.1 on `base-300`) — night's light `base-content` keeps muted
tints high-contrast, so `/70` is comfortable everywhere and even `/60` still
clears 4.7:1 on `base-100`. Keep `/70` as the convention; `/50` and below
(≈3.7:1) stay decorative-only.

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
| 14px | `text-sm` | form field labels, table headers and cells, buttons, nav links, chart value labels, legends |
| 13px | `text-xs` | panel footers, captions, reconcile lines, method notes, axis labels |
| 12px | `text-2xs` | non-reading marks only — row ordinals, decorative chips. **Never running prose, never a form label, never a link.** |

`text-2xs` sits below the 13–16px range the muted-text floor above was validated for, which
is why it is restricted to marks. No page uses it, and `app/lib/spacing-rhythm.test.ts` keeps it
that way.

### Buttons and fields

daisyUI sizes its buttons with rem literals that ignore these tokens (`btn-sm` is 12px there). A
block at the end of `app/app.css` puts them on the scale with zero-specificity `:where()` rules,
so a `text-*` utility on the button still wins.

A text field or a `<select>` never has text under 16px: iOS zooms the page into any smaller one
and doesn't zoom back out. Fields are our own (`cell-input` in `review.css`), not daisyUI's.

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
  checkbox or icon up with the first line of its text.
- **When two siblings need matching heights** — a panel header with a bare title beside
  one with a 32px `select-sm` — give both a grid-aligned `min-h-*` rather than
  fractional padding.
- **An off-grid class already in the code is a bug to fix, not a precedent.**

`app/lib/spacing-rhythm.test.ts` fails on a fractional step (and on `text-2xs`) in the pages and
components it lists; the `0.5` nudges it allows are listed there by file.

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
  with receipts. The heading says which one; the button beside it is only the calendar.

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
and daisyUI's controls (`btn`, `checkbox`) are narrowed from their 2px. daisyUI keeps its own offset and colour.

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
- **The photo is as wide as the paper on it**, found in the browser (`findPaper`), or as its print
  where the paper's edges don't show (`findPrint`). Two fingers zoom it in place.
- **The photo follows the list only where it is sure.** The scan doesn't say where an item is on
  the photo, so `app/lib/photo-follow.ts` works it out: the edges of the paper, how far down a
  store's first item is, and how many lines each item takes. The stores that were measured are in
  `MEASURED`. For any other, or when the lines don't fit the paper, the photo stays where it is
  put, and so it does once someone moved it far or pinched it. `photo-follower.ts` moves the
  photo straight on the page, so nothing in React may set its place or size.
- **The border under the photo** can be dragged on a phone (`review/photo-split.ts`). From then
  on the photo has that height and no longer shrinks by itself, on that device, until a double
  tap. The limits are in `review.css`.
- **Adding an item** is a form of its own (`new-item.tsx`) where the button was, with Cancel and
  "Add item". It asks for nothing until it is to be added, and while it is blank it isn't part of
  the receipt: not counted, not a change, not saved (`withoutBlankItems`).
- **Where an item is filed** is on its row, and with its category when it is open. It follows from
  the product, so only a product that isn't on the list has a field for it.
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

## Login pages

`/login`, `/register`, `/forgot-password` and `/reset-password` are one receipt being printed:
`routes/auth/layout.tsx` has the belt of groceries over it, which moves on from page to page, and
the receipts hanging beside it from `desk`. Parts are in `app/components/auth/`, styles in
`app/styles/public.css`.

- **One list of fields.** `app/lib/auth-fields.ts` says which fields a page has and what is wrong
  with them, in the browser and on the server alike. `AuthForm` draws them, puts the focus on the
  first one that needs changing, and works without JavaScript.
- **An answer, not an exception.** What Better Auth refuses comes back as an `AuthAnswer`
  (`auth-error.server.ts`) and is said on the paper, above or under the field it is about.
- **Nobody learns who has an account** from Forgot password: it answers the same for any address.
- The email typed on one page is there on the next, in the page's memory. A password never is.
- `/demo/try?page=password` opens a reset link on a preview, which sends no email.

## Marketing

`/`: an animal walks a receipt through the scanner, then the questions the app answers, each with
a card drawn like the app's own. `app/components/marketing/` and `app/styles/marketing.css`.

- The scanner (`scanner.tsx`) moves only while it is on the screen, can be paused, and stands
  still on its finished picture under reduced motion or without JavaScript.
- Scenes and the logos of what the app is built with are two sprites, `scenes.svg` and
  `makers.svg`, drawn through `components/site/drawing.tsx`. A sprite's colours are CSS variables
  of the element around it, so it can hold no gradient by reference and no text.
- Stores, people and amounts are made up, and the same ones as in `/demo`.

## Privacy

`/privacy` says what the code does today. A change to what is stored, for how long, or by whom
changes the page and its `UPDATED` date in the same pull request. The list of contents marks the
section being read; on a phone it folds into a button (`app/components/privacy/contents.tsx`).

## Page not found, and errors

`/anything-else` is a `Poster` under the public header (`routes/not-found.tsx`). A page that
couldn't load is one too, inside the menu (`RouteErrorBoundary`), and so is what the root catches
when the menu itself is gone.

## Radius — 2 / 4 / 6 / 8px

`rounded-sm` 2px · `rounded-md` 4px · `rounded-lg` 6px · `rounded-xl` 8px
(`rounded-2xl` also 8px — the ceiling). daisyUI components use their own
`--radius-field` (4px) / `--radius-box` (8px) / `--radius-selector` (4px — square
checkboxes; never a pill, so a checkbox can't read as a radio).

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
- The colours are the same in both themes.
- Give it a `picture`, a `title` without a full stop, and if needed one `text` sentence and
  one `action`. `toastWords` splits a message written elsewhere.
- One shows at a time, the newest first; the next peeks out behind it (`toast-queue.ts`).
  `patient` lets the others go first and stays until closed: the email notice.
- Across a redirect: `redirectWithToast` and `FlashToast`. Its `action` is a page to open, or
  `{ label: "Undo", undo: { review: token } }` for a review that just ended, and
  `{ receipt: id }` for a receipt just deleted.
- On an open receipt it comes out on the left from 700px, over the list, as the next receipt's
  first items are on the right.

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
- **A form submission** keeps its own button busy, which says what it is doing ("Signing in…"),
  through the redirect that ends it, and shows no bar either.

"Same page" means the same pathname, whatever the search says. The rule is one pure
function, `pageChangeTarget` in `app/lib/app-shell.ts`, and both the bar and the links
read it, so a page never shows two loading states at once.
