# Receipts Scanner

[![CI](https://github.com/shami-dev/receipts-scanner/actions/workflows/ci.yml/badge.svg)](https://github.com/shami-dev/receipts-scanner/actions/workflows/ci.yml)

Upload a grocery receipt as a PDF or a photo, let a vision model read it, correct anything it got
wrong, and watch where your money actually goes — by category, by subcategory, and down
to the individual product.

Most expense trackers stop at "Supermarket — €54.30". This one goes one level deeper:
every line item on the receipt is classified into a three-level taxonomy
(category → subcategory → product), so "€54.30 at Lidl" becomes "€12.40 dairy,
€9.10 produce, €4.20 of it milk."

## How it works

An upload never writes to the database on its own. The extraction is a *proposal* that a
human confirms, because a model misreading a price should not silently become a data
point in your spending history.

```mermaid
flowchart LR
    A["Any number of files:<br/>PDF, JPEG, PNG, HEIC"] --> B{"Duplicate?"}
    B -- yes --> A2["Rejected before<br/>any API spend"]
    B -- no --> B1["Browser uploads<br/>straight to Cloudinary"]
    B1 --> A1{"Daily cap left?<br/>Magic bytes match?"}
    A1 -- no --> A2
    A1 -- yes --> C["OpenAI: read the file,<br/>then sort its items"]
    C --> D["Zod validation<br/>+ product list check"]
    D --> E["Pending row,<br/>kept until reviewed"]
    E --> F["Human review<br/>edit every field"]
    F --> H[("Turso / libSQL<br/>via Drizzle")]
    H --> I["Dashboard, Receipts,<br/>Prices"]
```

Saved receipts feed three pages:

- **Dashboard** — one month or year at a time: a paper receipt of what was spent, and cards about
  the shopping behind it, such as prices, habits and stores. Each opens the receipts it counts.
- **Receipts** — every saved receipt, by month, store or product, and editable. A change to how
  an item is filed can be applied to the same item on other receipts too.
- **Prices** — "Find a price" says what a product costs per pack and per kg or litre, and in
  which store, for a quick check in front of the shelf. Below it: where things cost less, and
  what changed. Item sizes are read from the name or typed on review or edit; a "1 kg" that is
  really a pack nobody weighed is never compared.

Extraction is two passes: the first reads only what is printed on the file, the second picks
a product for each item name (text only) from one built-in list,
[`product-list.ts`](app/lib/product-list.ts). The list, not the model, says which category and
subcategory a product is in and whether it is food. For an item the list doesn't have, the
model suggests a name and a subcategory instead.

On review and edit, what an item is takes one field: a product, found by typing in English,
Portuguese or Spanish. Its category, subcategory and food flag come with it. An item the model
wasn't sure of asks "Which one is it?", and the answer is remembered for the account's next
scan. A product that isn't on the list can be added to the account, in a category of choice.

A few details worth calling out:

- **Deduplication happens before the model runs.** Each file is hashed (SHA-256) and stored
  in Cloudinary at the deterministic public id `receipts/{userId}/{hash}` (plus `.pdf` for a
  PDF). Re-uploading the same file is a cheap existence check, not a wasted extraction.
- **Nothing client-controlled decides whether a request costs money.** The file is
  sniffed by its magic bytes rather than by `file.type` or the extension — both are
  whatever the caller says they are — and each user gets a per-day cap on extractions and
  duplicate checks, counted in a `daily_usage` row so it still holds when consecutive
  requests land on different lambdas.
- **Code decides which picks are unsure, not the model.** Each printed name is also matched
  against the list by its words. When that match is a good one and the model picked something
  else, the pick is marked unsure and up to four choices are kept with the item.
- **Money is integer cents, end to end.** The model is prompted to return cents, the Zod
  schema requires `z.number().int()`, the columns are `INTEGER`, and formatting to `€10.50`
  happens only at render time. No float ever touches a price.

## Data model

```mermaid
erDiagram
    user ||--o{ receipts : owns
    stores ||--o{ receipts : "sold at"
    receipts ||--o{ receipt_items : contains
    receipts ||--o{ receipt_extractions : "read by"
    products ||--o{ receipt_items : "appears as"
    products ||--o{ product_aliases : "known as"
    product_types ||--o{ products : groups
    subcategories ||--o{ product_types : groups
    categories ||--o{ subcategories : groups
```

A raw line like `PAO TRIGO DA AVO` becomes a `products` row (the printed name) pointing at a
`product_types` row (what was bought), which rolls up through `subcategories` to `categories`.
The dashboard adds up products across brands by their type, and groups them by subcategory.

A `product_types` row is one of three kinds:

- **Listed**: shared by everyone. Its id is the one written in
  [`product-list.ts`](app/lib/product-list.ts). An id never changes, so a product can be renamed
  or moved there: `npm run db:migrate` updates its row, and saved receipts follow.
- **Added**: a product someone added because the list doesn't have it. `user_id` says whose it
  is. Nobody else is offered it, and it is deleted with the account.
- **Old**: saved before there was a list, with an id made of its category, subcategory and name.
  Those still open and count, but nothing new gets one, and
  [`npm run db:move-to-product-list`](#moving-old-products-to-the-list) turns them into the
  other two.

`product_aliases` remembers which product a printed name turned out to be. A name is shared
only when it means a listed product; a user's own correction applies to that user alone.

`receipts`, `receipt_items` and `receipt_extractions` hold each user's saved data, and
**every query is scoped by `userId`** — see [`app/lib/receipts.server.ts`](app/lib/receipts.server.ts).

Each saved receipt also gets a `receipt_extractions` row: the models and prompt hashes
that read it, and both passes' answers before any review. What was saved, next to what the
models said, is the record a later model is compared against.

Better Auth owns `user`, `session`, `account` and `verification`
([`db/schema.ts`](db/schema.ts)); sessions last 12 hours and do not auto-refresh.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | React Router 7 (SSR, framework mode) |
| Language | TypeScript, strict — route types generated via `./+types/*` |
| Database | Turso / libSQL + Drizzle ORM |
| Auth | Better Auth (email + password) |
| Extraction | OpenAI `gpt-5.4-mini` reads, `gpt-6-luna` sorts (`gpt-5.4-mini` again if that model returns an error); structured output, Zod-validated |
| Blob store | Cloudinary (the uploaded originals, content-hash public ids) |
| Email | Resend (password reset, and receipts forwarded by email) |
| UI | Tailwind CSS 4 + daisyUI 5 |
| Tooling | Biome (lint + format), GitHub Actions CI, Vercel deploys |

## Running it locally

Requires Node 24+ (see `.nvmrc`).

```bash
git clone https://github.com/shami-dev/receipts-scanner.git
cd receipts-scanner
npm install
cp .env.example .env
npm run db:migrate
npm run dev
```

The app runs at http://localhost:5173. Register an account and you are in — the defaults in
`.env.example` use a local SQLite file at `db/data/local.db`, so nothing external is needed
to browse the app, sign in, and see an empty dashboard.

### Development never touches the remote database

Outside `NODE_ENV=production`, every command resolves `DB_FILE_NAME` and a remote URL is
*refused*, not opened — the error names the database it declined. Turso's `DB_URL` and
`DB_AUTH_TOKEN` therefore do not belong in `.env`; put them in `.env.remote` (see
[`.env.remote.example`](.env.remote.example)), which is read only under an explicit opt-in:

```bash
USE_REMOTE_DB=1 npm run db:migrate            # apply migrations to Turso
USE_REMOTE_DB=1 npm run db:studio             # browse Turso
USE_REMOTE_DB=1 npm run db:purge -- --remote  # wipe Turso (destructive)
USE_REMOTE_DB=1 npm run demo:seed -- --remote # load the demo into Turso
USE_REMOTE_DB=1 npm run db:move-to-product-list -- --remote # list Turso's old products
```

`db:purge`, `demo:seed`, `db:merge-product-types`, `db:move-to-product-list` and `account:delete`
need `--remote` on top of the opt-in: making the remote database *reachable* should not by itself
make it *erasable* or *writable*. Resolution lives in one place, [`db/config.ts`](db/config.ts),
shared by the app, the Drizzle config and the scripts.

### The demo

`/demo` opens a read-only account of invented receipts without signing in. It answers 404
until the samples are loaded, except on a Vercel preview, which loads them on the first visit:

```bash
npm run demo:seed
```

That replaces everything in the demo account and nothing in any other. The stores,
categories and products it uses are shared tables: stores are reused unchanged, listed
products are brought in line with the list, and missing ones are added. It is safe to run again. After
samples are added to [`demo-receipts.server.ts`](app/lib/demo-receipts.server.ts) the first
demo visit loads them by itself; after any other change to them, run it.

The dates keep themselves current. The first demo visit of a week moves them forward by
whole weeks, so nothing has to be run on a schedule. The receipt pictures are drawn from
the same samples; no file is stored anywhere.

`/demo/try` is for what the demo can't show, as nothing can be saved there. On a preview or
the dev server it signs you in to a new account with the demo's waiting receipts, photos
included, to save, discard and undo. In production it answers 404. `/demo/try?page=upload`
opens Upload instead, with the same receipts as photos to read. That needs the keys below, and
each one counts as a real scan. `/demo/try?page=export` has saved receipts and waiting ones, to
export under "Your account" in the menu.

To go further you need keys, and each one gates exactly one thing:

| Missing key | What breaks |
| --- | --- |
| `OPENAI_API_KEY` | Reading a receipt — extraction returns an error |
| `CLOUDINARY_*` (all three) | Uploading a receipt, and duplicate detection |
| `RESEND_API_KEY` | Password reset emails — in dev the link is logged to the console instead |
| `RESEND_WEBHOOK_SECRET` / `INBOUND_EMAIL_DOMAIN` | Email intake — the menu offers no "Forward by email", and `/api/inbound-email` answers 404 |

Every variable is documented in [`.env.example`](.env.example).

### Moving old products to the list

What was saved before there was a product list keeps the name the scan made up, so an old "Banana"
and the listed "Bananas" show side by side. This moves the old ones over, for every account:

```bash
npm run db:migrate                                      # first, for the list itself
npm run demo:seed                                       # and for the demo, whose receipts it replaces
npm run db:move-to-product-list                         # writes a file that says where each goes
npm run db:move-to-product-list -- <list file>          # says what would change
npm run db:move-to-product-list -- --apply <list file>  # changes it, and writes an undo file
npm run db:move-to-product-list -- --undo <undo file>   # puts it all back
```

Read the list file before applying it. It has the clear matches first, then the ones that need a
decision with the best guess filled in, then the names that aren't on the list, which become a
product of each account that has them. Change what is right of an arrow, or delete an entry to leave
that product as it is.

It all changes in one go or not at all. What was saved after the list was made is left out and named.
An undo leaves alone what someone has changed since, and names that too. Printed names, prices, sizes,
dates and receipt totals never change.

The files go in `db/data/product-list-moves/`, which is gitignored, as they hold names from real
receipts. Each only works on the database it was made from.

### Deleting an account

People can delete their own account from the account menu, under Your account. For a request that comes by email,
or to finish a deletion that left files behind, there is a script:

```bash
npm run account:delete -- someone@example.com            # show what would go
npm run account:delete -- someone@example.com --delete   # delete it for good
```

It takes a user id too, which is what to use once the account itself is gone. Both ways
delete the account's rows, the products it added and its stored files. Listed products, printed
names and stores stay, and the demo account can't be deleted.

For the remote database, add `USE_REMOTE_DB=1` and `--remote`, and fill in the
`REMOTE_CLOUDINARY_*` keys in `.env.remote`: the files have to come out of the same
Cloudinary account that database's receipts went into. Clear them again afterwards.

Two copies are out of its reach:

- **Forwarded emails.** Resend has no call to delete a received email. It drops them itself
  after 30 days, so there is nothing to do by hand.
- **Cloudinary backups.** If automatic backup is on, deleted files stay in the backup. Check
  the setting, and delete the backed-up versions there if so.

### Separate environments

Variable names are the same everywhere; each environment supplies its own values.

| | Local (`.env`) | Vercel Preview | Vercel Production |
| --- | --- | --- | --- |
| Database | `db/data/local.db` | its own Turso database | prod Turso database |
| Cloudinary | dev cloud | dev cloud | prod cloud |
| OpenAI | dev key | dev key | prod key |
| Resend | unset (links logged) | unset | set |
| `BETTER_AUTH_SECRET` | its own | its own | its own |

Store secrets in Vercel as Sensitive. `PROD_CLOUDINARY_CLOUD_NAME` names the production
cloud so a non-production run that points at it is refused. Production is detected through
`VERCEL_ENV`, which Vercel sets itself; only the Cloudinary check is enforced in code.

### Email intake (optional)

Forwarding a receipt to `receipts+<token>@<your domain>` scans it the same way an upload
does. Setting this up is account and DNS configuration, not application config, so it's a
one-time manual step rather than something `.env.example` alone gets you:

1. **Add a receiving domain in Resend** ([resend.com/domains](https://resend.com/domains))
   and add the MX record it gives you at your DNS provider — this is what routes mail
   addressed to that domain to Resend instead of a real mailbox.
2. **Set `INBOUND_EMAIL_DOMAIN`** to that domain (e.g. `in.example.com`).
3. **Add a Resend Inbound webhook** pointing at `https://<your deployment>/api/inbound-email`,
   subscribed to the `email.received` event. Resend gives you a signing secret when you
   create it — set that as `RESEND_WEBHOOK_SECRET`.
4. **`RESEND_API_KEY`** (shared with password-reset email) needs the receiving scope enabled,
   since the webhook only carries metadata — attachments are fetched back from Resend's API.

With all three set, "Forward by email" in the menu creates a private address for the signed-in
user (`receipts+<16-char-token>@<domain>`) the first time it is opened. Its "Replace address"
action rotates the token if it leaks or ends up on a mailing list.

Locally, without a real domain, `app/lib/inbound-email.server.test.ts` and
`app/routes/api/inbound-email.test.ts` cover the webhook end-to-end against fixtures and a
hand-computed Svix signature — see the fixture at
`app/routes/api/__fixtures__/resend-email-received.json`.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Dev server with HMR |
| `npm run build` | Production build |
| `npm start` | Serve the build |
| `npm run typecheck` | `react-router typegen` then `tsc` |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` / `lint:fix` | Biome check, optionally writing fixes |
| `npm run format` | Biome formatting only, writing changes |
| `npm run db:migrate` | Apply migrations in `drizzle/`, and the product list, to the local database |
| `npm run db:generate` | Generate a migration from `db/schema.ts` |
| `npm run db:push` | Push `db/schema.ts` to the local database without a migration |
| `npm run db:studio` | Drizzle Studio against the local database |
| `npm run db:purge` | Wipe the local database (destructive) |
| `npm run db:merge-product-types` | List similar product types; merge the ones you mark, with an undo file |
| `npm run db:move-to-product-list` | List the products saved before the product list; move them to it once you checked where each goes, with an undo file |
| `npm run demo:seed` | Load, or reload, the demo's sample receipts |
| `npm run scan:check-picks` | Say what measuring the scan's product picks would cost; `-- --send` does it, with paid OpenAI calls |
| `npm run account:delete` | Show, then delete, one account and everything tied to it |
| `npm run bench:*` | The extraction benchmark — see [`bench/README.md`](bench/README.md) |

The ones that connect resolve the *local* database unless `USE_REMOTE_DB=1` is set —
see [Development never touches the remote database](#development-never-touches-the-remote-database).

CI runs lint, typecheck, tests and build on every pull request and on `main`
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)). Run `npm run lint`,
`npm run typecheck` and `npm run build` before pushing.

## Layout

```
app/
  routes/            marketing, dashboard, upload, to-review, receipts, prices, demo, auth/*, api/*
  components/        dashboard/, prices/, receipts/, review/, to-review/, upload/, ui/ and more
  hooks/             client-side state shared by routes and components
  lib/
    *.server.ts      server-only: auth, db queries, OpenAI, Cloudinary, email
    prompts/         versioned extraction prompts, shared with the bench
    receipt-taxonomy.ts   category → subcategory allow-list, shared by prompt and validator
db/                  Drizzle schema, client, and the local/remote target resolver
drizzle/             generated SQL migrations
scripts/             database maintenance and demo seeding
bench/               extraction benchmark, its own npm package
```

Server-only code lives in `*.server.ts` so React Router's build keeps it out of the client
bundle — the OpenAI and Cloudinary credentials never have a path to the browser.

## Deployment

Vercel, via the `@vercel/react-router` preset in
[`react-router.config.ts`](react-router.config.ts). Vercel's GitHub app handles CD: a
preview per pull request, production on merge to `main`. GitHub Actions runs CI only and
never deploys — one deploy path, not two.

Set the variables from `.env.example` in the Vercel project, plus `DB_URL` and
`DB_AUTH_TOKEN` pointing at Turso and `BETTER_AUTH_URL` set to the production origin.
Vercel builds with `NODE_ENV=production`, where `DB_URL` wins over `DB_FILE_NAME` and no
opt-in is required — `USE_REMOTE_DB` is a development-only escape hatch.

## Known limitations

- **Five files are read at a time, 10 MB each** ([`receipt-upload.ts`](app/lib/receipt-upload.ts)).
  More can be picked, and wait in the browser until there is room, so the page has to stay open
  until the last one is uploaded.
- **Euros only.** A receipt in another currency is refused, because the totals add up as euros.
- **The daily caps are constants, not configuration** ([`rate-limit.server.ts`](app/lib/rate-limit.server.ts)).
  There are no plans or per-user overrides, because there are no plans.
- **No end-to-end browser test.** The pure logic — date ranges, the receipt draft model,
  file-type sniffing, the quota counter — is unit tested; the login → upload → review → dashboard
  path is not.

## Contributing

See [`CLAUDE.md`](CLAUDE.md) for conventions. One change per branch, Conventional Commit
subjects, squash-merged.
