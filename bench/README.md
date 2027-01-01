# Bench

Two benchmarks over a hand-verified corpus of real receipts, kept **outside** the app so ground
truth outlives every schema change.

- **Bench A — extraction.** Did we read the receipt correctly? Ground truth is a transcription.
- **Bench B — classification / entity resolution.** Did we name the thing consistently? Ground
  truth is a label per *distinct string*, not per receipt line.

They are scored separately on purpose: in a single pipeline a wrong "Salmon" is unattributable —
you cannot tell whether the line was misread or misclassified.

## Layout

    bench/corpus/      real receipts + <id>.gold.json   (GITIGNORED — see Privacy)
    bench/corpus/unlabelled/  receipts with no gold, oracle-scored only  (GITIGNORED)
    bench/vocabulary/  labels.jsonl for Bench B          (GITIGNORED)
    bench/runs/        raw response artifacts + manifests (GITIGNORED — real receipt content)
    bench/results/     aggregate scores                  (committed)
    bench/prompts/     repair/arbitrate strategy prompts   (committed)
    bench/pricing.json pinned per-model USD pricing       (committed)
    bench/routing.json the frozen routing table           (committed)
    bench/src/         the harness itself                (committed)

Three things the bench and the app must agree on byte-for-byte live in `app/lib/`
and are imported from here, the same direction `prep.ts` and `reconcile.ts`
already point: the extraction prompt (`app/lib/prompts/extract.v*.md`), the
canonical contract (`app/lib/extraction-schema.ts`, re-exported by
`bench/src/schema.ts`) and its wire mirror (`app/lib/extraction-openai-schema.ts`).
The app ships the config this bench chose, so a second copy of any of them would
be a second experiment. Which prompt version runs is the app's own switch,
`EXTRACTION_PROMPT_VERSION` in `app/lib/extraction-prompt-version.ts`, along with
the request text sent beside the receipt. v2 to v4 add today's date to that text, and a
manifest doesn't record it: two runs of one of them on different days send slightly different
messages under one `promptHash`.
`bench/src/prompt.test.ts` pins each version's hash: `c94cac838173` for v1, the
value every stored run was scored under, `fd7b85de4a8f` for v2, `3b006e16926f` for v3
and `1a865e71e2f8` for v4, the live one. None of v2, v3 and v4 has a run yet.

`bench/` is its own standalone npm package — own `package.json`, own
`node_modules`, not an npm workspace — so a root `npm ci` (and every Vercel
deploy) never installs bench-only dependencies. The isolation is deliberately
one-directional: the bench imports the shared modules above from `app/lib/`,
and `zod` therefore resolves to the root install rather than a second copy
here, which is why `zod` is not in `bench/package.json` and why a root
`npm ci` has to have run before the bench does anything. See the root `bench:*`
npm scripts, or run directly:

    npm ci                                   # the bench reads app/lib/, so this comes first
    npm --prefix bench install
    npm --prefix bench run validate-corpus   # 39/39 parse + reconcile, writes corpus/splits.json
    npm --prefix bench run typecheck
    npm --prefix bench test                  # synthetic fixtures only — no corpus, no API keys

`run`, `run-unlabelled` and `blind-check` load their keys from the repo root's `.env`, which has
to exist.

`corpus/splits.json` (dev/test, stratified by capture type and length
bucket, assigned by a deterministic hash of the receipt id) is itself
gitignored along with the rest of `bench/corpus/` — it's derived from the
corpus, not hand-authored, and would otherwise leak the real
`YYYY-MM-DD_store_NNN` ids the anonymization note below exists to avoid.

## Privacy

Portuguese receipts print the customer's **NIF**, the last four card digits, store addresses, and
a complete record of what the household eats. This repo is going public. `bench/corpus/` and
`bench/vocabulary/` are gitignored; commit `bench/results/` only.

Consequence, and a correction to an earlier assumption: **the gold set cannot double as a CI
regression suite**, because CI cannot see the corpus. If CI coverage is wanted, hand-build two or
three fully synthetic receipts containing no real data.

## Naming

`YYYY-MM-DD_store_NNN.ext` — date from the receipt, lowercase ASCII store slug, zero-padded
sequence. Gold sits beside it as `<id>.gold.json`.

Convert HEIC to JPEG for tooling. Keep full resolution and **do not pre-boost contrast** — the
pipeline must cope with faded input, and baking in enhancement hides the weakness being measured.

## The reconciliation oracles

Receipts validate themselves. This is what makes extraction measurable at scale without
labelling, and it is what caught a three-item omission on the very first hand-transcribed receipt.

1. **Global** — `Σ totalPriceCents == totalPaidCents`.
2. **Per VAT class** — every Portuguese receipt prints a VAT summary block. This is a
   *partitioned* check, so a failure localises the error to a subset of lines rather than merely
   saying the receipt is wrong. Strictly more useful than the global check.
3. **Savings** — where a loyalty total is printed (Lidl "Total Poupança", Pingo Doce
   "TOTAL POUPANÇA"), `Σ discountCents` must match it.
4. **EAN checksum** — where a barcode is printed, its check digit validates the digits were read
   correctly.

Never adjust a line to force reconciliation. A gold file that does not balance is a gold file with
an unresolved question in it.

## Gold schema (Bench A)

Per receipt: `store`, `transactionDate`, `currency`, **`receiptKind`**, **`pantryRelevant`**,
`totalPaidCents`, and where printed `totalSavingsCents`, `loyaltySavingsCents`,
`reportedSavingsCents`, `basketDiscountCents`, `cardBalanceUsedCents`, `amountDueCents`,
`lineRoundingDeltaCents`.

`cardBalanceUsedCents` is loyalty-card balance printed as coming off before the total to pay.
`totalPaidCents` is the amount *before* it, and no oracle reads the field. `amountDueCents` is the
printed total to pay, after it. A store card printed *below* that total is how it was paid, and goes
in neither. No gold receipt has either field yet and the scorer leaves them unscored, so a run can't
yet show v4's card-balance rules working.

Per line: `rawName`, `quantity`, `unit` (`pieces` | `kg` | `l`), `unitPriceCents`,
`grossPriceCents`, `discountCents`, `totalPriceCents`, `taxClass`, `taxRatePercent`, and where
printed `storeSection`, `storeProductCode`, `ean`, `originalUnitPriceCents`, `loyaltyDiscountCents`,
`discountPercent`, `lineKind`, `isDeposit`.

`l` is a volume printed as the amount sold (fuel, a drink from a tap), never a pack size in the
name — `AGUA 1,5L` is one piece.

`lineKind` defaults to `product` and is only written when a line is something else — `service`,
`fee`, `prepared-food`, `household-goods`, `personal-care`, `deposit`. A `deposit` line (a bottle
deposit charged, or a deposit voucher refunded at a negative amount) also carries `isDeposit: true`,
the flag the app reads; the scorer compares `lineKind` and leaves `isDeposit` unscored. No gold
receipt has a deposit line, a litre line or a two-digit-year date yet, so a run can't yet show the
v2 rules for them working — only that v2 broke nothing else.

Invariant: `grossPriceCents - discountCents == totalPriceCents`.

Money is integer cents, never floats — same rule as the app.

`lowConfidence` lists field names that are a judgement call or genuinely hard to read. Do not
silently guess; record the doubt.

## Scoring (Bench A)

`bench/src/score/` turns a prediction into numbers. It is pure, network-free and unit-tested, and
none of it needs an API key.

**Alignment before comparison.** Predicted lines are not index-aligned to gold — models drop, split,
merge and reorder. Lines are paired by solving an assignment problem (Hungarian) over a cost matrix
of name similarity plus net-total agreement. It has to be a true assignment, not a greedy per-name
lookup: `slovyankyy-A` prints the same category label twice at different prices, and greedy matching
would turn a correct extraction into one dropped line plus one hallucinated one. Unmatched gold =
**dropped**; unmatched prediction = **hallucinated, or half of a split**.

**Names are prefix-tolerant**, per the `lidl-A` render-truncation case, and gold's
`rawNameFromTextLayer` is accepted as an alternative correct reading. Tolerance has a floor: a
fragment shorter than 6 characters, or under 60% of the full name, is not a match.

**Conventions are bridged, not assumed.** Gold records gross + discount; the app records a
post-discount price. Both reduce to `netTotalCents`, so the money comparison is convention-free. An
adapter that cannot report a field has it scored **not-attempted** — never wrong — and every report
prints the not-attempted set, so a lossy adapter is not flattered by high accuracy over fewer
fields. Verdicts are `correct` / `wrong` / `missing` / `fabricated` / `not-attempted` /
`not-applicable`; the last two stay out of the denominator, and `missing` is split from `fabricated`
because inventing data is worse than dropping it. Printing the not-attempted set turned out not to
be enough on its own — a reader still has to remember it while reading the accuracy column — so
`derive-routing` now also *gates* on it: see `REQUIRED_FIELDS` under **Routing** below.

**The date is scored twice, at two granularities.** `transactionDate` is compared at whatever
precision the adapter declares (`dateGranularity`, `"second"` unless a tool has no time field at
all), and `transactionDay` is compared at the date half for **every** config. One number without
the other cannot tell "landed on the wrong day" apart from "read the day and not the clock", and
those are different failures: the first corrupts any time series built on it, the second is
cosmetic. Only `transactionDate` counts toward `receiptExact`.

**Metrics**, all reported per stratum: `receiptExact`, `lineF1`, `lineExact`, `droppedLineRate`,
`extraLineRate`, `totalPaidExact`, `dateExact`, `storeMatch`, per-field accuracy,
`reconcilePassRate`, `hardFailureRate`, cost per receipt and latency p50/p95. Line rates are
micro-averaged over lines; `receiptExact` is macro over receipts. Per-field accuracy is conditional
on the line being matched at all, so it is only readable next to `droppedLineRate` — a config that
silently drops what it cannot read would otherwise look better the worse it gets.

**Mutation validation.** The scorer is proved correct before any model call exists: gold scored
against itself must be exactly 100%, and gold scored against a deliberately mutated copy — dropped
line, split line, reordered lines, one-cent price shift, truncated name, net-only conversion — must
move the targeted metric by the predicted amount. Two of those cases are findings in themselves: a
split line keeps every sum intact, so the oracles pass a receipt that is wrong, and a net-only
extraction cannot satisfy the savings oracle at all. The same suite runs against the real corpus
locally (all 39 receipts) and skips in CI, where the corpus does not exist.

**Reports are anonymized by construction.** `bench/results/` is committed to a public repo, so
receipt ids are hashed (`r-7f3a`) and only aggregates are printed. `writeReport` re-checks the
finished Markdown against the corpus's own item names, store names, addresses and ids before
writing, and refuses to write on a hit. A hit is fixed by rewording the report, never by shrinking
the forbidden set.

## Preps (Bench A)

`bench/src/prep.ts` turns a corpus source file into what an adapter actually reads. Four named
preps compete head to head, one variable at a time against the same model and prompt:

- **`raw`** — the control, and what the app does today.
- **`downscale-fit`** — resize to the provider's documented pixel budget ourselves (`downscale.ts`),
  so the number is known instead of inferred.
- **`tiled`** — split a tall image into overlapping vertical strips (`tile.ts`), each individually
  within budget, call the adapter once per strip, and merge the results (`merge-tiles.ts`). A short
  image plans one strip and behaves exactly like `raw`.
- **`cropped`** — detect the receipt's bounding box with a brightness heuristic (`crop.ts`) and crop
  the background out before the same fixed-budget resize `downscale-fit` uses.

**Result, from a real dev-split run (`bench/results/prep-variants.md`): `cropped` is a small, mixed
win, mainly in cost and latency (44% lower p50 latency, same $/receipt as `raw`); `tiled` is a clear
loss** — `totalPaidExact` and `reconcilePassRate` both collapse to 0.0% and `extraLineRate` roughly
quadruples, because a schema-required field (like the total) a tile can't see still gets *some*
answer, and a tile has no way to know it is a partial crop, so summary text gets read as if it were
a product line. Neither is a dedup-tuning problem — see `prep-variants.md` for the full mechanism
and the corrected-mid-experiment dedup fix that narrowed but did not close the gap. `tiled` is a
documented dead end in its current independent-single-image-per-tile form, not a routing candidate;
`cropped` is.

`anthropic-vision`'s 8000px rejection and `aws-textract`'s 10MB ceiling (both below) were meant to
be the concrete payoff of `tiled` fixing itself. **The `anthropic-vision` half is confirmed**: a
targeted 2-receipt run against the only two dev-split receipts `raw` actually hard-fails on (both
Lidl app-share PNGs) extracted cleanly under `tiled` — 0 hard failures. Accuracy on those two stays
poor (`lineF1` 35.0%, n=2, the corpus's hardest aspect ratios), consistent with `tiled`'s accuracy
loss above — `tiled` turns a crash into a bad-but-present answer, not a good one. **The
`aws-textract` half is a mixed result, not a fix**: a full 13-receipt dev-split run
(`bench/results/aws-textract__analyze-expense__tiled__dev__2026-08-25T20-12-33-785Z.md`) found
`aws-textract` never actually hits its 10 MB ceiling on this corpus (`raw`'s one dev-split failure
was a transient DNS error, not a size rejection), so there was no crash to fix — `tiled` instead
roughly doubles `app-share`/`text-quality` `lineF1` (41.4% → 84.5%, same header-in-view-or-not
mechanism as `local-ocr`) while cutting `photo`/`thermal` `lineF1` (90.2% → 66.1%) and collapsing
`dateExact` (53.8% → 23.1%) and `totalPaidExact` (69.2% → 53.8%) via the same
merge-picks-header-from-first-tile/totals-from-last-tile artifact as `openai-vision`'s tiled run,
at 3.4x the cost. Not a routing candidate: `local-ocr:gpt-4o-mini` already beats 84.5% on
`tall-narrow-render` (100% `lineF1`), and `aws-textract:raw` already wins `large-photo` types
`tiled` would otherwise help.

## Running (Bench A)

    npm --prefix bench run run -- --config openai-vision:gpt-4o-2024-11-20 --split dev --prep raw
    npm --prefix bench run report -- --run <runId printed above>

`bench run` calls one `(adapter, model, prep)` config over every receipt in a split and writes one
artifact per receipt to `bench/runs/<runId>/`, plus a `manifest.json` recording the prompt hash,
adapter version, git SHA and corpus hash that produced them. **This costs real money** — check the
receipt count and the model's price before pointing it at `--split test`. `bench report` scores an
existing run against gold and writes the anonymized Markdown to `bench/results/`; it never calls a
model, so a scorer bug is free to re-run.

**The adapter seam.** `bench/src/adapters/types.ts` defines `ExtractionAdapter`; each one is looked
up by id from `bench/src/adapters/registry.ts`. Seven are registered. The five prompt-driven
adapters all read the live `app/lib/prompts/extract.v*.md` — one shared, model-agnostic prompt,
hashed into every manifest — and the two doc parsers read no prompt at all (see **Doc parsers are a different
shape** below):

- **`openai-vision`** — any OpenAI vision-capable model, reading a prepared image under any of the
  four preps above. The model is a run parameter, not hardcoded — `gpt-4o-2024-11-20` and
  `gpt-5.5-2026-04-23` are two *configs* of this one adapter.
- **`pdf-text`** — reads a PDF's `pdftotext`-probed text layer with a cheap text-only model,
  instead of paying vision prices to re-read a rendering of the same text. Only accepts inputs
  `prep.ts` already found a usable text layer in; a scanned PDF with no text layer is nobody's
  adapter yet (`accepts()` returns false, the runner skips it with a recorded reason).
- **`anthropic-vision`** — any Claude vision-capable model. Structured output is single-tool
  `tool_choice`, Anthropic's equivalent of strict mode. Only accepts the image mimes Anthropic
  actually reads (`isSupportedImageMime`) and rejects images wider than 8000px, which is the Lidl
  app-share PNGs' whole aspect-ratio problem — `tiled` fixes this by feeding each strip under the
  limit, confirmed on the two dev-split receipts that actually hit it (see Preps above); accuracy on
  those two stays poor, so `tiled` unblocks the crash, not the reading. This adapter shares
  `adapters/anthropic-client.ts` with
  `blind/anthropic-blind.ts` (the unregistered pass `chore/bench-blind-transcription-check` used to
  measure gold's anchoring bias at 0.0% before this adapter was allowed to exist — see Anti-anchoring
  below).
- **`gemini-vision`** — any Gemini model, reading a prepared image via `responseJsonSchema`
  structured output. Requires `GEMINI_API_KEY`, not present in this repo's `.env` at the time this
  adapter shipped, so it has not yet had a real dev-split run — it is skipped with a recorded reason
  on a keyless run, same as any other adapter missing its env var.
- **`azure-doc-intelligence`** — Azure AI Document Intelligence's `prebuilt-receipt` model. Reads
  images and PDFs alike (a PDF goes over as the file, never as its probed text layer — the layout is
  half of what the model uses). Requires `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` and
  `AZURE_DOCUMENT_INTELLIGENCE_KEY`.
- **`aws-textract`** — AWS Textract's `AnalyzeExpense`. Requires `AWS_REGION`, `AWS_ACCESS_KEY_ID`
  and `AWS_SECRET_ACCESS_KEY`, and declines any prepared file over the synchronous API's 10 MB
  ceiling in `accepts()` rather than spending a call to earn a 400 — the same shape of limit as
  `anthropic-vision`'s 8000px one, though this corpus never actually reaches it; `tiled` +
  `aws-textract` was verified and is not a routing candidate (see Preps above).
- **`local-ocr`** — the zero-marginal-cost floor. `bench/src/adapters/tesseract.ts` shells out to
  the local `tesseract` CLI (not on the machine by default — `brew install tesseract`, plus
  `por.traineddata` dropped into its `tessdata` dir by hand, since the formula ships only
  `eng`/`osd`/`snum` and this corpus is Portuguese) to OCR the prepared image, then hands the
  recognized text to a cheap text-only model — the same text-instead-of-image shape `pdf-text` uses
  for a PDF's probed text layer. Only the OCR step is free; the model call still costs (a fraction
  of a cent — no image tokens). Accepts any image, same as `openai-vision`.

  A real dev-split run (`local-ocr:gpt-4o-mini-2024-07-18:raw`, 12/13 receipts — one PDF-only
  receipt skipped, `accepts()` correctly declines it) landed `lineF1` 45.5% against
  `openai-vision:gpt-4o-2024-11-20`'s 72.3% on the same 12-receipt pairing, `receiptExact` 0.0% for
  both (`bench compare`: meanDiff +0.0pt, CI `[+0.0, +0.0]`pt, n=12 — the metric is already at floor
  for both configs, so this pairing has nothing left to resolve). The per-stratum table is the real
  finding: `app-share` and `text-quality` strata (clean rendered screenshots) score `lineF1` 100%
  with 0% `droppedLineRate`, while every `photo`/`thermal` receipt (24 MP phone photos of thermal
  paper, at full resolution — `raw` prep does no downscaling) drops 100% of its lines. Raw local OCR
  reads a clean flat screenshot about as well as a vision model and cannot read a photographed
  thermal receipt at all — a sharper, cheaper preview of the "model or pixels?" question the Preps
  section above answers: `cropped` helped a vision model modestly; whether it (or `downscale-fit`)
  moves this floor's photo score at all is untested — `local-ocr` was not re-run under the new
  preps in this PR.

A real dev-split run (13 receipts) confirmed the loop for both, at essentially zero net cost — both
services' free tiers cover this corpus outright (Azure F0: 500 pages/month; Textract: 100 pages/
month for the first three months), though the report prints the pay-as-you-go rate regardless
(~$0.12 each, `pricing.json`'s note explains why). `receiptExact` on `dev`: Azure 7.7% (1/13, one
transport hard failure — an `InvalidRequest` Azure gave no further detail on), Textract 0.0% (13/13
extracted, 0 exact). `bench compare` against the existing `openai-vision:gpt-4o-2024-11-20` dev run:
Azure +8.3pt meanDiff, 95% CI `[+0.0, +25.0]`pt (n=12, interval touches zero — no winner callable at
this n, same regime as the `anthropic-vision` comparison in PR-6); Textract +0.0pt, CI `[+0.0,
+0.0]`pt (every paired receipt tied at 0, n=12). Read `lineF1` next to `receiptExact` if you want a
less all-or-nothing read: Azure 84.4%, Textract 75.1%, both above `gpt-4o`'s own dev-split lineF1
of 72.3% (same 12-receipt pairing) — this is the *mapper*'s ceiling on structured fields the LLM
adapters aren't handed for free (see the asymmetries above), not a vision-quality comparison, and
`baseline.md` is the `test` split so it is deliberately not the number quoted here.

`openai-vision`, `pdf-text` and `local-ocr` go through `bench/src/adapters/openai-client.ts`, which uses the
OpenAI SDK's `zodTextFormat` on the Responses API (strict structured output) against
`bench/src/adapters/openai-schema.ts` (a re-export of `app/lib/extraction-openai-schema.ts`) — a
wire schema that mirrors the canonical contract but with
every optional field `.nullable()` instead of `.optional()`, because OpenAI's strict mode requires
every property present and signals "absent" with `null`. `anthropic-vision` and `gemini-vision`
reuse the exact same wire schema: Anthropic's tool `input_schema` and Gemini's `responseJsonSchema`
both accept the JSON Schema `z.toJSONSchema` derives from it, `anyOf`-nullables included. Every
adapter's mapper turns `null` back into `undefined` and re-validates against
`canonicalReceiptSchema`, which stays the single source of truth for a valid extraction — for the
doc parsers too, whose mappers reach it from a completely different starting shape. A failure at any stage — transport, invalid JSON, schema, or an explicit refusal/safety
block — becomes a typed `AdapterResult.failure` the scorer counts as a hard failure, never an
uncaught exception.

**Doc parsers are a different shape, and the report says so rather than hiding it.** Azure and AWS
sell a fixed receipt schema, not a model you instruct, and four things follow that a reader
comparing their column to a model's needs to know. All four are declared on the adapter and flow
into the report's caveats automatically:

- **No prompt.** `usesPrompt: false`; the manifest records `null` for the prompt file and hash, and
  the report prints `n/a`. The variable under test for these configs is the **mapper**
  (`azure-map.ts`, `textract-map.ts`), which is why the adapter version embeds the mapper version
  (`v1+map-v1`).
- **Net-only discounts, which makes three of the four oracles vacuous.** These services report one
  price per line, so the mapper sets gross = net and discount = 0 (`grossPriceCents` and
  `discountCents` are scored `not-attempted` by convention). The per-VAT-class oracle then passes
  trivially, and the savings and EAN oracles have nothing to fire on: `reconcilePassRate` for a
  doc-parser run is the **global total check alone**, and is not comparable like-for-like against a
  config that reports gross and discount separately.
- **A narrower schema.** `taxClass`, `taxRatePercent`, `storeSection`, `ean`, `lineKind`,
  `totalSavingsCents` and `basketDiscountCents` are `notAttemptedFields` for both, plus `unit` for
  Textract. A mapper must still put *something* in the canonical contract's required fields, so it
  writes a sentinel that can never coincidentally equal a gold value (`bench/src/adapters/doc-parser.ts`)
  — and no sentinel is ever borrowed from this corpus's habits: a missing currency becomes ISO
  4217's `XXX`, never `EUR`. The anti-leak rule covers mappers exactly as it covers prompts. The
  dividing line: a field the schema **cannot express** is not-attempted, while a field it **has a
  slot for and did not fill** keeps its sentinel and scores wrong, because that is what a consumer
  of the tool would actually experience. (Textract's `DISCOUNT` summary field is the awkward case —
  it exists, but the API does not define whether it is a basket-level deduction or a
  merely-reported savings figure, and those two readings have opposite oracle consequences, so
  neither is claimed.) Since `derive-routing`'s `REQUIRED_FIELDS` gate landed, this narrower schema
  also means neither doc parser can *win* an input class — both are still run, scored and listed,
  with the fields they cannot express named in the class notes.
- **A date with no time, for Textract.** `INVOICE_RECEIPT_DATE` has no companion time field, so the
  adapter declares `dateGranularity: "day"` and scoring compares the date half only — a convention
  bridge of the same kind as the discount one, not a free pass. Azure has a real `TransactionTime`
  field, so it stays at second precision and a missed time counts against it.

Textract also returns every value as raw page text, so its mapper parses money, quantities and
dates itself (`textract-parse.ts`). Two assumptions are recorded there because they are choices:
**an ambiguous numeric date is read day-first** (`03/04/2026` is 3 April — a locale property of
where the receipt was printed, not a fact about this corpus), and **a two-digit year is 20xx**.
Money and quantities deliberately disagree about one rule: `1.234` as money is one thousand two
hundred and thirty-four, while `0,652` as a quantity is 652 grams.

**Floating aliases are refused, and "pinned" means something different per adapter.** For a model
id, pinned means an explicit `YYYY-MM-DD` (or Anthropic's `YYYYMMDD`) snapshot date; `gpt-4o`,
`*-latest`, and dateless variants like `o4-mini` are all floating and `bench run` refuses them
unless you pass `--allow-floating`, because an alias silently re-points. The app holds itself to
the same rule: `app/lib/openai.server.ts` pins dated snapshots for both of its passes. An adapter can replace that rule with its own
service's versioning (`ExtractionAdapter.unpinnedReason`), and the two doc parsers do:

- Azure versions its behaviour by **API version**, not model id, so its config model string carries
  one — `--config azure-doc-intelligence:prebuilt-receipt@2024-11-30` is pinned, a bare
  `prebuilt-receipt` is not.
- Textract's `AnalyzeExpense` exposes **no version at all**. There is nothing to pin to, so
  `--config aws-textract:analyze-expense` always needs `--allow-floating`, and the report notes that
  the run may not reproduce. That is the honest record, not a formality to wave through.

**Cost is pinned, not guessed — and doc parsers bill per page.** `bench/pricing.json` has one entry
per priced model with a `retrievedAt` date, in one of two shapes: `inputPerMTokUsd`/
`outputPerMTokUsd` for a model billed per token, or `perPageUsd` for a doc parser billed per page.
The two are not interchangeable — `costUsdFor` refuses to price a per-page entry per token and
`costUsdForPages` vice versa, because a wrong number here would feed the accuracy-per-euro table.
Page counts come from each service's own response (Azure's `pages` array, Textract's
`DocumentMetadata.Pages`), never assumed to be 1. A model with no entry costs `undefined` in the
report, never a fabricated number — add an entry by hand before trusting a new model's cost column.

**`--repeat` measures run-to-run variance.** `bench run --repeat 3` writes three artifacts per
receipt; `bench report` now scores every repeat independently and the headline shows the unweighted
**mean across repeats** and the **spread** (`max − min`, a range — not a σ, standard error or CI),
e.g. `98.9% (mean of 3; spread 1.7 pp)`. Every other section still reflects repeat 0. A single-repeat
run is unchanged (`n = 1`, spread 0). If the repeats scored different receipt sets (a transient 500,
a mid-run abort) `bench report` throws rather than average an unequal set — `--intersect` scores only
the receipts common to every repeat and stamps the exclusions into the report. This is clean-experiment
rule 4, and per `bench/results/repair-strategies.md` it is **not optional** for a comparison on this
corpus: `temperature: 0` still spans 3.4 pt of `lineF1` across three calls seconds apart.

**Test-split touches are counted.** Every `--split test` run increments a per-config counter in
`bench/runs/test-touch-counts.json` (gitignored — local bookkeeping) and records the running total
in that run's manifest, so a report can print how many times its config has already touched `test`.

**Head-to-head comparisons use a paired bootstrap, never a bare mean subtraction.**

    npm --prefix bench run compare -- --a <runIdA> --b <runIdB> [--metric lineF1|receiptExact]

`bench compare` scores both runs (the same `scoreRun` path `bench report` uses — one scoring
implementation, not two that could quietly disagree), pairs them by receipt id, and writes a
seeded 10,000-resample bootstrap 95% CI on the paired metric difference to `bench/results/`,
alongside win/loss/tie counts — clean-experiment rule 5. `--metric` defaults to **`lineF1`**:
`receiptExact` sits at 0.0% for nearly every dev config, so it resolves nothing there; pass
`--metric receiptExact` to reproduce the older comparisons. A multi-repeat run is paired on its
**per-receipt mean across repeats**, which is the point of `--repeat` — it shrinks per-receipt draw
noise before the bootstrap. The header line states the metric, receipts paired and repeats per side.
The seed is fixed (`20260825`), so re-running the same two run ids reproduces the same file
byte-for-byte. It refuses
to compare across splits, and it prints — in the report itself, not just the console — whether the
interval excludes zero; **an interval straddling zero means the corpus cannot resolve a winner at
this n, and the report says so rather than letting a positive mean read as a result.** Only receipts
both configs actually scored are paired; one side skipping an input (see `anthropic-vision`'s
8000px limit above) excludes that receipt from both sides rather than counting as a loss.

## Strategies (Bench A)

    npm --prefix bench run run -- --config openai-vision:gpt-4o-2024-11-20 --split dev --strategy reconcile-repair
    npm --prefix bench run run -- --config openai-vision:gpt-4o-2024-11-20 --split dev --strategy self-consistency --k 3
    npm --prefix bench run run -- --config openai-vision:gpt-4o-2024-11-20 --split dev --strategy two-model-arbitrate --second anthropic-vision:claude-opus-4-5-20251101

A **strategy** is the fifth axis of `(adapter, model, prompt, prep, strategy)`: what a config does
with the calls it is allowed to make. The control is `single` — one call, which is what every run
before `bench/src/strategy/` did and what every Δ below is measured against. **Each strategy bills
more than one call per receipt, and the report prints how many.**

- **`reconcile-repair`** (`--rounds 1|2`, default 2) — extract once, run the receipt's own
  reconciliation oracles over the answer, and when one fails hand the model back its own JSON, the
  failing check and the same image. This is the strategy the corpus argues for: the oracles are
  free, fire per receipt, and a failing total is usually a *dropped line* — the exact defect the
  bench set out to measure. A repair round is **accepted only if it fails strictly fewer oracles**,
  a rejected round ends the loop, and the rejected round is still billed and still recorded.
- **`self-consistency`** (`--k`, odd, default 3) — call the same config k times and take a per-line
  majority vote. An even k is refused: an even vote has no majority.
- **`two-model-arbitrate`** (`--second <adapterId>:<model>`, required) — read the receipt with two
  different configs, count their disagreements, and pay for a third call — the primary config, shown
  both candidates **and the image again** — only where they disagree. Two identical answers cost two
  calls and return the primary's.

**Results, from real dev-split runs (`bench/results/repair-strategies.md`): none of the three is a
routing candidate, and one is a documented dead end.** All 12 scored receipts, `gpt-4o-2024-11-20`
as the primary. `reconcile-repair` fired on 7 receipts and returned a **byte-identical** receipt on
all 7 — a model shown its own JSON hands it back unchanged, confirmed against a multi-turn variant
of the same repair — for +82% cost and no change whatsoever. `self-consistency` suppresses lines
only one call saw (`extraLineRate` 8.0-9.1% across its own three calls -> 6.8% after the vote) at
+184% cost, and drags `reconcilePassRate` down because a field-wise vote can assemble a receipt that
no single call returned and that therefore need not add up. `two-model-arbitrate` against
`gpt-4o-mini` disagreed on **every** receipt, so its cheap-when-they-agree short-circuit never
fired; a second opinion is only worth arbitrating if it is close in quality, which needs a second
frontier key.

**The run-to-run spread this exposed matters more than any of them.** `temperature: 0` does not make
this config repeatable: three calls seconds apart span 3.4 pt of `lineF1` and 16.7 pt of
`reconcilePassRate` on the same 12 receipts. Every strategy delta above sits inside that. So does
most of what earlier single-run comparisons in `bench/results/` were read as saying — **`--repeat 3`
is not optional for any future comparison on this corpus** (clean-experiment rule 4, now with a
number attached).

**Three things about how this is wired, because each one bounds what the numbers mean.**

**A strategy is not an `ExtractionAdapter`**, for the same reason `routed` is not one: an adapter's
contract is one prepared input in, one result out, and every strategy is a loop around that
contract. They live in `bench/src/strategy/` and are scored like any other config. The extra rounds
reach the model through `RunConfig.prompt` — the composed text is the shared extraction prompt plus
a committed template (`prompts/repair.v1.md`, `prompts/arbitrate.v1.md`) plus the candidate JSON —
so every prompt-driven adapter supports every strategy the moment it is registered, and there is
exactly one repair rather than five subtly different ones. The two fixed-schema doc parsers take no
instructions at all and are **refused** a strategy rather than being run pointlessly. The manifest
records the hash of the *template*, never of the composed per-receipt prompt: the composed text
carries real receipt content, and the template is the part under experimental control.

**`temperature: 0` is not determinism, and the vote run measured how far from it we are.** The
bench pins `temperature: 0` wherever the provider allows it, which was expected to make k identical
requests return k identical answers and leave `self-consistency` with nothing to vote on. It does
not: on the dev split, three `gpt-4o-2024-11-20` calls made seconds apart returned **three distinct
answers on 10 of 12 receipts**, and only **11 of 61 kept lines (18%) were unanimous field for
field**. So the vote has real disagreement to work with, the strategy record's unanimity count is a
live measurement rather than a formality, and — see `results/repair-strategies.md` — the same
pinning cannot explain `reconcile-repair` returning byte-identical answers.

**Passing the oracles is not the same as being right.** `reconcile-repair` optimizes
`reconcilePassRate` directly, and a model can satisfy the total check by inventing a line as easily
as by finding the one it missed. So `reconcilePassRate` is *not* this strategy's success metric —
the gold-scored ones are. If `reconcilePassRate` rises while `lineF1` falls, the repair is
fabricating, and the report says so in as many words. The repair template tells the model in the
same terms ("an invented line that makes the total balance is a worse answer than an unbalanced
total"), and instructs it to return an unbalanced receipt unchanged when the paper itself does not
add up.

**Cost is measured per call, not estimated.** Every call a strategy makes is recorded on the
artifact with its own adapter and model, and `score-run.ts` prices each one at *its own* model's
rate before summing — pricing three calls at the primary's rate would be quietly wrong for
`two-model-arbitrate`, which always spans two models. A run id carries the strategy
(`...__raw__repair-k2__dev__...`), the `test` touch counter counts it as its own config, and a
`single` run's id is byte-identical to what it was before strategies existed.

A routed run takes no `--strategy`: the frozen table was derived from single-call runs, and layering
a strategy on top would score a config the table was never frozen against.

## Routing (Bench A)

    npm --prefix bench run derive-routing -- --run <devRunId> [--run ...] --fallback openai-vision:gpt-4o-2024-11-20:raw
    npm --prefix bench run run -- --config routed:accuracy --split test

Routing is an **output** of the bench, not an input to it. The per-class tables are already a
routing table — "which tool is best for which file" falls out of scoring for free — so
`bench derive-routing` makes it explicit: it reads dev runs that already exist on disk, re-scores
them (free, no network), and writes two artifacts.

- **`bench/routing.json`** (committed) — the frozen table the router reads. Nothing re-derives it at
  run time.
- **`bench/results/routing.md`** (committed) — the evidence behind every route, anonymized like any
  other committed report.

**Input classes are computed from the input alone** (`bench/src/input-class.ts`): file type, whether
`prep.ts` found a text layer, and pixel dimensions. Never from a gold file's `strata` — a router
that needed labels could not run in production, so scoring it against gold would measure a strategy
that cannot exist. The five classes are `pdf-text-layer`, `pdf-no-text-layer`, `tall-narrow-render`
(height/width ≥ 4), `large-photo` (≥ 8 MP and not tall-and-narrow) and `small-image`. Both
thresholds sit in the empty band between this corpus's two populations rather than being fitted to
them: the app-share PNGs measure aspect 7.6–8.6 and every photo 0.75–1.33; the photos are 12.2 MP
and 24.5 MP. `routing.md` prints how the classes line up against the gold strata, which is the
cross-check that each pixel rule found a real population.

**Two objectives, because they disagree.** `accuracy` takes the best config per class;
`accuracy-per-euro` takes the best `lineF1` per dollar. They are separate columns in the frozen
table and separate configs to run (`--config routed:accuracy`, `--config routed:accuracy-per-euro`).

**The selection rules are pre-registered in `bench/src/routing-derive.ts`, not chosen after seeing
the numbers**: the primary metric is `lineF1` (a class holds a handful of dev receipts, where
`receiptExact` is 0 for nearly every config and cannot separate them); a config must cover the whole
class to win it, and one that skipped part of it is listed with its coverage and excluded, since
ranking a config on the subset it accepted is the same sub-setting bias `bench compare` already
refuses; a config must also be able to *express* every field in `REQUIRED_FIELDS` (today the whole
scored contract), because a field it cannot express is scored `not-attempted` and left out of its
denominator, which grades it on fewer and easier fields than the configs it is being ranked against
— the same sub-setting bias one level down, and the reason `azure-doc-intelligence` held the
`large-photo` accuracy route until the gate landed; candidates within the class's tie band of the
best are treated as tied and broken on cost, then p50 latency, then run id; and each class carries a
paired bootstrap of the winner against its runner-up, so a lead that does not clear its own interval
is reported as a tie rather than dressed up as a choice. **The tie band is itself measured, not a
constant**: it is the widest run-to-run `lineF1` spread any eligible candidate for that class showed
across its own `--repeat`s — the most a config disagreed with *itself* on identical inputs — and
falls back to a labelled 2-point prior for a class where nothing was repeated (`tieBandFor` in
`routing-derive.ts`).

**The freeze is the whole point** (clean-experiment rule 10). Choosing the best tool per class using
test data is per-subgroup selection bias and would inflate the final number badly. The defence is
mechanical: the table is a committed file with a fingerprint, `bench derive-routing` refuses a
test-split run or a routed run as input, and `bench run --config routed:*` refuses to run at all if
the corpus hash has moved since the table was derived. Every routed run's manifest records the
table's fingerprint and the run ids it came from, and every artifact records the class it was put in
and the config that handled it — so a routed run's numbers can always be traced to the router that
produced them, and `bench report` scores it with each receipt's own adapter conventions rather than
one set for the whole run.

**A route target's id is `<adapter>:<model>:<prep>`, optionally followed by `:effort=<level>` and
`:verbosity=<level>` where the model takes those call params** (`formatRouteTarget`/
`parseRouteTarget` in `routing.ts`) — two reasoning efforts of one snapshot are two candidates at two
prices, not one config listed twice, which is why `RouteTarget` gained the two fields (routing table
version 2). The base triple under-describes the two composite adapters, though:
`local-ocr:gpt-4o-mini-2024-07-18:raw` is tesseract reading the image and the model only structuring
recognized text; `pdf-text:gpt-4o-mini-2024-07-18:raw` is `pdftotext` extracting the embedded text
layer and the model only structuring that. In neither does the model see a pixel — which is why a
cheap model can win a class there without it being a claim about that model's vision. Each adapter
declares its own one-line pipeline (`ExtractionAdapter.pipeline`) and `routing.md` prints them in a
roster above the tables, so a reader is never asked to decode a config id unaided.

**A run id and test-touch key both gain conditional trailing segments when the model actually
consumes `--reasoning-effort` or `--verbosity`** (`<adapter>__<model>__<prep>__[<effort>__][<verbosity>__]<split>__<timestamp>`
for the run id; `<adapter>:<model>:<prep>:<strategy>[:<effort>][:<verbosity>]` for the touch key) —
the three-part `<adapter>:<model>:<prep>` id above is otherwise ambiguous between two runs of the same
model at different reasoning-effort or verbosity settings. Both segments are gated on the model, in
`cli/run.ts`, before either flag's value ever reaches `buildRunId`/`touchKey`: `--reasoning-effort` is
opt-in and always omitted unless requested, and `--verbosity` defaults to `"low"` but only for a model
`supportsVerbosity` — a non-OpenAI adapter or an OpenAI model outside the reasoning-era family gets
neither segment, so every pre-existing config's run id and test-touch identity are unaffected by this
axis shipping. A routed run (`--config routed:<objective>`) doesn't thread either flag at all — the
frozen table's own targets decide their own configs.

**`routed` is deliberately not an `ExtractionAdapter`.** It picks a *prep*, and prep happens before
any adapter is handed anything, so an adapter is the wrong seam; it lives in
`bench/src/routed-run.ts` and is scored like any other config. It classifies from the `raw` prep
specifically — `downscale-fit`, `tiled` and `cropped` all rewrite the dimensions the classes are
defined over, so classifying a resized input would let the routing decision depend on the prep it is
supposed to be choosing.

**`large-photo`'s accuracy route changed once `gpt-5.4-2026-03-05` joined the candidate set** (a
new dev-split run, added to `derive-routing`'s inputs after the fact — still dev-only, the freeze
rule was not touched). It ties `claude-opus-4-5` and `gpt-5.5` exactly on `lineF1` (98.3%, n=10)
at roughly 1.98c/receipt — under half of Opus's 4.69c and a sixth of `gpt-5.5`'s 12.28c — which
flips the `accuracy` route to it. `reconcilePassRate` is 90.0%, below Opus's 100.0% — worth
weighing if reconciliation matters more than raw `lineF1` for a given use.

**`gpt-5.4-mini-2026-03-17` then took the `accuracy-per-euro` route from `azure-doc-intelligence`
the same way.** 94.8% `lineF1` (n=10, essentially tied with Azure's 95.0%) at 0.72c/receipt —
cheaper than Azure's 1.00c — and the same 90.0% `reconcilePassRate` as Azure. With this run,
**both `large-photo` objectives resolve to `openai-vision` configs**, so the frozen table no
longer needs an Anthropic or Azure client to serve its best-evidenced routes for the corpus's
dominant class — only `tall-narrow-render` (`local-ocr`, needing a local `tesseract` binary) and
`pdf-text-layer` (`pdf-text`) still route away from `openai-vision`.

**The `REQUIRED_FIELDS` gate then took `large-photo`'s accuracy route off `azure-doc-intelligence`
and gave it to `gpt-5.4-mini-2026-03-17:raw`** (95.7% `lineF1`, n=10, at 2.06c/receipt against
Azure's 95.0% at 1.00c). Azure had been winning on cost inside the tie band while being scored over
nine fewer fields than the configs it was tied with — it cannot express `taxClass`,
`taxRatePercent`, `storeSection`, `ean`, `lineKind`, `totalSavingsCents`, `basketDiscountCents` or
the gross/discount split — so the comparison that produced that tie was never like-for-like. Same
correction applies to `pdf-text-layer`, where both doc parsers are now listed rather than ranked.
Nothing was re-run: the gate is a selection rule, and the change is a re-derivation over runs that
were already on disk. Note that `bench/results/held-out-test.md` measured the *previous* table, so
this accuracy route currently stands on dev evidence alone.

**`gpt-5.4-nano-2026-03-17` then took `accuracy-per-euro` away from `mini` in turn, and this one is
a caveat, not an endorsement.** `nano`'s `lineF1`/$ ratio (441.2) beats `mini:raw`'s (46.5) only
because `nano` is extremely cheap (0.20c/receipt) — its absolute accuracy is markedly worse: 86.2%
`lineF1`, 13.8% `droppedLineRate` (vs `mini`'s 5.2%), and `reconcilePassRate` collapses to 60.0%
(vs `mini`'s 90.0%). The gap over `mini` is 1.86c a receipt — **$1.86/month at 100
receipts** — for materially more dropped lines and failed reconciliations. This is exactly the
failure mode the selection rules above warn about ("a ratio will happily crown a much less accurate
config that is much cheaper"): the frozen table takes `nano` because the rule is applied
mechanically and has no quality floor, but **`mini`, not `nano`, is the practical recommendation**
for anything that adopts this table. Read `accuracy-per-euro`'s absolute `lineF1` and
`reconcilePassRate` columns before taking its pick at face value, on this class or any other.

**Lead closed 2026-08-26: `detail: "original"` is now live for the models that support it.** The
Responses API migration (`feat/bench-openai-responses-api`) unblocked the request shape; a
follow-up PR wired `imageContent()` to request `"original"` for the `gpt-5.4`/`5.5`/`5.6` families
and fall back to `"auto"` for everything else (`gpt-4o` and earlier, which don't define the value).
A gpt-4o dev-split parity run confirmed the transport swap alone didn't move its numbers (`lineF1`
72.3% -> 72.8%, inside the ~3.4pt run-to-run noise already measured for this config). `gpt-5.4` and
`gpt-5.4-mini` were re-run on `raw`/dev with `"original"` active:

| config | lineF1 (large-photo) | reconcilePassRate | cost/receipt |
| --- | --- | --- | --- |
| `gpt-5.4` (pre) | 98.3% | 100.0% | 1.98c |
| `gpt-5.4` (post, `original`) | 98.3% | 100.0% | 4.21c |
| `gpt-5.4-mini` (pre) | 90.0% | 90.0% | 0.72c |
| `gpt-5.4-mini` (post, `original`) | 95.7% | 90.0% | 2.06c |

**`"original"` bought `gpt-5.4-mini` a real accuracy gain (90.0% -> 95.7% lineF1) but roughly
tripled its cost per receipt** (0.72c -> 2.06c) — it no longer clearly separates from `gpt-5.4`
itself on accuracy, while `gpt-5.4` stayed flat on `large-photo`'s already-easy dev evidence and
also roughly doubled in cost. Neither route in `routing.json` flipped (the `REQUIRED_FIELDS` gate above came later): `accuracy` still picked
`gpt-5.4:raw`, `accuracy-per-euro` still (mechanically, see the caveat above) picked
`gpt-5.4-nano:raw` — nano itself was **not** re-run with `"original"` (out of scope for this
retest per the decision below), so its number in the table is the pre-migration one and not
directly comparable to the freshly-run `gpt-5.4`/`gpt-5.4-mini` rows above it.

**Retest scope was deliberately narrow, not a full sweep** — decided when the migration landed:
re-run only the configs that could plausibly move a routing decision (`gpt-5.4`, `gpt-5.4-mini`,
plus a `gpt-4o` parity check), skip `gpt-5.5` (already loses the cost tie-break regardless of
`detail`), `gpt-5.4-nano` (already flagged not-recommended), and the `cropped`/`tiled` prep
variants (built to work around the pixel-budget problem `"original"` may make moot for the models
that support it). The `test` split was not touched.

## What 39 real receipts taught us

**Tax class codes are store-specific, and not always letters.** Eight conventions across 19
stores:

| Store | Codes |
|---|---|
| Lidl | `A`=23% `B`=6% |
| Continente | `A`=6% `B`=13% |
| Mercadona | `B`=6% `C`=13% `D`=23% |
| Auchan | `I1`=6% `I2`=23% |
| El Corte Ingles | `A`=6% `B`=13% `C`=23% |
| Pingo Doce | `C`=6% `E`=23% |
| Aldi | `1`=6% `2`=13% `3`=23% (numeric) |
| Froiz, Chen, Slovyanskyy, Minimix | the rate itself, printed inline |

The code alone is meaningless across stores, so `taxRatePercent` is recorded alongside it. The
**rate** is a useful free classification prior (6% is essential food, 23% is not); the code is not.
Note `A` means 23% at Lidl and 6% at Continente and El Corte Ingles — a model that learns the
letter rather than reading the VAT block will be confidently wrong.

**The tax marker's position varies.** Suffix at Lidl and Mercadona, prefix at Auchan (`I2 SALMAO
FUMADO`) and Pingo Doce (`C COXA FRANGO`), parenthesised prefix at Continente (`(A)`). It is a
column, not part of the name, and is stripped from `rawName` everywhere.

**Discounts have seven presentations.** A separate promo line under the item (Lidl); a
"Poupança Imediata" line with the amount in parentheses (Pingo Doce); a struck-through unit price
with no discount amount printed at all (Froiz); an unattributable basket-level "Freebie" (Normal);
a per-line percentage (Druni); two stacked tiers on one line (Lidl app); savings that are reported
but **not** deducted (Continente); and none (most). Gold normalises all of them to
gross/discount/net, keeping the old unit price in `originalUnitPriceCents` where that is all the
receipt gives you. See "Two more discount shapes" below for the two that break naive arithmetic.

**A rendered PDF and its own text layer can disagree.** `lidl-A` clips item 1 to
`SNACK DE BATATA ORIG` on the page while the text layer holds `SNACK DE BATATA ORIGINAL`. A
vision model and `pdftotext` therefore produce *different correct answers* for the same receipt.
Scoring rule: the text layer is canonical where one exists (the fuller string is better input to
entity resolution), and `rawName` is scored prefix-tolerant so a vision model is not penalised for
the PDF's own layout bug.

**Some receipts carry EANs.** Celeiro prints full EAN-13s next to its internal codes, and so does
El Corte Inglés — three receipts so far, all with valid checksums. That is the key Open Food Facts
is built around, so the ultra-processed-share feature is not automatically blocked on fuzzy name
matching — measure the EAN hit rate across the corpus before assuming it is.

**Some receipts carry internal product codes.** Froiz and Celeiro print stable per-store SKU ids.
Within one store that is a perfect entity-resolution key and beats any string matching.

**Store sections are free classification signal.** Pingo Doce (`TALHO`, `FRUTAS E VEGETAIS`,
`QUEIJOS`), Froiz, Continente (`Padaria`, `Take Away`) and Auchan (`Peixaria`) all print their own
department headers.

**Two addresses per receipt.** The store's and the legal entity's registered seat. Extractors
reach for the wrong one; gold records the store.

**Not everything is comma-decimal or Latin.** Supermercado Chen uses `.` as the decimal separator
and prints one product name in Chinese (`蔬菜`) under a Portuguese section label — and its own two
name fields disagree on another line (`arroz millet` / `arroz millket`), a typo preserved verbatim.

**Gold keeps discounts apart, and net is derived.** Gold records gross plus discount
separately because that is richer and net is derivable from it. The app's extraction shares that
contract now, but a tool that reports only the post-discount price is still right about the money:
the scorer compares net totals, or it would flag correct extractions.

**Some receipts contain no product information at all.** `slovyankyy-A` prints only
category labels — `BOMBONS /REBUCADOS`, `CERIAIS / SEMENTES`, and `ESPECIARIAS` **twice** at
different prices. Which spice was bought cannot be recovered by any model at any price. This is a
hard ceiling on item-level insight for some stores, not an extraction failure, and the Mirror
feature will have blind spots shaped like these stores. Bench A should score such receipts as
correct when the model returns the category label verbatim; Bench B must be able to say
"unresolvable" rather than guess.

**Some ground truth exists only in the buyer's memory, and it decays.** The Chen receipt's `蔬菜`
was frozen edamame and its `arroz millket` was millet — neither is derivable from the receipt.
Capture Bench B labels for opaque strings **at transcription time**, while the shopping trip is
still remembered. The photo is permanent; the memory is not.

**Receipts name staff.** El Corte Ingles prints an `ATEND. POR: <name>` line naming the cashier.
Third-party PII, and another reason the corpus never leaves this machine.

## How many receipts actually need hand-verifying

Fewer than forty. The reconciliation oracles score *any* receipt without a label, so the corpus can
grow indefinitely as unlabelled bench input. Hand-verified gold is only needed for what
reconciliation cannot check — `rawName` fidelity, dates, stores, and per-field precision. Around
25 receipts with good stratum coverage is enough for that; everything beyond that is better spent
on breadth of stores and formats than on depth of labelling.

## Unlabelled bench input

`bench/corpus/unlabelled/` is where that extra breadth goes: any number of receipt photos or PDFs,
no `<id>.gold.json` alongside them. There is no dev/test split (there is nothing to overfit a
prompt to) and no per-stratum reporting (an unlabelled receipt has no gold `strata` to carry) —
instead, each receipt is grouped by `InputClass`, the same pixel/text-layer-derived classes
`routing.md` uses, since that is computed from the input alone and needs no label.

    npm --prefix bench run run-unlabelled -- --config openai-vision:gpt-4o-2024-11-20 --limit 50
    npm --prefix bench run report-unlabelled -- --run <runId>

`run-unlabelled` takes a single `(adapter, model, prep)` config — no `--strategy`, no `routed`
meta-config, no `--repeat` — and `--limit` caps how many files it reads, in sorted filename order,
so a first run against a large drop of new photos can be a $-sized taste rather than the whole
directory. `report-unlabelled` re-derives each receipt's `InputClass` from the `raw` prep (a
decode/probe step, not a model call) and scores every extracted receipt by `reconcileReceipt()`
alone: `reconcilePassRate` and `hardFailureRate` per class, nothing that needs a label. Read
`reconcilePassRate` here as an estimate calibrated by the labelled corpus's own oracle-agreement
numbers (see "Oracles vs ground truth" in any `results/*.md`), not as ground truth itself — the
oracles do not catch every wrong `rawName`, date or store, only receipts whose arithmetic no longer
holds together.

**The rate is a weak prior, not a rule.** 6% mostly means essential food, but
`froiz-A` taxes cosmetic makeup-remover pads at 6% and the single-class VAT block
confirms it. Use the rate as a feature, never as a decision.

**Line totals do not always sum to the printed total, and that is not an error.**
`celeiro-A` prints lines summing to 1105 against a total of 1106: the store sums the
*unrounded* values (0.306 x 2.99 = 0.91494, 0.148 x 7.99 = 1.18252) and rounds once at the end.
A strict equality check fails a perfectly correct receipt. Reconciliation needs a tolerance of
about half a cent per weighed line, or a recomputation from quantity x unit price. Gold records
the gap explicitly as `lineRoundingDeltaCents`.

**Discounts can be basket-level and unattributable.** Normal prints a 'Freebie' of -120 against
the whole basket with no line to hang it on, so `totalPaidCents = Sum(lines) -
basketDiscountCents`. Its VAT block also reports the POST-discount amount, so per-class subtotals
must be compared net of the basket discount, not against raw line totals.

**Cash receipts print the tendered amount too.** `aldi-A` shows `EFETIVO 5,00` and
`TROCO 2,47` against a real total of 2,53. An extractor that grabs the largest money-like number,
or the last one before the VAT block, reports 5.00.

**Quantity is not always on the row it belongs to.** Aldi prints `3 x 0,17` on a separate line
*above* the product name. Minimix wraps long names mid-word across two lines
(`...Hozyayushik` / `a, 900g`), which can split one product into two.

**Not every line is a product.** Pingo Doce charges for a plastic bag; Normal's basket contains
only snacks from a cosmetics shop. The Mirror needs a notion of "not groceries".

**Near-identical names are not the same product.** `Banana kg` at 1,29/kg and `Banana da Madeira
kg` at 3,19/kg are different goods at the same store. Aggressive normalisation merges them and
quietly corrupts any price series.

## Relevance is two questions, not one

**`receiptKind`** says what kind of merchant this was. **`pantryRelevant`** says whether the
basket belongs in "what the household bought and consumed". They are separate because neither
answers the other:

- Starbucks and the Metro extract perfectly and must still never reach the Mirror — a coffee
  drunk on site and a zone-2 ticket are not groceries. Both `pantryRelevant: false`.
- Lindt is **not** a supermarket and **does** count: pick-and-mix chocolate is food that came
  home. Relevance is about *what* was bought, not *where*.
- Normal sells both. `normal-A` is batteries (excluded); the other two Normal
  receipts are snacks (included). **The merchant alone cannot decide this** — the basket does.
- Druni is cosmetics: every line is a genuine physical product, and the receipt is still
  irrelevant. That is exactly why line-level product-ness and receipt-level relevance are
  separate fields rather than one flag.

Currently 33 of 38 receipts are pantry-relevant (208 of 217 lines, EUR 469.37 of EUR 508.10).

## Two more discount shapes, bringing the total to seven

**Reported but NOT deducted** (Continente, `continente-A`). `POUPANCA 0,50` and
`Total de descontos e poupancas 0,50` describe a **shelf-tag promotion** — the yellow ticket read
`MANTEIGA S/SAL MIMOSA 250G 2,43 → 2,19`, so the printed line value is *already* the promotional
price and the poupança states what was saved against the pre-promotion one. The lines sum exactly
to the total. Subtracting the stated savings — which Lidl and Pingo Doce require — gives the wrong
answer. Gold keeps it in `reportedSavingsCents`, outside the arithmetic. **A
scorer that treats every printed "savings" figure the same way will be wrong on one chain or the
other.** `DESCONTO DIRETO` and `DESCONTO MENU` on the same chain work the same way. Prompts v1 and v2
told the model that any discount printed under an item comes off it, which is wrong here; v3 has it
compare the printed prices with the total first. The app also checks the answer in code
(`app/lib/receipt-settlement.ts`), and reads the receipt once more when it still doesn't add up
(`readAgain` in `app/lib/openai.server.ts`). The bench does neither: it scores one read, as the
model gave it.

**Two discount tiers on one line** (Lidl app receipts). A generic `Promoção` and a
`Promoção Lidl Plus` stack on the same item, each with its own receipt-level total, so
`loyaltyDiscountCents` is carved out of `discountCents` and both totals are checked separately.

**Per-line percentages** (Druni): `Dto. 10%` with the computed euro amount underneath, captured
as `discountPercent`.

## Lidl app exports are a third source type

Five receipts are PNGs produced by the Lidl Plus app's **share-receipt** feature — not screenshots
(`app-share`, `text-quality`): crisp rendered text at 1206px wide and up to 10k tall, with promo
lines in blue. They read as cleanly as a text layer but must still be processed as images, and
they carry no time-of-day.
They also cover a **second Lidl branch** (Fernão Magalhães as well as Agramonte) — same chain and
format, different store identity, which is precisely what the store-scoped alias lookup must
handle.

One carries a **zero-price line**: `PAO DE MISTURA DA BAVIERA` fully discounted to 0,00. It cost
nothing and was still taken home, so any "drop zero-value rows" cleanup would silently lose a
real product.

## A grocery receipt is not a grocery basket

`lidl-B` is one Lidl run containing two **sweaters** (`Camisola 2U L Pr Ver-0495637`,
with the SKU welded into the name), bin bags, cotton pads, and sixteen food lines. The receipt is
`pantryRelevant: true` and four of its twenty lines still are not food.

So relevance cannot be a single per-receipt flag in either direction: Starbucks is excluded whole,
Normal depends on the basket, and Lidl needs **per-line** judgement inside an included receipt.
That is what `lineKind` is for.

## Weight that the receipt refuses to tell you

Continente sells bananas by weight — you weigh them, it prints a tag, the till scans it — and then
prints **neither the kg nor the €/kg**, only the line total. Gold records `quantity: null`,
`unit: "kg"`, `unitPriceCents: null` rather than inventing `1 piece`, because a fabricated unit
price silently corrupts any price-per-kilo series. Stratum: `weight-omitted`.

The mirror-image quirk: lines that *are* `pieces` often carry their pack size inside the name
(`MIRTILO 500 G`, `BATATA CONSER VERMELHA 3 KG`, `AMORA 250g`). The weight is present, just in the
wrong field — which makes pack size recoverable by normalisation, and makes "quantity 1" and
"500 g" both true at once.

## Rows that look droppable and are not

Three classes of line that a naive cleanup deletes and should not:

- **Zero-price** — fully discounted to €0,00 but taken home (`PAO DE MISTURA DA BAVIERA`).
- **Fully promotion-funded** — the price is real but paid for by an offer.
- **Points-redeemed** — the same shape, funded by loyalty points rather than cash.

All three are products the household acquired and consumed. Spend is zero; consumption is not. Any
"what did we eat" answer that filters on `totalPriceCents > 0` is wrong.

## Corpus status

39 receipts, 237 line items, EUR 555.37, spanning **2025-09-17 to 2026-08-23** — eleven months,
19 stores. All 39 reconcile with zero failures.

Repeat purchases already present (`QUEIJO COTTAGE` 3x, `PEPINO` 3x, `BANANA` 3x, `KEFIR NATURAL`
3x, `Pelmeni com carne de peru Germes` 2x), and `PEPINO` already shows real price movement across
2,65 -> 1,99 -> 1,50 -> 1,15 EUR/kg. The personal-inflation feature is no longer blocked on
waiting for history.

Thin strata worth targeting next: `faded` (1) and `creased` (2) — the genuinely hard photo cases.
Everything else is now covered.

## Anti-anchoring

Model-assisted transcription is fine where an independent oracle validates it — the arithmetic
above covers prices and quantities. It is not fine for `rawName`, dates or store, which have no
oracle; verify those by eye.

Gold's `source.transcribedBy` records the provenance: Claude transcribed it, a human verified it.
That makes the gold set non-independent evidence for a Claude extractor, but only on the
oracle-free fields — so the blind check measures how large that exposure actually is, and
**`results/anchoring.md` carries the number**. Read that file before trusting any cross-vendor
`rawName` comparison.

**The measured handicap is 0.0%** (all three blind passes, adjudicated by eye against the source
images — see `results/anchoring.md`), which is what cleared `anthropic-vision` to be registered in
`adapters/registry.ts` at all. That is a floor, not a guarantee: an error every blind pass
reproduces raises no disagreement and is invisible to this method. Any cross-vendor `rawName`
comparison should still be read with that in mind, even though the number found is zero.

### Running it

```
npm --prefix bench run blind-check -- run --pass openai --model gpt-5.5-2026-04-23
npm --prefix bench run blind-check -- run --pass claude-opus-5 --model claude-opus-5 --allow-floating
npm --prefix bench run blind-check -- run --pass claude-opus-4-5 --model claude-opus-4-5-20251101
npm --prefix bench run blind-check -- worksheet   # free, re-runnable, merges existing verdicts
npm --prefix bench run blind-check -- report      # writes results/anchoring.md
```

Dev split only, by design: the bias is a property of the *labelling process*, which was uniform
across all 39 receipts, so dev generalizes — while reading test images by eye is exactly the
erosion the touch counter exists to prevent.

`worksheet` writes `runs/blind-check/worksheet.md` (read this next to the images) and
`worksheet.json` (record verdicts here). Regenerating merges verdicts already recorded, so
adjudicating across several sittings is the expected path.

### What the first run taught us

- **Two Claude passes, not one.** Gold records its author only as "claude-opus", so both the
  current floating `claude-opus-5` and a pinned older `claude-opus-4-5-20251101` are run. Each
  gets its own delta against the single non-Claude reference.
- **The reference pass has to be strong.** A weak reference inflates the delta with capability
  gap that has nothing to do with anchoring, which is why this uses the strongest pinned OpenAI
  model rather than the `gpt-4o` config `results/baseline.md` was measured on.
- **No pass is temperature-pinned.** Current Claude models reject `temperature` outright, and
  OpenAI's reasoning-era models accept only their default — so every pass runs at its provider
  default and the run-to-run spread is unmeasured.
- **Anthropic rejects images over 8000px.** The app-share PNGs (1206 x ~10000) fail under `raw`,
  so they are excluded from the sample: a receipt only scores when *every* pass read it, or the
  passes would have different denominators and the pairing would break.
- **`lineKind` measures schema convention, not reading.** It produced 57 of 90 disagreements in
  the first run, 56 of them a model labelling an ordinary line `"item"` where gold leaves it
  absent. It is excluded from the scored set for that reason; see `src/blind/fields.ts`.
- **`claude-opus-5` sometimes nests the tool payload** one level deeper as `{ input: {...} }` —
  5 of 12 receipts on the first run. Unwrapped rather than recorded as a hard failure, since it
  is a framing difference, not a failed transcription.

## Strata

`text-pdf` · `photo` · `thermal` · `faded` · `creased` · `has-discounts` · `store-sections` ·
`store-product-codes` · `has-ean` · `non-latin-script` · `dot-decimal` · `weighed-items` ·
`tax-code-prefix` · `render-truncates-names` · `single-item` · `short` · `medium` · `long`

Report accuracy **per stratum**. "94% overall" is not actionable; "99% on text-layer PDFs, 71% on
faded thermal" is.

## Anonymization note

Receipt IDs in this file are anonymized (`store-A`, `store-B`, ...) rather than the real
`YYYY-MM-DD_store_NNN` filenames used in `bench/corpus/` — the findings don't depend on the
real date, and there's no reason this file should map out a real shopping timeline. The real
IDs stay in the gitignored corpus, where `<id>.gold.json` still names the exact receipt each
note refers to.
