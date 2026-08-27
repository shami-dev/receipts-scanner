# Bench A — openai-vision:gpt-5.4-nano-2026-03-17:raw

- config: `openai-vision:gpt-5.4-nano-2026-03-17:raw`
- model: `gpt-5.4-nano-2026-03-17`
- adapter version: `v3`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x3
- git: `ef7f27ca9dbb501852af9181567dbf38895139b8`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-27T12:12:08.553Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% (mean of 3; spread 0.0 pp) |
| lineF1 | 95.0% (mean of 3; spread 0.6 pp) |
| lineExact | 45.1% (mean of 3; spread 4.5 pp) |
| droppedLineRate | 6.8% (mean of 3; spread 0.0 pp) |
| extraLineRate | 3.0% (mean of 3; spread 1.1 pp) |
| totalPaidExact | 91.7% (mean of 3; spread 0.0 pp) |
| dateExact | 30.6% (mean of 3; spread 8.3 pp) |
| storeMatch | 38.9% (mean of 3; spread 8.3 pp) |
| reconcilePassRate | 88.9% (mean of 3; spread 8.3 pp) |
| hardFailureRate | 0.0% (mean of 3; spread 0.0 pp) |
| cost / receipt | $0.0070 (mean of 3; spread $0.0003) |
| latency p50 / p95 (ms) | 22786 (mean of 3; spread 2301) / 58519 (mean of 3; spread 36625) |

This run was scored as **3 independent repeats**. Each headline metric above shows the unweighted mean across them, then the spread; every other section reflects repeat 0 only.
- **n** is the number of repeats, never a receipt count.
- **mean** is the unweighted arithmetic mean of the per-repeat values. Each repeat is scored to completion first, so a rate is macro-averaged *across* repeats — deliberately not pooled over every line from every repeat.
- **spread** is `max − min` across repeats. It is a range, not a standard deviation and not a confidence interval; nothing converts it to σ, a standard error, or a CI.

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 98.4% | 26.7% | 0.0% | 3.3% | 50.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 50.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 98.6% | 22.9% | 0.0% | 2.9% | 33.3% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 98.8% | 58.5% | 0.0% | 2.4% | 50.0% |
| medium | 4 | 33 | 0.0% | 90.3% | 36.4% | 15.2% | 3.0% | 75.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 0.0% | 92.9% | 50.0% | 10.3% | 3.4% | 90.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 91.7% | 8.3% | 8.3% | 8.3% | 100.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-sections | 3 | 12 | 0.0% | 91.7% | 0.0% | 8.3% | 8.3% | 66.7% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 72.7% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 98.4% | 26.7% | 0.0% | 3.3% | 50.0% |
| thermal | 10 | 58 | 0.0% | 92.9% | 50.0% | 10.3% | 3.4% | 90.0% |
| transliterated-names | 1 | 5 | 0.0% | — | 0.0% | 100.0% | 20.0% | 100.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 98.4% | 26.7% | 0.0% | 3.3% | 50.0% |
| weighed-items | 6 | 72 | 0.0% | 99.3% | 50.0% | 0.0% | 1.4% | 66.7% |
| zero-price-line | 1 | 12 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 79.3% |
| quantity | 65.9% |
| unit | 96.3% |
| unitPriceCents | 62.2% |
| netTotalCents | 97.6% |
| grossPriceCents | 97.6% |
| discountCents | 100.0% |
| taxClass | 93.9% |
| taxRatePercent | 95.1% |
| ean | 0.0% |
| storeProductCode | 50.0% |
| storeSection | 63.6% |
| lineKind | 0.0% |
| storeName | 33.3% |
| storeAddress | 0.0% |
| transactionDate | 25.0% |
| currency | 100.0% |
| totalPaidCents | 91.7% |
| totalSavingsCents | 75.0% |
| basketDiscountCents | 0.0% |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 10 |
| reconcile fails | 0 | 2 |

Flag precision 100.0%, flag recall 16.7%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 18 | 0 | 1 | no | total | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 0 | 5 | 1 | no | ok | — |
| r-517c | 23 | 23 | 0 | 0 | no | ok | — |
| r-2387 | 12 | 12 | 0 | 0 | no | ok | — |
| r-2e06 | 5 | 5 | 0 | 0 | no | total | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
- 3 repeats per receipt were scored and aggregated; the headline shows the mean and spread (max − min) across them, and every other section reflects repeat 0.
