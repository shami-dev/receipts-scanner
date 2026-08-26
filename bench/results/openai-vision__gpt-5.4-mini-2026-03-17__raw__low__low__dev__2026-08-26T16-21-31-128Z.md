# Bench A — openai-vision:gpt-5.4-mini-2026-03-17:raw

- config: `openai-vision:gpt-5.4-mini-2026-03-17:raw`
- model: `gpt-5.4-mini-2026-03-17`
- adapter version: `v3`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `26dd7672db13e09aca35823291da362952e30c03`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-26T16:31:46.673Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 8.3% |
| lineF1 | 96.6% |
| lineExact | 46.6% |
| droppedLineRate | 4.5% |
| extraLineRate | 2.3% |
| totalPaidExact | 91.7% |
| dateExact | 50.0% |
| storeMatch | 58.3% |
| reconcilePassRate | 83.3% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0203 |
| latency p50 / p95 (ms) | 13415 / 28014 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 100.0% | 36.7% | 0.0% | 0.0% | 100.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 100.0% | 50.0% | 0.0% | 0.0% | 100.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 100.0% | 40.0% | 0.0% | 0.0% | 100.0% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 50.0% | 100.0% | 70.7% | 0.0% | 0.0% | 100.0% |
| medium | 4 | 33 | 0.0% | 93.7% | 33.3% | 9.1% | 3.0% | 75.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 10.0% | 94.7% | 51.7% | 6.9% | 3.4% | 80.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 91.7% | 8.3% | 8.3% | 8.3% | 75.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 50.0% |
| store-sections | 3 | 12 | 0.0% | 91.7% | 25.0% | 8.3% | 8.3% | 66.7% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 27.3% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 100.0% | 60.0% | 0.0% | 0.0% | 100.0% |
| text-quality | 2 | 30 | 0.0% | 100.0% | 36.7% | 0.0% | 0.0% | 100.0% |
| thermal | 10 | 58 | 10.0% | 94.7% | 51.7% | 6.9% | 3.4% | 80.0% |
| transliterated-names | 1 | 5 | 0.0% | 50.0% | 0.0% | 60.0% | 20.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 100.0% | 36.7% | 0.0% | 0.0% | 100.0% |
| weighed-items | 6 | 72 | 16.7% | 100.0% | 55.6% | 0.0% | 0.0% | 83.3% |
| zero-price-line | 1 | 12 | 0.0% | 100.0% | 41.7% | 0.0% | 0.0% | 100.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 96.4% |
| quantity | 70.2% |
| unit | 100.0% |
| unitPriceCents | 58.3% |
| netTotalCents | 97.6% |
| grossPriceCents | 97.6% |
| discountCents | 98.8% |
| taxClass | 88.1% |
| taxRatePercent | 98.8% |
| ean | 100.0% |
| storeProductCode | 100.0% |
| storeSection | 72.7% |
| lineKind | 0.0% |
| storeName | 58.3% |
| storeAddress | 50.0% |
| transactionDate | 50.0% |
| currency | 100.0% |
| totalPaidCents | 91.7% |
| totalSavingsCents | 75.0% |
| basketDiscountCents | — |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 1 | 9 |
| reconcile fails | 0 | 2 |

Flag precision 100.0%, flag recall 18.2%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 18 | 0 | 0 | no | ok | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 2 | 3 | 1 | no | total | — |
| r-517c | 23 | 23 | 0 | 0 | yes | ok | — |
| r-2387 | 12 | 12 | 0 | 0 | no | ok | — |
| r-2e06 | 5 | 5 | 0 | 0 | no | ok | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | vat-class | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
