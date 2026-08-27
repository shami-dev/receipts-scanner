# Bench A — routed:accuracy-per-euro:routed

- config: `routed:accuracy-per-euro:routed`
- model: `accuracy-per-euro`
- adapter version: `routing-table-v2`
- prompt: `c94cac838173`
- prep: `routed`
- split: `test` x3
- test-split touches by this config: **1** (3 repeats)
- git: `f4d52cc88016f1ea1422a5dc585791e5cdf79e7f`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-27T15:10:19.674Z

## Headline

| metric | value |
| --- | --- |
| receipts | 26 |
| gold lines | 145 |
| receiptExact | 0.0% (mean of 3; spread 0.0 pp) |
| lineF1 | 96.1% (mean of 3; spread 2.8 pp) |
| lineExact | 8.3% (mean of 3; spread 10.3 pp) |
| droppedLineRate | 4.6% (mean of 3; spread 2.8 pp) |
| extraLineRate | 3.2% (mean of 3; spread 2.8 pp) |
| totalPaidExact | 87.2% (mean of 3; spread 3.8 pp) |
| dateExact | 35.9% (mean of 3; spread 3.8 pp) |
| storeMatch | 46.2% (mean of 3; spread 7.7 pp) |
| reconcilePassRate | 38.5% (mean of 3; spread 7.7 pp) |
| hardFailureRate | 0.0% (mean of 3; spread 0.0 pp) |
| cost / receipt | $0.0044 (mean of 3; spread $0.0000) |
| latency p50 / p95 (ms) | 7282 (mean of 3; spread 891) / 17363 (mean of 3; spread 3634) |

This run was scored as **3 independent repeats**. Each headline metric above shows the unweighted mean across them, then the spread; every other section reflects repeat 0 only.
- **n** is the number of repeats, never a receipt count.
- **mean** is the unweighted arithmetic mean of the per-repeat values. Each repeat is scored to completion first, so a rate is macro-averaged *across* repeats — deliberately not pooled over every line from every repeat.
- **spread** is `max − min` across repeats. It is a range, not a standard deviation and not a confidence interval; nothing converts it to σ, a standard error, or a CI.

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 3 | 38 | 0.0% | 100.0% | 2.6% | 0.0% | 0.0% | 0.0% |
| basket-level-discount | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| category-only-names | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| dot-decimal | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| duplicate-copy | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| duplicate-indistinct-lines | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| faded | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| fee-line | 1 | 2 | 0.0% | 66.7% | 0.0% | 50.0% | 0.0% | 0.0% |
| has-discounts | 4 | 43 | 0.0% | 100.0% | 4.7% | 0.0% | 0.0% | 0.0% |
| has-ean | 2 | 5 | 0.0% | 88.9% | 0.0% | 20.0% | 0.0% | 50.0% |
| line-rounding-drift | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| long | 3 | 47 | 0.0% | 97.9% | 6.4% | 0.0% | 4.3% | 33.3% |
| medium | 7 | 46 | 0.0% | 98.9% | 10.9% | 2.2% | 0.0% | 28.6% |
| mixed-basket | 1 | 20 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| mixed-decimal-separators | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| name-line-wrap | 3 | 19 | 0.0% | 100.0% | 5.3% | 0.0% | 0.0% | 66.7% |
| non-food-at-6pct | 1 | 8 | 0.0% | 100.0% | 37.5% | 0.0% | 0.0% | 0.0% |
| non-food-lines | 1 | 20 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| non-grocery-store | 3 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| non-pantry | 4 | 8 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 50.0% |
| non-product-line | 1 | 6 | 0.0% | 83.3% | 0.0% | 16.7% | 16.7% | 100.0% |
| percentage-discounts | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| photo | 20 | 96 | 0.0% | 95.8% | 7.3% | 5.2% | 3.1% | 45.0% |
| render-truncates-names | 1 | 5 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 0.0% |
| reported-savings-not-deducted | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| service-receipt | 1 | 2 | 0.0% | 66.7% | 0.0% | 50.0% | 0.0% | 0.0% |
| short | 13 | 49 | 0.0% | 94.7% | 2.0% | 8.2% | 2.0% | 38.5% |
| shortened-names | 3 | 15 | 0.0% | 92.9% | 0.0% | 13.3% | 0.0% | 33.3% |
| single-item | 3 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 66.7% |
| store-product-codes | 4 | 18 | 0.0% | 97.1% | 16.7% | 5.6% | 0.0% | 25.0% |
| store-sections | 6 | 27 | 0.0% | 96.3% | 11.1% | 3.7% | 3.7% | 33.3% |
| tax-code-prefix | 2 | 8 | 0.0% | 87.5% | 0.0% | 12.5% | 12.5% | 50.0% |
| tax-code-suffix | 1 | 6 | 0.0% | 90.9% | 0.0% | 16.7% | 0.0% | 0.0% |
| text-pdf | 3 | 11 | 0.0% | 100.0% | 9.1% | 0.0% | 0.0% | 33.3% |
| text-quality | 3 | 38 | 0.0% | 100.0% | 2.6% | 0.0% | 0.0% | 0.0% |
| thermal | 20 | 96 | 0.0% | 95.8% | 7.3% | 5.2% | 3.1% | 45.0% |
| three-vat-classes | 2 | 22 | 0.0% | 95.7% | 13.6% | 0.0% | 9.1% | 50.0% |
| transliterated-names | 3 | 19 | 0.0% | 100.0% | 5.3% | 0.0% | 0.0% | 66.7% |
| two-discount-tiers | 3 | 38 | 0.0% | 100.0% | 2.6% | 0.0% | 0.0% | 0.0% |
| weighed-items | 10 | 83 | 0.0% | 97.0% | 8.4% | 2.4% | 3.6% | 10.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 70.0% |
| quantity | 49.3% |
| unit | 89.3% |
| unitPriceCents | 62.9% |
| netTotalCents | 62.9% |
| grossPriceCents | 85.7% |
| discountCents | 75.7% |
| taxClass | 72.1% |
| taxRatePercent | 90.0% |
| ean | 33.3% |
| storeProductCode | 76.5% |
| storeSection | 46.2% |
| lineKind | 0.0% |
| storeName | 46.2% |
| storeAddress | 23.1% |
| transactionDate | 34.6% |
| currency | 100.0% |
| totalPaidCents | 88.5% |
| totalSavingsCents | 50.0% |
| basketDiscountCents | 0.0% |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 10 |
| reconcile fails | 0 | 16 |

Flag precision 100.0%, flag recall 61.5%, over 26 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-942c | 2 | 1 | 1 | 0 | no | total | — |
| r-e788 | 6 | 5 | 1 | 0 | no | total | — |
| r-a929 | 4 | 3 | 1 | 0 | no | total, vat-class, savings | — |
| r-a403 | 10 | 10 | 0 | 0 | no | ok | — |
| r-b989 | 1 | 1 | 0 | 0 | no | vat-class | — |
| r-9eb5 | 5 | 5 | 0 | 0 | no | ok | — |
| r-e7df | 1 | 1 | 0 | 0 | no | ok | — |
| r-e882 | 20 | 20 | 0 | 0 | no | total, vat-class, savings | — |
| r-be6c | 1 | 1 | 0 | 0 | no | ok | — |
| r-9988 | 5 | 5 | 0 | 0 | no | ok | — |
| r-6307 | 4 | 4 | 0 | 0 | no | total | — |
| r-f8e1 | 4 | 4 | 0 | 0 | no | total, vat-class | — |
| r-81e7 | 8 | 8 | 0 | 0 | no | total, vat-class, savings | — |
| r-a0b5 | 5 | 5 | 0 | 0 | no | vat-class | — |
| r-daa5 | 6 | 5 | 1 | 1 | no | ok | — |
| r-4d2e | 4 | 3 | 1 | 0 | no | total | — |
| r-5ebf | 17 | 17 | 0 | 2 | no | total, vat-class | — |
| r-a885 | 2 | 2 | 0 | 0 | no | ok | — |
| r-64dd | 2 | 2 | 0 | 0 | no | total | — |
| r-971b | 4 | 4 | 0 | 0 | no | total | — |
| r-c681 | 10 | 10 | 0 | 0 | no | total, vat-class, savings | — |
| r-c9a7 | 8 | 8 | 0 | 0 | no | vat-class | — |
| r-7e88 | 7 | 7 | 0 | 0 | no | ok | — |
| r-8b43 | 5 | 5 | 0 | 0 | no | total | — |
| r-cdd4 | 2 | 2 | 0 | 0 | no | ok | — |
| r-675e | 2 | 2 | 0 | 0 | no | ok | — |

## Caveats

- 26 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 0 receipt(s) skipped (config could not accept the prepared input for this run).
- 3 repeats per receipt were scored and aggregated; the headline shows the mean and spread (max − min) across them, and every other section reflects repeat 0.
