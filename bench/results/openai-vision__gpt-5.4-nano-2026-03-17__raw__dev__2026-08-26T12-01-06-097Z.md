# Bench A — openai-vision:gpt-5.4-nano-2026-03-17:raw

- config: `openai-vision:gpt-5.4-nano-2026-03-17:raw`
- model: `gpt-5.4-nano-2026-03-17`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `e8c7c47e865bc6c0baa8c27eef9ebd86898c37d0`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-26T12:02:38.087Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% |
| lineF1 | 69.2% |
| lineExact | 8.0% |
| droppedLineRate | 38.6% |
| extraLineRate | 15.9% |
| totalPaidExact | 83.3% |
| dateExact | 50.0% |
| storeMatch | 25.0% |
| reconcilePassRate | 50.0% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0018 |
| latency p50 / p95 (ms) | 5797 / 17734 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 20.0% | 0.0% | 86.7% | 20.0% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 66.7% | 0.0% | 33.3% | 33.3% | 0.0% |
| creased | 2 | 6 | 0.0% | 80.0% | 0.0% | 0.0% | 50.0% | 50.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 34.0% | 0.0% | 74.3% | 25.7% | 0.0% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 70.8% | 4.9% | 43.9% | 2.4% | 0.0% |
| medium | 4 | 33 | 0.0% | 61.3% | 9.1% | 42.4% | 30.3% | 25.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 50.0% |
| photo | 10 | 58 | 0.0% | 86.2% | 12.1% | 13.8% | 13.8% | 60.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 66.7% | 0.0% | 33.3% | 33.3% | 0.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 80.0% | 16.7% | 16.7% | 25.0% | 75.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 88.9% | 50.0% | 0.0% | 25.0% | 100.0% |
| store-sections | 3 | 12 | 0.0% | 78.6% | 16.7% | 8.3% | 41.7% | 66.7% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 27.3% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 85.7% | 66.7% | 0.0% | 33.3% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 76.9% | 0.0% | 0.0% | 60.0% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 20.0% | 0.0% | 86.7% | 20.0% | 0.0% |
| thermal | 10 | 58 | 0.0% | 86.2% | 12.1% | 13.8% | 13.8% | 60.0% |
| transliterated-names | 1 | 5 | 0.0% | — | 0.0% | 100.0% | 40.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 20.0% | 0.0% | 86.7% | 20.0% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 70.9% | 9.7% | 37.5% | 13.9% | 33.3% |
| zero-price-line | 1 | 12 | 0.0% | 30.0% | 0.0% | 75.0% | 41.7% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 63.0% |
| quantity | 64.8% |
| unit | 90.7% |
| unitPriceCents | 44.4% |
| netTotalCents | 75.9% |
| grossPriceCents | 75.9% |
| discountCents | 92.6% |
| taxClass | 75.9% |
| taxRatePercent | 83.3% |
| ean | 0.0% |
| storeProductCode | 57.1% |
| storeSection | 18.2% |
| lineKind | 0.0% |
| storeName | 25.0% |
| storeAddress | 8.3% |
| transactionDate | 50.0% |
| currency | 100.0% |
| totalPaidCents | 83.3% |
| totalSavingsCents | 25.0% |
| basketDiscountCents | 0.0% |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 6 |
| reconcile fails | 0 | 6 |

Flag precision 100.0%, flag recall 50.0%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 1 | 17 | 1 | no | total, savings | — |
| r-39e1 | 3 | 2 | 1 | 1 | no | total | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 0 | 5 | 2 | no | total | — |
| r-517c | 23 | 22 | 1 | 0 | no | total | — |
| r-2387 | 12 | 3 | 9 | 5 | no | total, vat-class | — |
| r-2e06 | 5 | 5 | 0 | 3 | no | total, savings | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 1 | no | ok | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
