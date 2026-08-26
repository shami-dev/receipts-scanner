# Bench A — openai-vision:gpt-5.4-2026-03-05:raw

- config: `openai-vision:gpt-5.4-2026-03-05:raw`
- model: `gpt-5.4-2026-03-05`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `bcae0f89729a8707e7fbe085f98372827c351595`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T22:09:27.796Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% |
| lineF1 | 95.5% |
| lineExact | 45.5% |
| droppedLineRate | 4.5% |
| extraLineRate | 4.5% |
| totalPaidExact | 91.7% |
| dateExact | 66.7% |
| storeMatch | 58.3% |
| reconcilePassRate | 75.0% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0211 |
| latency p50 / p95 (ms) | 5297 / 15584 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 90.0% | 6.7% | 10.0% | 10.0% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 100.0% | 50.0% | 0.0% | 0.0% | 100.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 91.4% | 14.3% | 8.6% | 8.6% | 33.3% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 92.7% | 56.1% | 7.3% | 7.3% | 50.0% |
| medium | 4 | 33 | 0.0% | 100.0% | 48.5% | 0.0% | 0.0% | 50.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 0.0% | 98.3% | 65.5% | 1.7% | 1.7% | 90.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 91.7% | 8.3% | 8.3% | 8.3% | 100.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-sections | 3 | 12 | 0.0% | 91.7% | 25.0% | 8.3% | 8.3% | 100.0% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 100.0% | 60.0% | 0.0% | 0.0% | 100.0% |
| text-quality | 2 | 30 | 0.0% | 90.0% | 6.7% | 10.0% | 10.0% | 0.0% |
| thermal | 10 | 58 | 0.0% | 98.3% | 65.5% | 1.7% | 1.7% | 90.0% |
| transliterated-names | 1 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 90.0% | 6.7% | 10.0% | 10.0% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 95.8% | 54.2% | 4.2% | 4.2% | 66.7% |
| zero-price-line | 1 | 12 | 0.0% | 100.0% | 16.7% | 0.0% | 0.0% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 84.5% |
| quantity | 76.2% |
| unit | 98.8% |
| unitPriceCents | 72.6% |
| netTotalCents | 81.0% |
| grossPriceCents | 90.5% |
| discountCents | 86.9% |
| taxClass | 82.1% |
| taxRatePercent | 88.1% |
| ean | 100.0% |
| storeProductCode | 100.0% |
| storeSection | 72.7% |
| lineKind | 0.0% |
| storeName | 58.3% |
| storeAddress | 8.3% |
| transactionDate | 66.7% |
| currency | 100.0% |
| totalPaidCents | 91.7% |
| totalSavingsCents | 100.0% |
| basketDiscountCents | — |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 9 |
| reconcile fails | 0 | 3 |

Flag precision 100.0%, flag recall 25.0%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 15 | 3 | 3 | no | total, savings | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 5 | 0 | 0 | no | total | — |
| r-517c | 23 | 23 | 0 | 0 | no | ok | — |
| r-2387 | 12 | 12 | 0 | 0 | no | total, savings | — |
| r-2e06 | 5 | 5 | 0 | 0 | no | ok | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
