# Bench A — openai-vision:gpt-4o-2024-11-20:cropped

- config: `openai-vision:gpt-4o-2024-11-20:cropped`
- model: `gpt-4o-2024-11-20`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `cropped`
- split: `dev` x1
- git: `a2dab89f7fc3ae2ac1cc3cba31369a8d5fb2c8f1`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T14:44:33.053Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% |
| lineF1 | 69.4% |
| lineExact | 6.8% |
| droppedLineRate | 42.0% |
| extraLineRate | 9.1% |
| totalPaidExact | 100.0% |
| dateExact | 41.7% |
| storeMatch | 58.3% |
| reconcilePassRate | 33.3% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0107 |
| latency p50 / p95 (ms) | 4163 / 10703 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 87.3% | 0.0% | 20.0% | 3.3% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 18.2% | 0.0% | 83.3% | 66.7% | 50.0% |
| dot-decimal | 2 | 5 | 0.0% | 66.7% | 0.0% | 40.0% | 20.0% | 50.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 78.1% | 0.0% | 28.6% | 11.4% | 0.0% |
| has-ean | 1 | 1 | 0.0% | — | 0.0% | 100.0% | 100.0% | 100.0% |
| long | 2 | 41 | 0.0% | 62.3% | 0.0% | 53.7% | 2.4% | 0.0% |
| medium | 4 | 33 | 0.0% | 76.7% | 9.1% | 30.3% | 12.1% | 0.0% |
| non-latin-script | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 60.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 0.0% | 58.7% | 10.3% | 53.4% | 12.1% | 40.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 72.7% | 25.0% | 33.3% | 16.7% | 50.0% |
| single-item | 2 | 2 | 0.0% | 50.0% | 0.0% | 50.0% | 50.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | — | 0.0% | 100.0% | 75.0% | 50.0% |
| store-sections | 3 | 12 | 0.0% | 38.1% | 0.0% | 66.7% | 41.7% | 0.0% |
| store-tax-letters | 1 | 11 | 0.0% | 90.0% | 27.3% | 18.2% | 0.0% | 0.0% |
| struck-through-price | 1 | 3 | 0.0% | — | 0.0% | 100.0% | 66.7% | 0.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 22.2% | 0.0% | 80.0% | 60.0% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 87.3% | 0.0% | 20.0% | 3.3% | 0.0% |
| thermal | 10 | 58 | 0.0% | 58.7% | 10.3% | 53.4% | 12.1% | 40.0% |
| transliterated-names | 1 | 5 | 0.0% | 66.7% | 0.0% | 40.0% | 20.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 87.3% | 0.0% | 20.0% | 3.3% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 66.7% | 4.2% | 45.8% | 8.3% | 0.0% |
| zero-price-line | 1 | 12 | 0.0% | 90.9% | 0.0% | 16.7% | 0.0% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 70.6% |
| quantity | 82.4% |
| unit | 82.4% |
| unitPriceCents | 35.3% |
| netTotalCents | 49.0% |
| grossPriceCents | 54.9% |
| discountCents | 78.4% |
| taxClass | 33.3% |
| taxRatePercent | 78.4% |
| ean | — |
| storeProductCode | — |
| storeSection | 0.0% |
| lineKind | 0.0% |
| storeName | 58.3% |
| storeAddress | 25.0% |
| transactionDate | 41.7% |
| currency | 100.0% |
| totalPaidCents | 100.0% |
| totalSavingsCents | 50.0% |
| basketDiscountCents | — |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 4 |
| reconcile fails | 0 | 8 |

Flag precision 100.0%, flag recall 66.7%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 14 | 4 | 1 | no | total, savings | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 3 | 2 | 1 | no | total | — |
| r-517c | 23 | 5 | 18 | 0 | no | total | — |
| r-2387 | 12 | 10 | 2 | 0 | no | total, savings | — |
| r-2e06 | 5 | 1 | 4 | 3 | no | total | — |
| r-2258 | 1 | 0 | 1 | 1 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 0 | no | total | — |
| r-30f3 | 3 | 0 | 3 | 2 | no | total | — |
| r-0c3e | 11 | 9 | 2 | 0 | no | total | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
