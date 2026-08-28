# Routing table (Bench A)

Which extraction config handles which kind of input, derived from the dev
split and **frozen** before any of it touches test. Choosing the best tool
per class using test data is per-subgroup selection bias; the defence is
that this table is a committed file with a fingerprint, and every routed
run records which fingerprint produced it.

## Provenance

- table fingerprint: `d21009b8ddd5` (version 2)
- derived from split: `dev`
- primary metric: `lineF1`
- corpus: `e117eb0ff6a8`
- derived at: 2026-08-28T09:40:26.469Z
- git: `ae37ada8af979cb95d080e5a4a6080e362e24aa4`
- generated: 2026-08-28T09:40:26.469Z

Candidate runs (17):

- `openai-vision__gpt-4o-2024-11-20__raw__dev__2026-08-27T11-57-39-103Z`
- `openai-vision__gpt-4o-2024-11-20__cropped__dev__2026-08-25T14-43-14-089Z`
- `openai-vision__gpt-4o-2024-11-20__tiled__dev__2026-08-25T14-47-19-729Z`
- `openai-vision__gpt-5.5-2026-04-23__raw__dev__2026-08-24T21-32-50-488Z`
- `openai-vision__gpt-5.4-2026-03-05__raw__low__dev__2026-08-27T11-51-33-677Z`
- `openai-vision__gpt-5.4-2026-03-05__raw__medium__low__dev__2026-08-27T11-53-35-432Z`
- `openai-vision__gpt-5.4-mini-2026-03-17__raw__dev__2026-08-26T14-30-25-382Z`
- `openai-vision__gpt-5.4-mini-2026-03-17__raw__medium__low__dev__2026-08-27T11-40-18-044Z`
- `openai-vision__gpt-5.4-mini-2026-03-17__raw__high__low__dev__2026-08-27T11-47-45-583Z`
- `openai-vision__gpt-5.4-nano-2026-03-17__raw__dev__2026-08-26T12-01-06-097Z`
- `openai-vision__gpt-5.4-nano-2026-03-17__raw__medium__low__dev__2026-08-27T11-55-36-960Z`
- `azure-doc-intelligence__prebuilt-receipt@2024-11-30__raw__dev__2026-08-27T14-07-09-342Z`
- `anthropic-vision__claude-opus-4-5-20251101__raw__dev__2026-08-25T08-35-16-988Z`
- `anthropic-vision__claude-opus-4-5-20251101__tiled__dev__2026-08-25T15-21-06-871Z`
- `aws-textract__analyze-expense__raw__dev__2026-08-25T12-28-22-831Z`
- `local-ocr__gpt-4o-mini-2024-07-18__raw__dev__2026-08-25T14-14-36-364Z`
- `pdf-text__gpt-4o-mini-2024-07-18__raw__dev__2026-08-25T15-49-53-313Z`

## Selection rules

- **Primary metric is `lineF1`.** A class holds a handful of dev
  receipts, where `receiptExact` is 0 for nearly every config and cannot
  separate them; `lineF1` pools over lines instead and still discriminates
  at this n. Everything else in the tables below is reported, not ranked on.
- **Full coverage or no win.** A config that skipped part of a class is
  shown with its coverage and marked `_partial_`, and cannot win: ranking it
  on the subset it accepted is the sub-setting bias `bench compare` already
  refuses.
- **Express the contract or no win.** A config whose schema has no slot for
  a field the contract requires is marked `_narrow (N fields)_` with the
  count it cannot express, and cannot win either objective: whatever its
  `lineF1`, it cannot produce what the product needs, and the columns
  beside it (`receiptExact`, `reconcile`, per-field accuracy) are computed
  over a smaller set than its neighbours'. The class notes name the fields.
  It is still run, scored and listed — excluded from selection, not from
  the evidence.
- **Ties, on a measured band.** Candidates within one class's tie band of
  the best `lineF1` are treated as tied and broken on cost, then p50
  latency, then run id. The band is not a constant: it is the widest
  run-to-run `lineF1` spread any eligible candidate for that class showed
  across its own repeats — the most a config disagreed with *itself* on
  identical inputs. Each class states its own band, and says so when no
  candidate was repeated and the band is a prior rather than a measurement.
- **The `spread` column is `max − min` of a config's per-repeat `lineF1`,**
  with the repeat count beside it. It is a range — not a standard
  deviation, not a confidence interval — and `—` means the config was run
  once, which is an absence of measurement rather than an absence of noise.
- **Value is `lineF1` per dollar.** A ratio will crown a much less accurate
  config that is much cheaper — that is the question, and the absolute
  `lineF1` is in the adjacent column so the trade is visible.

## Configs in this comparison

A config id reads `<adapter>:<model>:<prep>`, optionally followed by
`:effort=<level>` and `:verbosity=<level>` where the model takes those
call params — two efforts of one snapshot are two configs at two prices,
not one config listed twice. The base triple is misleading for the two
composite pipelines: their model never sees a pixel, so a cheap model
winning a class there is not the same claim as a cheap model doing vision.

| config | what it actually does |
| --- | --- |
| `anthropic-vision:claude-opus-4-5-20251101:raw` | the receipt image itself to an Anthropic vision model, tool-use schema |
| `anthropic-vision:claude-opus-4-5-20251101:tiled` | the receipt image itself to an Anthropic vision model, tool-use schema |
| `aws-textract:analyze-expense:raw` | the receipt image to AWS Textract's fixed `AnalyzeExpense` schema, no prompt and no model of ours |
| `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` | the receipt image to Azure Document Intelligence's fixed `prebuilt-receipt` schema, no prompt and no model of ours |
| `local-ocr:gpt-4o-mini-2024-07-18:raw` | the local `tesseract` CLI reads the image; the named model only structures the recognized text and never sees a pixel |
| `openai-vision:gpt-4o-2024-11-20:cropped` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-4o-2024-11-20:raw` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-4o-2024-11-20:tiled` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.4-2026-03-05:raw:effort=medium:verbosity=low` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.4-2026-03-05:raw:verbosity=low` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw:effort=high:verbosity=low` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw:effort=medium:verbosity=low` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.4-nano-2026-03-17:raw` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.4-nano-2026-03-17:raw:effort=medium:verbosity=low` | the receipt image itself to an OpenAI vision model, structured output |
| `openai-vision:gpt-5.5-2026-04-23:raw` | the receipt image itself to an OpenAI vision model, structured output |
| `pdf-text:gpt-4o-mini-2024-07-18:raw` | `pdftotext` extracts the PDF's embedded text layer; the named model only structures that text and never sees a pixel |

## Input classes

Classes are computed from the input alone — file type, text layer, pixel
dimensions — never from a gold file's strata, because a router that needed
labels could not run in production. The gold strata column is the
cross-check that each pixel rule found a real population.

| input class | rule | dev | test | gold strata |
| --- | --- | --- | --- | --- |
| `pdf-text-layer` | PDF whose embedded text layer has usable content | 1 | 3 | `short` (4), `text-pdf` (4), `store-sections` (3), `reported-savings-not-deducted` (2), `has-discounts` (1), +2 more |
| `pdf-no-text-layer` | PDF with no usable text layer (a scan) | 0 | 0 | — |
| `tall-narrow-render` | image with height/width >= 4 | 2 | 3 | `app-share` (5), `has-discounts` (5), `text-quality` (5), `two-discount-tiers` (5), `weighed-items` (5), +5 more |
| `large-photo` | image >= 8 MP that is not tall-and-narrow | 10 | 20 | `photo` (30), `thermal` (30), `short` (14), `weighed-items` (11), `medium` (8), +35 more |
| `small-image` | any other image, including one whose size could not be read | 0 | 0 | — |

## Frozen routes

| input class | accuracy | accuracy-per-euro |
| --- | --- | --- |
| `pdf-text-layer` | `pdf-text:gpt-4o-mini-2024-07-18:raw` | `pdf-text:gpt-4o-mini-2024-07-18:raw` |
| `pdf-no-text-layer` | _fallback_ | _fallback_ |
| `tall-narrow-render` | `local-ocr:gpt-4o-mini-2024-07-18:raw` | `local-ocr:gpt-4o-mini-2024-07-18:raw` |
| `large-photo` | `openai-vision:gpt-5.4-mini-2026-03-17:raw` | `openai-vision:gpt-5.4-nano-2026-03-17:raw` |
| `small-image` | _fallback_ | _fallback_ |
| _fallback_ | `openai-vision:gpt-4o-2024-11-20:raw` | `openai-vision:gpt-4o-2024-11-20:raw` |

## Per-class evidence

### `pdf-text-layer`

- rule: PDF whose embedded text layer has usable content
- receipts: 1 dev / 3 test
- gold strata present: `short` (4), `text-pdf` (4), `store-sections` (3), `reported-savings-not-deducted` (2), `has-discounts` (1), +2 more

| config | coverage | lineF1 | spread | receiptExact | dropped | reconcile | cost/receipt | lineF1 per $ |  |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `pdf-text:gpt-4o-mini-2024-07-18:raw` | 1/1 | 100.0% | — | 0.0% | 0.0% | 0.0% | $0.0005 | 1841.1 | **accuracy** **value** |
| `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` | 1/1 | 100.0% | 0.0 (n=3) | 0.0% | 0.0% | 100.0% | $0.0100 | 100.0 | _narrow (9 fields)_ |
| `aws-textract:analyze-expense:raw` | 1/1 | 88.9% | — | 0.0% | 0.0% | 0.0% | $0.0100 | 88.9 | _narrow (10 fields)_ |

> this class has 1 dev receipt(s); its winner rests on that much evidence and no more.

> tie band 2.0 pt `lineF1` — **not measured**: no *eligible* candidate for this class was run more than once, so this is the pre-repeat prior, not a result. A repeated candidate that cannot win the class does not set its band, so this can read unmeasured while the table above prints a spread. Re-run an eligible candidate with `--repeat` to derive it.

> only 1 of 3 candidates was eligible — covered the class *and* expressed every required field — so this is an unopposed winner rather than a measured lead.

> 2 candidate(s) listed but not selectable — they cannot express fields the contract requires: `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` (`grossPriceCents`, `discountCents`, `taxClass`, `taxRatePercent`, `ean`, `storeSection`, `lineKind`, `totalSavingsCents`, `basketDiscountCents`); `aws-textract:analyze-expense:raw` (`unit`, `grossPriceCents`, `discountCents`, `taxClass`, `taxRatePercent`, `ean`, `storeSection`, `lineKind`, `totalSavingsCents`, `basketDiscountCents`). Their `receiptExact` and per-field numbers are computed over fewer and easier fields than their neighbours', and their reconcile column has fewer oracles firing on it, so those columns are not like-for-like — which is why they are listed rather than ranked.

### `pdf-no-text-layer`

- rule: PDF with no usable text layer (a scan)
- receipts: 0 dev / 0 test

No dev run produced a score for this class.

> no dev run scored any receipt of this class — routing falls back to the table's default config.

### `tall-narrow-render`

- rule: image with height/width >= 4
- receipts: 2 dev / 3 test
- gold strata present: `app-share` (5), `has-discounts` (5), `text-quality` (5), `two-discount-tiers` (5), `weighed-items` (5), +5 more

| config | coverage | lineF1 | spread | receiptExact | dropped | reconcile | cost/receipt | lineF1 per $ |  |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `local-ocr:gpt-4o-mini-2024-07-18:raw` | 2/2 | 100.0% | — | 0.0% | 0.0% | 0.0% | $0.0012 | 824.0 | **accuracy** **value** |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw` | 2/2 | 100.0% | — | 0.0% | 0.0% | 100.0% | $0.0126 | 79.1 |  |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw:effort=medium:verbosity=low` | 2/2 | 100.0% | 0.0 (n=3) | 0.0% | 0.0% | 100.0% | $0.0188 | 53.1 |  |
| `openai-vision:gpt-5.4-2026-03-05:raw:verbosity=low` | 2/2 | 100.0% | 0.0 (n=3) | 0.0% | 0.0% | 100.0% | $0.0390 | 25.6 |  |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw:effort=high:verbosity=low` | 2/2 | 100.0% | 0.0 (n=3) | 0.0% | 0.0% | 100.0% | $0.0404 | 24.8 |  |
| `openai-vision:gpt-5.4-2026-03-05:raw:effort=medium:verbosity=low` | 2/2 | 100.0% | 0.0 (n=3) | 0.0% | 0.0% | 100.0% | $0.0770 | 13.0 |  |
| `openai-vision:gpt-5.5-2026-04-23:raw` | 2/2 | 100.0% | — | 0.0% | 0.0% | 100.0% | $0.1557 | 6.4 |  |
| `openai-vision:gpt-5.4-nano-2026-03-17:raw:effort=medium:verbosity=low` | 2/2 | 98.9% | 1.6 (n=3) | 0.0% | 0.0% | 66.7% | $0.0062 | 159.3 |  |
| `openai-vision:gpt-4o-2024-11-20:cropped` | 2/2 | 87.3% | — | 0.0% | 20.0% | 0.0% | $0.0173 | 50.3 |  |
| `openai-vision:gpt-4o-2024-11-20:tiled` | 2/2 | 84.5% | — | 0.0% | 0.0% | 0.0% | $0.0572 | 14.8 |  |
| `openai-vision:gpt-4o-2024-11-20:raw` | 2/2 | 70.4% | 4.3 (n=3) | 0.0% | 44.4% | 0.0% | $0.0136 | 51.8 |  |
| `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` | 2/2 | 53.3% | 0.0 (n=3) | 0.0% | 60.0% | 0.0% | $0.0100 | 53.3 | _narrow (9 fields)_ |
| `aws-textract:analyze-expense:raw` | 2/2 | 41.4% | — | 0.0% | 60.0% | 0.0% | $0.0100 | 41.4 | _narrow (10 fields)_ |
| `anthropic-vision:claude-opus-4-5-20251101:tiled` | 2/2 | 35.0% | — | 0.0% | 76.7% | 0.0% | $0.2429 | 1.4 |  |
| `openai-vision:gpt-5.4-nano-2026-03-17:raw` | 2/2 | 20.0% | — | 0.0% | 86.7% | 0.0% | $0.0010 | 195.9 |  |
| `anthropic-vision:claude-opus-4-5-20251101:raw` | 2/2 | — | — | 0.0% | 100.0% | 0.0% | — | — |  |

Winner against runner-up `openai-vision:gpt-5.4-mini-2026-03-17:raw`, paired on receipt id over per-receipt lineF1: **+0.0 pt**, 95% CI [+0.0, +0.0] pt, n=2 (0W / 0L / 2T).

> this class has 2 dev receipt(s); its winner rests on that much evidence and no more.

> tie band 4.3 pt `lineF1`, measured as the widest run-to-run spread among this class's eligible candidates (`openai-vision__gpt-4o-2024-11-20__raw__dev__2026-08-27T11-57-39-103Z`); candidates within that of the best are tied and broken on cost, then latency.

> 8 candidates fall inside the tie band; `local-ocr__gpt-4o-mini-2024-07-18__raw__dev__2026-08-25T14-14-36-364Z` wins it on cost, not on accuracy.

> the winner's lead over the runner-up does not clear its own 95% interval — on this evidence the top two are indistinguishable, and the route is a tie broken by the rules above rather than a measured preference.

> 2 candidate(s) listed but not selectable — they cannot express fields the contract requires: `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` (`grossPriceCents`, `discountCents`, `taxClass`, `taxRatePercent`, `ean`, `storeSection`, `lineKind`, `totalSavingsCents`, `basketDiscountCents`); `aws-textract:analyze-expense:raw` (`unit`, `grossPriceCents`, `discountCents`, `taxClass`, `taxRatePercent`, `ean`, `storeSection`, `lineKind`, `totalSavingsCents`, `basketDiscountCents`). Their `receiptExact` and per-field numbers are computed over fewer and easier fields than their neighbours', and their reconcile column has fewer oracles firing on it, so those columns are not like-for-like — which is why they are listed rather than ranked.

> candidates with no recorded cost are excluded from the accuracy-per-euro ranking.

### `large-photo`

- rule: image >= 8 MP that is not tall-and-narrow
- receipts: 10 dev / 20 test
- gold strata present: `photo` (30), `thermal` (30), `short` (14), `weighed-items` (11), `medium` (8), +35 more

| config | coverage | lineF1 | spread | receiptExact | dropped | reconcile | cost/receipt | lineF1 per $ |  |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `openai-vision:gpt-5.4-2026-03-05:raw:verbosity=low` | 10/10 | 98.3% | 0.0 (n=3) | 10.0% | 1.7% | 93.3% | $0.0421 | 23.3 |  |
| `anthropic-vision:claude-opus-4-5-20251101:raw` | 10/10 | 98.3% | — | 10.0% | 1.7% | 100.0% | $0.0469 | 20.9 |  |
| `openai-vision:gpt-5.4-2026-03-05:raw:effort=medium:verbosity=low` | 10/10 | 98.3% | 0.0 (n=3) | 6.7% | 1.7% | 100.0% | $0.0700 | 14.0 |  |
| `openai-vision:gpt-5.5-2026-04-23:raw` | 10/10 | 98.3% | — | 0.0% | 1.7% | 100.0% | $0.1228 | 8.0 |  |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw:effort=medium:verbosity=low` | 10/10 | 96.6% | 5.2 (n=3) | 3.3% | 3.4% | 100.0% | $0.0262 | 36.9 |  |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw:effort=high:verbosity=low` | 10/10 | 96.6% | 5.2 (n=3) | 3.3% | 3.4% | 96.7% | $0.0376 | 25.7 |  |
| `openai-vision:gpt-5.4-mini-2026-03-17:raw` | 10/10 | 95.7% | — | 0.0% | 5.2% | 90.0% | $0.0206 | 46.5 | **accuracy** |
| `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` | 10/10 | 95.0% | 0.0 (n=3) | 10.0% | 1.7% | 90.0% | $0.0100 | 95.0 | _narrow (9 fields)_ |
| `openai-vision:gpt-5.4-nano-2026-03-17:raw:effort=medium:verbosity=low` | 10/10 | 92.9% | 0.0 (n=3) | 0.0% | 10.3% | 93.3% | $0.0072 | 129.7 |  |
| `aws-textract:analyze-expense:raw` | 10/10 | 90.2% | — | 0.0% | 5.2% | 40.0% | $0.0100 | 90.2 | _narrow (10 fields)_ |
| `openai-vision:gpt-5.4-nano-2026-03-17:raw` | 10/10 | 86.2% | — | 0.0% | 13.8% | 60.0% | $0.0020 | 441.2 | **value** |
| `openai-vision:gpt-4o-2024-11-20:raw` | 10/10 | 71.2% | 3.9 (n=3) | 0.0% | 37.4% | 40.0% | $0.0094 | 75.7 |  |
| `openai-vision:gpt-4o-2024-11-20:cropped` | 10/10 | 58.7% | — | 0.0% | 53.4% | 40.0% | $0.0094 | 62.6 |  |
| `openai-vision:gpt-4o-2024-11-20:tiled` | 10/10 | 50.8% | — | 0.0% | 46.6% | 0.0% | $0.0263 | 19.3 |  |
| `local-ocr:gpt-4o-mini-2024-07-18:raw` | 10/10 | — | — | 0.0% | 100.0% | 80.0% | $0.0003 | — |  |

The two objectives disagree here. Accuracy picks `openai-vision:gpt-5.4-mini-2026-03-17:raw` at 2.06c/receipt (95.7% lineF1); value picks `openai-vision:gpt-5.4-nano-2026-03-17:raw` at 0.20c (86.2%). The whole argument is 1.86c a receipt — $1.86 a month at 100 receipts, which is small enough that accuracy should probably win it.

Winner against runner-up `openai-vision:gpt-5.4-2026-03-05:raw:verbosity=low`, paired on receipt id over per-receipt lineF1: **-3.3 pt**, 95% CI [-10.0, +0.0] pt, n=10 (0W / 1L / 9T).

> tie band 5.2 pt `lineF1`, measured as the widest run-to-run spread among this class's eligible candidates (`openai-vision__gpt-5.4-mini-2026-03-17__raw__medium__low__dev__2026-08-27T11-40-18-044Z`); candidates within that of the best are tied and broken on cost, then latency.

> 7 candidates fall inside the tie band; `openai-vision__gpt-5.4-mini-2026-03-17__raw__dev__2026-08-26T14-30-25-382Z` wins it on cost, not on accuracy.

> the winner's lead over the runner-up does not clear its own 95% interval — on this evidence the top two are indistinguishable, and the route is a tie broken by the rules above rather than a measured preference.

> 2 candidate(s) listed but not selectable — they cannot express fields the contract requires: `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` (`grossPriceCents`, `discountCents`, `taxClass`, `taxRatePercent`, `ean`, `storeSection`, `lineKind`, `totalSavingsCents`, `basketDiscountCents`); `aws-textract:analyze-expense:raw` (`unit`, `grossPriceCents`, `discountCents`, `taxClass`, `taxRatePercent`, `ean`, `storeSection`, `lineKind`, `totalSavingsCents`, `basketDiscountCents`). Their `receiptExact` and per-field numbers are computed over fewer and easier fields than their neighbours', and their reconcile column has fewer oracles firing on it, so those columns are not like-for-like — which is why they are listed rather than ranked.

> candidates with no recorded cost are excluded from the accuracy-per-euro ranking.

### `small-image`

- rule: any other image, including one whose size could not be read
- receipts: 0 dev / 0 test

No dev run produced a score for this class.

> no dev run scored any receipt of this class — routing falls back to the table's default config.

## Caveats

- Per-class receipt counts are single digits. A winner is the best config on the evidence available, which is not the same as a config that is better.
- Costs are per-receipt averages against `bench/pricing.json`, whose rates are pinned but not all reconciled against a real bill — see that file's own `source` notes before treating the value column as a budget.
- Classes are cut from pixels, not from labels, so the gold strata column can disagree with them; where it does, the class is what the router actually sees.
