# Bench A — anthropic-vision:claude-opus-4-5-20251101:raw

- config: `anthropic-vision:claude-opus-4-5-20251101:raw`
- model: `claude-opus-4-5-20251101`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `7b2c6ecf5a0d454b83d10fd0b80fd5a20499aa02`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T08:37:43.643Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 8.3% |
| lineF1 | 78.1% |
| lineExact | 35.2% |
| droppedLineRate | 35.2% |
| extraLineRate | 1.1% |
| totalPaidExact | 83.3% |
| dateExact | 75.0% |
| storeMatch | 41.7% |
| reconcilePassRate | 83.3% |
| hardFailureRate | 16.7% |
| cost / receipt | $0.0469 |
| latency p50 / p95 (ms) | 9720 / 30303 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | — | 0.0% | 100.0% | 0.0% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 100.0% | 50.0% | 0.0% | 0.0% | 100.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 25.0% | 8.6% | 85.7% | 0.0% | 33.3% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 71.9% | 19.5% | 43.9% | 0.0% | 50.0% |
| medium | 4 | 33 | 0.0% | 77.8% | 45.5% | 36.4% | 0.0% | 75.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 10.0% | 98.3% | 53.4% | 1.7% | 1.7% | 100.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 25.0% | 91.7% | 66.7% | 8.3% | 8.3% | 100.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 50.0% | 100.0% | 75.0% | 0.0% | 0.0% | 100.0% |
| store-sections | 3 | 12 | 33.3% | 91.7% | 50.0% | 8.3% | 8.3% | 100.0% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 100.0% | 60.0% | 0.0% | 0.0% | 100.0% |
| text-quality | 2 | 30 | 0.0% | — | 0.0% | 100.0% | 0.0% | 0.0% |
| thermal | 10 | 58 | 10.0% | 98.3% | 53.4% | 1.7% | 1.7% | 100.0% |
| transliterated-names | 1 | 5 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| two-discount-tiers | 2 | 30 | 0.0% | — | 0.0% | 100.0% | 0.0% | 0.0% |
| weighed-items | 6 | 72 | 16.7% | 73.7% | 34.7% | 41.7% | 0.0% | 66.7% |
| zero-price-line | 1 | 12 | 0.0% | — | 0.0% | 100.0% | 0.0% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 91.2% |
| quantity | 100.0% |
| unit | 100.0% |
| unitPriceCents | 70.2% |
| netTotalCents | 100.0% |
| grossPriceCents | 100.0% |
| discountCents | 100.0% |
| taxClass | 96.5% |
| taxRatePercent | 100.0% |
| ean | 100.0% |
| storeProductCode | 100.0% |
| storeSection | 66.7% |
| lineKind | 0.0% |
| storeName | 41.7% |
| storeAddress | 58.3% |
| transactionDate | 75.0% |
| currency | 83.3% |
| totalPaidCents | 83.3% |
| totalSavingsCents | 33.3% |
| basketDiscountCents | 0.0% |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 1 | 9 |
| reconcile fails | 0 | 0 |

Flag precision —, flag recall 0.0%, over 10 scored receipt(s); 2 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 0 | 18 | 0 | no | — | transport |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 5 | 0 | 0 | no | ok | — |
| r-517c | 23 | 23 | 0 | 0 | no | ok | — |
| r-2387 | 12 | 0 | 12 | 0 | no | — | transport |
| r-2e06 | 5 | 5 | 0 | 0 | no | ok | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 0 | yes | ok | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
