# Bench A — openai-vision:gpt-5.4-mini-2026-03-17:raw

- config: `openai-vision:gpt-5.4-mini-2026-03-17:raw`
- model: `gpt-5.4-mini-2026-03-17`
- adapter version: `v3`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x3
- git: `ef7f27ca9dbb501852af9181567dbf38895139b8`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-27T11:59:48.194Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 2.8% (mean of 3; spread 8.3 pp) |
| lineF1 | 97.7% (mean of 3; spread 3.4 pp) |
| lineExact | 53.0% (mean of 3; spread 20.5 pp) |
| droppedLineRate | 2.3% (mean of 3; spread 3.4 pp) |
| extraLineRate | 2.3% (mean of 3; spread 3.4 pp) |
| totalPaidExact | 100.0% (mean of 3; spread 0.0 pp) |
| dateExact | 38.9% (mean of 3; spread 8.3 pp) |
| storeMatch | 72.2% (mean of 3; spread 16.7 pp) |
| reconcilePassRate | 100.0% (mean of 3; spread 0.0 pp) |
| hardFailureRate | 0.0% (mean of 3; spread 0.0 pp) |
| cost / receipt | $0.0250 (mean of 3; spread $0.0011) |
| latency p50 / p95 (ms) | 20022 (mean of 3; spread 5219) / 67339 (mean of 3; spread 15313) |

This run was scored as **3 independent repeats**. Each headline metric above shows the unweighted mean across them, then the spread; every other section reflects repeat 0 only.
- **n** is the number of repeats, never a receipt count.
- **mean** is the unweighted arithmetic mean of the per-repeat values. Each repeat is scored to completion first, so a rate is macro-averaged *across* repeats — deliberately not pooled over every line from every repeat.
- **spread** is `max − min` across repeats. It is a range, not a standard deviation and not a confidence interval; nothing converts it to σ, a standard error, or a CI.

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 100.0% | 36.7% | 0.0% | 0.0% | 100.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 50.0% | 100.0% | 66.7% | 0.0% | 0.0% | 100.0% |
| dot-decimal | 2 | 5 | 50.0% | 80.0% | 20.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 100.0% | 40.0% | 0.0% | 0.0% | 100.0% |
| has-ean | 1 | 1 | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 100.0% | 31.7% | 0.0% | 0.0% | 100.0% |
| medium | 4 | 33 | 0.0% | 90.9% | 57.6% | 9.1% | 9.1% | 100.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 10.0% | 93.1% | 41.4% | 6.9% | 6.9% | 100.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 91.7% | 16.7% | 8.3% | 8.3% | 100.0% |
| single-item | 2 | 2 | 50.0% | 100.0% | 50.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 50.0% | 100.0% | 75.0% | 0.0% | 0.0% | 100.0% |
| store-sections | 3 | 12 | 0.0% | 91.7% | 41.7% | 8.3% | 8.3% | 100.0% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 66.7% | 0.0% | 0.0% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 100.0% | 60.0% | 0.0% | 0.0% | 100.0% |
| text-quality | 2 | 30 | 0.0% | 100.0% | 36.7% | 0.0% | 0.0% | 100.0% |
| thermal | 10 | 58 | 10.0% | 93.1% | 41.4% | 6.9% | 6.9% | 100.0% |
| transliterated-names | 1 | 5 | 0.0% | 40.0% | 0.0% | 60.0% | 60.0% | 100.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 100.0% | 36.7% | 0.0% | 0.0% | 100.0% |
| weighed-items | 6 | 72 | 0.0% | 100.0% | 47.2% | 0.0% | 0.0% | 100.0% |
| zero-price-line | 1 | 12 | 0.0% | 100.0% | 41.7% | 0.0% | 0.0% | 100.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 95.2% |
| quantity | 69.0% |
| unit | 95.2% |
| unitPriceCents | 50.0% |
| netTotalCents | 98.8% |
| grossPriceCents | 97.6% |
| discountCents | 98.8% |
| taxClass | 97.6% |
| taxRatePercent | 98.8% |
| ean | 100.0% |
| storeProductCode | 100.0% |
| storeSection | 72.7% |
| lineKind | 0.0% |
| storeName | 66.7% |
| storeAddress | 58.3% |
| transactionDate | 41.7% |
| currency | 100.0% |
| totalPaidCents | 100.0% |
| totalSavingsCents | 75.0% |
| basketDiscountCents | 0.0% |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 1 | 11 |
| reconcile fails | 0 | 0 |

Flag precision —, flag recall 0.0%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 18 | 0 | 0 | no | ok | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 2 | 3 | 3 | no | ok | — |
| r-517c | 23 | 23 | 0 | 0 | no | ok | — |
| r-2387 | 12 | 12 | 0 | 0 | no | ok | — |
| r-2e06 | 5 | 5 | 0 | 0 | no | ok | — |
| r-2258 | 1 | 1 | 0 | 0 | yes | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
- 3 repeats per receipt were scored and aggregated; the headline shows the mean and spread (max − min) across them, and every other section reflects repeat 0.
