# Bench A — routed:accuracy:routed

- config: `routed:accuracy:routed`
- model: `accuracy`
- adapter version: `routing-table-v2`
- prompt: `c94cac838173`
- prep: `routed`
- split: `test` x3
- test-split touches by this config: **1** (3 repeats)
- git: `f4d52cc88016f1ea1422a5dc585791e5cdf79e7f`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-27T14:56:30.544Z

## Headline

| metric | value |
| --- | --- |
| receipts | 26 |
| gold lines | 145 |
| receiptExact | 3.8% (mean of 3; spread 0.0 pp) |
| lineF1 | 97.6% (mean of 3; spread 0.0 pp) |
| lineExact | 25.1% (mean of 3; spread 0.7 pp) |
| droppedLineRate | 0.7% (mean of 3; spread 0.0 pp) |
| extraLineRate | 4.1% (mean of 3; spread 0.0 pp) |
| totalPaidExact | 100.0% (mean of 3; spread 0.0 pp) |
| dateExact | 59.0% (mean of 3; spread 3.8 pp) |
| storeMatch | 42.3% (mean of 3; spread 0.0 pp) |
| reconcilePassRate | 69.2% (mean of 3; spread 0.0 pp) |
| hardFailureRate | 0.0% (mean of 3; spread 0.0 pp) |
| cost / receipt | $0.0079 (mean of 3; spread $0.0000) |
| latency p50 / p95 (ms) | 5188 (mean of 3; spread 859) / 31530 (mean of 3; spread 1913) |

This run was scored as **3 independent repeats**. Each headline metric above shows the unweighted mean across them, then the spread; every other section reflects repeat 0 only.
- **n** is the number of repeats, never a receipt count.
- **mean** is the unweighted arithmetic mean of the per-repeat values. Each repeat is scored to completion first, so a rate is macro-averaged *across* repeats — deliberately not pooled over every line from every repeat.
- **spread** is `max − min` across repeats. It is a range, not a standard deviation and not a confidence interval; nothing converts it to σ, a standard error, or a CI.

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 3 | 38 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| basket-level-discount | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| category-only-names | 1 | 4 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| dot-decimal | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| duplicate-copy | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| duplicate-indistinct-lines | 1 | 4 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| faded | 1 | 2 | 0.0% | 80.0% | 0.0% | 0.0% | 50.0% | 100.0% |
| fee-line | 1 | 2 | 0.0% | 50.0% | 0.0% | 50.0% | 50.0% | 100.0% |
| has-discounts | 4 | 43 | 0.0% | 100.0% | 2.3% | 0.0% | 0.0% | 0.0% |
| has-ean | 2 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 50.0% |
| line-rounding-drift | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| long | 3 | 47 | 33.3% | 100.0% | 31.9% | 0.0% | 0.0% | 66.7% |
| medium | 7 | 46 | 0.0% | 97.9% | 26.1% | 0.0% | 4.3% | 71.4% |
| mixed-basket | 1 | 20 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| mixed-decimal-separators | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| name-line-wrap | 3 | 19 | 33.3% | 100.0% | 89.5% | 0.0% | 0.0% | 100.0% |
| non-food-at-6pct | 1 | 8 | 0.0% | 88.9% | 62.5% | 0.0% | 25.0% | 100.0% |
| non-food-lines | 1 | 20 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| non-grocery-store | 3 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 33.3% |
| non-pantry | 4 | 8 | 0.0% | 87.5% | 50.0% | 12.5% | 12.5% | 100.0% |
| non-product-line | 1 | 6 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| percentage-discounts | 1 | 4 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| photo | 20 | 96 | 5.0% | 96.4% | 36.5% | 1.0% | 6.3% | 85.0% |
| render-truncates-names | 1 | 5 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 0.0% |
| reported-savings-not-deducted | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| service-receipt | 1 | 2 | 0.0% | 50.0% | 0.0% | 50.0% | 50.0% | 100.0% |
| short | 13 | 49 | 0.0% | 95.0% | 18.4% | 2.0% | 8.2% | 61.5% |
| shortened-names | 3 | 15 | 0.0% | 100.0% | 26.7% | 0.0% | 0.0% | 100.0% |
| single-item | 3 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 4 | 18 | 0.0% | 90.0% | 27.8% | 0.0% | 22.2% | 75.0% |
| store-sections | 6 | 27 | 0.0% | 91.5% | 18.5% | 0.0% | 18.5% | 83.3% |
| tax-code-prefix | 2 | 8 | 0.0% | 94.1% | 0.0% | 0.0% | 12.5% | 100.0% |
| tax-code-suffix | 1 | 6 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| text-pdf | 3 | 11 | 0.0% | 100.0% | 9.1% | 0.0% | 0.0% | 33.3% |
| text-quality | 3 | 38 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| thermal | 20 | 96 | 5.0% | 96.4% | 36.5% | 1.0% | 6.3% | 85.0% |
| three-vat-classes | 2 | 22 | 0.0% | 100.0% | 22.7% | 0.0% | 0.0% | 100.0% |
| transliterated-names | 3 | 19 | 33.3% | 100.0% | 89.5% | 0.0% | 0.0% | 100.0% |
| two-discount-tiers | 3 | 38 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| weighed-items | 10 | 83 | 0.0% | 97.6% | 15.7% | 0.0% | 4.8% | 60.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 91.0% |
| quantity | 64.6% |
| unit | 88.9% |
| unitPriceCents | 60.4% |
| netTotalCents | 79.9% |
| grossPriceCents | not attempted |
| discountCents | not attempted |
| taxClass | not attempted |
| taxRatePercent | not attempted |
| ean | not attempted |
| storeProductCode | 60.0% |
| storeSection | not attempted |
| lineKind | not attempted |
| storeName | 42.3% |
| storeAddress | 23.1% |
| transactionDate | 61.5% |
| currency | 96.2% |
| totalPaidCents | 100.0% |
| totalSavingsCents | not attempted |
| basketDiscountCents | not attempted |

Fields this config cannot express: `basketDiscountCents`, `discountCents`, `ean`, `grossPriceCents`, `lineKind`, `storeSection`, `taxClass`, `taxRatePercent`, `totalSavingsCents`. Its other numbers are therefore over a smaller field set.

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 1 | 17 |
| reconcile fails | 0 | 8 |

Flag precision 100.0%, flag recall 32.0%, over 26 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-942c | 2 | 1 | 1 | 1 | no | ok | — |
| r-e788 | 6 | 6 | 0 | 0 | no | ok | — |
| r-a929 | 4 | 4 | 0 | 0 | no | ok | — |
| r-a403 | 10 | 10 | 0 | 0 | yes | ok | — |
| r-b989 | 1 | 1 | 0 | 0 | no | ok | — |
| r-9eb5 | 5 | 5 | 0 | 0 | no | ok | — |
| r-e7df | 1 | 1 | 0 | 0 | no | ok | — |
| r-e882 | 20 | 20 | 0 | 0 | no | total, vat-class, savings | — |
| r-be6c | 1 | 1 | 0 | 0 | no | ok | — |
| r-9988 | 5 | 5 | 0 | 0 | no | ok | — |
| r-6307 | 4 | 4 | 0 | 0 | no | ok | — |
| r-f8e1 | 4 | 4 | 0 | 0 | no | ok | — |
| r-81e7 | 8 | 8 | 0 | 0 | no | total, vat-class, savings | — |
| r-a0b5 | 5 | 5 | 0 | 2 | no | ok | — |
| r-daa5 | 6 | 6 | 0 | 0 | no | ok | — |
| r-4d2e | 4 | 4 | 0 | 0 | no | total | — |
| r-5ebf | 17 | 17 | 0 | 0 | no | ok | — |
| r-a885 | 2 | 2 | 0 | 0 | no | total | — |
| r-64dd | 2 | 2 | 0 | 1 | no | ok | — |
| r-971b | 4 | 4 | 0 | 0 | no | total | — |
| r-c681 | 10 | 10 | 0 | 0 | no | total, vat-class, savings | — |
| r-c9a7 | 8 | 8 | 0 | 2 | no | ok | — |
| r-7e88 | 7 | 7 | 0 | 0 | no | ok | — |
| r-8b43 | 5 | 5 | 0 | 0 | no | total | — |
| r-cdd4 | 2 | 2 | 0 | 0 | no | total | — |
| r-675e | 2 | 2 | 0 | 0 | no | ok | — |

## Caveats

- 26 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 0 receipt(s) skipped (config could not accept the prepared input for this run).
- 3 repeats per receipt were scored and aggregated; the headline shows the mean and spread (max − min) across them, and every other section reflects repeat 0.
