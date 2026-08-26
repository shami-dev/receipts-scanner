# Bench A — openai-vision:gpt-5.4-mini-2026-03-17:raw

- config: `openai-vision:gpt-5.4-mini-2026-03-17:raw`
- model: `gpt-5.4-mini-2026-03-17`
- adapter version: `v3`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `26dd7672db13e09aca35823291da362952e30c03`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-26T16:31:45.675Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% |
| lineF1 | 94.4% |
| lineExact | 47.7% |
| droppedLineRate | 4.5% |
| extraLineRate | 6.8% |
| totalPaidExact | 91.7% |
| dateExact | 58.3% |
| storeMatch | 58.3% |
| reconcilePassRate | 91.7% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0193 |
| latency p50 / p95 (ms) | 7905 / 19360 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 100.0% | 17.1% | 0.0% | 0.0% | 100.0% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 100.0% | 68.3% | 0.0% | 0.0% | 100.0% |
| medium | 4 | 33 | 0.0% | 88.2% | 33.3% | 9.1% | 15.2% | 75.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 60.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 0.0% | 91.5% | 62.1% | 6.9% | 10.3% | 90.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 91.7% | 25.0% | 8.3% | 8.3% | 100.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-sections | 3 | 12 | 0.0% | 91.7% | 0.0% | 8.3% | 8.3% | 100.0% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| text-quality | 2 | 30 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| thermal | 10 | 58 | 0.0% | 91.5% | 62.1% | 6.9% | 10.3% | 90.0% |
| transliterated-names | 1 | 5 | 0.0% | 33.3% | 0.0% | 60.0% | 100.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| weighed-items | 6 | 72 | 0.0% | 100.0% | 54.2% | 0.0% | 0.0% | 100.0% |
| zero-price-line | 1 | 12 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 90.5% |
| quantity | 69.0% |
| unit | 97.6% |
| unitPriceCents | 70.2% |
| netTotalCents | 98.8% |
| grossPriceCents | 98.8% |
| discountCents | 100.0% |
| taxClass | 88.1% |
| taxRatePercent | 97.6% |
| ean | 100.0% |
| storeProductCode | 100.0% |
| storeSection | 72.7% |
| lineKind | 0.0% |
| storeName | 58.3% |
| storeAddress | 58.3% |
| transactionDate | 58.3% |
| currency | 100.0% |
| totalPaidCents | 91.7% |
| totalSavingsCents | 75.0% |
| basketDiscountCents | 0.0% |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 11 |
| reconcile fails | 0 | 1 |

Flag precision 100.0%, flag recall 8.3%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 18 | 0 | 0 | no | ok | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 2 | 3 | 5 | no | total | — |
| r-517c | 23 | 23 | 0 | 0 | no | ok | — |
| r-2387 | 12 | 12 | 0 | 0 | no | ok | — |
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
