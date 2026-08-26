# Bench A — openai-vision:gpt-5.4-nano-2026-03-17:raw

- config: `openai-vision:gpt-5.4-nano-2026-03-17:raw`
- model: `gpt-5.4-nano-2026-03-17`
- adapter version: `v3`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `02b466754d7bd46bca7cfaa22959de9cf8e3d3aa`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-26T20:57:33.669Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% |
| lineF1 | 89.5% |
| lineExact | 1.1% |
| droppedLineRate | 8.0% |
| extraLineRate | 13.6% |
| totalPaidExact | 75.0% |
| dateExact | 8.3% |
| storeMatch | 41.7% |
| reconcilePassRate | 41.7% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0052 |
| latency p50 / p95 (ms) | 9144 / 22518 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 100.0% | 3.3% | 0.0% | 0.0% | 50.0% |
| cash-payment | 1 | 3 | 0.0% | 57.1% | 0.0% | 33.3% | 66.7% | 0.0% |
| creased | 2 | 6 | 0.0% | 66.7% | 0.0% | 0.0% | 100.0% | 50.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 92.1% | 2.9% | 0.0% | 17.1% | 33.3% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| medium | 4 | 33 | 0.0% | 82.4% | 3.0% | 15.2% | 21.2% | 50.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 72.7% | 0.0% | 20.0% | 40.0% | 50.0% |
| photo | 10 | 58 | 0.0% | 84.3% | 0.0% | 12.1% | 20.7% | 40.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 57.1% | 0.0% | 33.3% | 66.7% | 0.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| short | 4 | 12 | 0.0% | 74.1% | 0.0% | 16.7% | 41.7% | 50.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 50.0% |
| store-product-codes | 2 | 4 | 0.0% | 80.0% | 0.0% | 0.0% | 50.0% | 50.0% |
| store-sections | 3 | 12 | 0.0% | 68.7% | 0.0% | 8.3% | 75.0% | 33.3% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 75.0% | 0.0% | 0.0% | 66.7% | 0.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 62.5% | 0.0% | 0.0% | 120.0% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 100.0% | 3.3% | 0.0% | 0.0% | 50.0% |
| thermal | 10 | 58 | 0.0% | 84.3% | 0.0% | 12.1% | 20.7% | 40.0% |
| transliterated-names | 1 | 5 | 0.0% | — | 0.0% | 100.0% | 20.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 100.0% | 3.3% | 0.0% | 0.0% | 50.0% |
| weighed-items | 6 | 72 | 0.0% | 94.7% | 1.4% | 0.0% | 11.1% | 33.3% |
| zero-price-line | 1 | 12 | 0.0% | 100.0% | 8.3% | 0.0% | 0.0% | 100.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 81.5% |
| quantity | 32.1% |
| unit | 71.6% |
| unitPriceCents | 53.1% |
| netTotalCents | 86.4% |
| grossPriceCents | 91.4% |
| discountCents | 93.8% |
| taxClass | 76.5% |
| taxRatePercent | 86.4% |
| ean | 0.0% |
| storeProductCode | 75.0% |
| storeSection | 45.5% |
| lineKind | 0.0% |
| storeName | 41.7% |
| storeAddress | 0.0% |
| transactionDate | 8.3% |
| currency | 100.0% |
| totalPaidCents | 75.0% |
| totalSavingsCents | 33.3% |
| basketDiscountCents | — |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 5 |
| reconcile fails | 0 | 7 |

Flag precision 100.0%, flag recall 58.3%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | total | — |
| r-a9be | 18 | 18 | 0 | 0 | no | total | — |
| r-39e1 | 3 | 2 | 1 | 2 | no | total | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 0 | 5 | 1 | no | total | — |
| r-517c | 23 | 23 | 0 | 0 | no | total | — |
| r-2387 | 12 | 12 | 0 | 0 | no | ok | — |
| r-2e06 | 5 | 5 | 0 | 6 | no | total | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 2 | no | total, vat-class | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
