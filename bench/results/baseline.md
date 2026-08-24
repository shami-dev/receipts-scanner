# Bench A — openai-vision:gpt-4o-2024-11-20:raw

- config: `openai-vision:gpt-4o-2024-11-20:raw`
- model: `gpt-4o-2024-11-20`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `raw`
- split: `test` x1
- test-split touches by this config: **1**
- git: `0a4c02790f0e236ee044100bd5528ce13829d368`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-24T20:41:35.867Z

## Headline

| metric | value |
| --- | --- |
| receipts | 23 |
| gold lines | 134 |
| receiptExact | 0.0% |
| lineF1 | 78.2% |
| lineExact | 3.0% |
| droppedLineRate | 30.6% |
| extraLineRate | 8.2% |
| totalPaidExact | 87.0% |
| dateExact | 34.8% |
| storeMatch | 39.1% |
| reconcilePassRate | 30.4% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0096 |
| latency p50 / p95 (ms) | 6732 / 12189 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 3 | 38 | 0.0% | 59.6% | 0.0% | 55.3% | 5.3% | 0.0% |
| basket-level-discount | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| category-only-names | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| dot-decimal | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| duplicate-copy | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| duplicate-indistinct-lines | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| faded | 1 | 2 | 0.0% | 40.0% | 0.0% | 50.0% | 100.0% | 100.0% |
| fee-line | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 38 | 0.0% | 59.6% | 0.0% | 55.3% | 5.3% | 0.0% |
| has-ean | 2 | 5 | 0.0% | 88.9% | 0.0% | 20.0% | 0.0% | 0.0% |
| line-rounding-drift | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| long | 3 | 47 | 0.0% | 63.9% | 0.0% | 51.1% | 4.3% | 0.0% |
| medium | 7 | 46 | 0.0% | 83.7% | 4.3% | 21.7% | 8.7% | 14.3% |
| mixed-basket | 1 | 20 | 0.0% | 38.5% | 0.0% | 75.0% | 5.0% | 0.0% |
| mixed-decimal-separators | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| name-line-wrap | 3 | 19 | 0.0% | 91.9% | 10.5% | 10.5% | 5.3% | 0.0% |
| non-food-at-6pct | 1 | 8 | 0.0% | 80.0% | 0.0% | 25.0% | 12.5% | 0.0% |
| non-food-lines | 1 | 20 | 0.0% | 38.5% | 0.0% | 75.0% | 5.0% | 0.0% |
| non-grocery-store | 3 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| non-pantry | 4 | 8 | 0.0% | 100.0% | 25.0% | 0.0% | 0.0% | 50.0% |
| non-product-line | 1 | 6 | 0.0% | 66.7% | 0.0% | 33.3% | 33.3% | 0.0% |
| percentage-discounts | 1 | 4 | 0.0% | 100.0% | 50.0% | 0.0% | 0.0% | 0.0% |
| photo | 20 | 96 | 0.0% | 84.0% | 4.2% | 20.8% | 9.4% | 35.0% |
| service-receipt | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 10 | 38 | 0.0% | 83.8% | 5.3% | 18.4% | 13.2% | 40.0% |
| shortened-names | 3 | 15 | 0.0% | 93.3% | 13.3% | 6.7% | 6.7% | 33.3% |
| single-item | 3 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 66.7% |
| store-product-codes | 4 | 18 | 0.0% | 78.8% | 0.0% | 27.8% | 11.1% | 0.0% |
| store-sections | 4 | 21 | 0.0% | 68.3% | 0.0% | 33.3% | 28.6% | 25.0% |
| tax-code-prefix | 2 | 8 | 0.0% | 58.8% | 0.0% | 37.5% | 50.0% | 50.0% |
| tax-code-suffix | 1 | 6 | 0.0% | 83.3% | 0.0% | 16.7% | 16.7% | 100.0% |
| text-quality | 3 | 38 | 0.0% | 59.6% | 0.0% | 55.3% | 5.3% | 0.0% |
| thermal | 20 | 96 | 0.0% | 84.0% | 4.2% | 20.8% | 9.4% | 35.0% |
| three-vat-classes | 2 | 22 | 0.0% | 75.7% | 0.0% | 36.4% | 4.5% | 0.0% |
| transliterated-names | 3 | 19 | 0.0% | 91.9% | 10.5% | 10.5% | 5.3% | 0.0% |
| two-discount-tiers | 3 | 38 | 0.0% | 59.6% | 0.0% | 55.3% | 5.3% | 0.0% |
| weighed-items | 10 | 83 | 0.0% | 68.1% | 0.0% | 43.4% | 9.6% | 10.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 51.6% |
| quantity | 65.6% |
| unit | 91.4% |
| unitPriceCents | 20.4% |
| netTotalCents | 30.1% |
| grossPriceCents | 34.4% |
| discountCents | 84.9% |
| taxClass | 40.9% |
| taxRatePercent | 67.7% |
| ean | 0.0% |
| storeProductCode | 23.1% |
| storeSection | 21.4% |
| lineKind | 0.0% |
| storeName | 39.1% |
| storeAddress | 8.7% |
| transactionDate | 34.8% |
| currency | 100.0% |
| totalPaidCents | 87.0% |
| totalSavingsCents | 33.3% |
| basketDiscountCents | 0.0% |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 7 |
| reconcile fails | 0 | 16 |

Flag precision 100.0%, flag recall 69.6%, over 23 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-942c | 2 | 2 | 0 | 0 | no | ok | — |
| r-e788 | 6 | 5 | 1 | 1 | no | ok | — |
| r-a929 | 4 | 4 | 0 | 0 | no | total, savings | — |
| r-a403 | 10 | 9 | 1 | 0 | no | total | — |
| r-b989 | 1 | 1 | 0 | 0 | no | ok | — |
| r-9eb5 | 5 | 5 | 0 | 0 | no | total | — |
| r-e7df | 1 | 1 | 0 | 0 | no | ok | — |
| r-e882 | 20 | 5 | 15 | 1 | no | total, savings | — |
| r-be6c | 1 | 1 | 0 | 0 | no | ean | — |
| r-9988 | 5 | 4 | 1 | 0 | no | total | — |
| r-6307 | 4 | 3 | 1 | 0 | no | total | — |
| r-f8e1 | 4 | 4 | 0 | 1 | no | total | — |
| r-81e7 | 8 | 7 | 1 | 0 | no | total, savings | — |
| r-a0b5 | 5 | 3 | 2 | 1 | no | total | — |
| r-daa5 | 6 | 4 | 2 | 2 | no | total | — |
| r-4d2e | 4 | 3 | 1 | 0 | no | total | — |
| r-5ebf | 17 | 9 | 8 | 1 | no | total | — |
| r-a885 | 2 | 2 | 0 | 0 | no | ok | — |
| r-64dd | 2 | 1 | 1 | 2 | no | ok | — |
| r-c681 | 10 | 5 | 5 | 1 | no | total, savings | — |
| r-c9a7 | 8 | 6 | 2 | 1 | no | total | — |
| r-7e88 | 7 | 7 | 0 | 0 | no | total | — |
| r-cdd4 | 2 | 2 | 0 | 0 | no | ok | — |

## Caveats

- 23 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 3 receipt(s) skipped (config could not accept the prepared input for this run).
