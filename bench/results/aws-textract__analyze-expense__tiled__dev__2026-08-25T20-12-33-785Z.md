# Bench A — aws-textract:analyze-expense:tiled

- config: `aws-textract:analyze-expense:tiled`
- model: `analyze-expense`
- adapter version: `v1+map-v1`
- prompt: `n/a`
- prep: `tiled`
- split: `dev` x1
- git: `f0f02abdc90e51ed10adcd7ef5cfc71fa9ab6c65`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T20:14:14.625Z

## Headline

| metric | value |
| --- | --- |
| receipts | 13 |
| gold lines | 92 |
| receiptExact | 0.0% |
| lineF1 | 74.0% |
| lineExact | 12.0% |
| droppedLineRate | 22.8% |
| extraLineRate | 31.5% |
| totalPaidExact | 53.8% |
| dateExact | 23.1% |
| storeMatch | 23.1% |
| reconcilePassRate | 23.1% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0338 |
| latency p50 / p95 (ms) | 6328 / 11652 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 84.5% | 23.3% | 0.0% | 36.7% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 85.7% | 33.3% | 0.0% | 33.3% | 0.0% |
| creased | 2 | 6 | 0.0% | 20.0% | 0.0% | 83.3% | 50.0% | 0.0% |
| dot-decimal | 2 | 5 | 0.0% | — | 0.0% | 100.0% | 40.0% | 0.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 78.5% | 20.0% | 11.4% | 37.1% | 0.0% |
| has-ean | 1 | 1 | 0.0% | — | 0.0% | 100.0% | 100.0% | 0.0% |
| long | 2 | 41 | 0.0% | 84.2% | 9.8% | 2.4% | 34.1% | 0.0% |
| medium | 4 | 33 | 0.0% | 58.1% | 15.2% | 45.5% | 33.3% | 25.0% |
| non-latin-script | 1 | 4 | 0.0% | — | 0.0% | 100.0% | 25.0% | 0.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 90.9% | 20.0% | 0.0% | 20.0% | 50.0% |
| photo | 10 | 58 | 0.0% | 66.1% | 5.2% | 36.2% | 29.3% | 30.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 85.7% | 33.3% | 0.0% | 33.3% | 0.0% |
| reported-savings-not-deducted | 1 | 4 | 0.0% | 88.9% | 25.0% | 0.0% | 25.0% | 0.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 5 | 16 | 0.0% | 77.4% | 12.5% | 25.0% | 18.8% | 20.0% |
| single-item | 2 | 2 | 0.0% | 50.0% | 0.0% | 50.0% | 50.0% | 50.0% |
| store-product-codes | 2 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 0.0% |
| store-sections | 4 | 16 | 0.0% | 57.1% | 6.3% | 50.0% | 25.0% | 0.0% |
| store-tax-letters | 1 | 11 | 0.0% | — | 0.0% | 100.0% | 45.5% | 0.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 25.0% | 0.0% | 80.0% | 40.0% | 0.0% |
| text-pdf | 1 | 4 | 0.0% | 88.9% | 25.0% | 0.0% | 25.0% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 84.5% | 23.3% | 0.0% | 36.7% | 0.0% |
| thermal | 10 | 58 | 0.0% | 66.1% | 5.2% | 36.2% | 29.3% | 30.0% |
| transliterated-names | 1 | 5 | 0.0% | 100.0% | 40.0% | 0.0% | 0.0% | 100.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 84.5% | 23.3% | 0.0% | 36.7% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 73.2% | 9.7% | 22.2% | 34.7% | 0.0% |
| weight-omitted | 1 | 4 | 0.0% | 88.9% | 25.0% | 0.0% | 25.0% | 0.0% |
| zero-price-line | 1 | 12 | 0.0% | 85.7% | 25.0% | 0.0% | 33.3% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 85.9% |
| quantity | 49.3% |
| unit | not attempted |
| unitPriceCents | 39.4% |
| netTotalCents | 67.6% |
| grossPriceCents | not attempted |
| discountCents | not attempted |
| taxClass | not attempted |
| taxRatePercent | not attempted |
| ean | not attempted |
| storeProductCode | 100.0% |
| storeSection | not attempted |
| lineKind | not attempted |
| storeName | 23.1% |
| storeAddress | 0.0% |
| transactionDate | 23.1% |
| currency | 46.2% |
| totalPaidCents | 53.8% |
| totalSavingsCents | not attempted |
| basketDiscountCents | not attempted |

Fields this config cannot express: `basketDiscountCents`, `discountCents`, `ean`, `grossPriceCents`, `lineKind`, `storeSection`, `taxClass`, `taxRatePercent`, `totalSavingsCents`, `unit`. Its other numbers are therefore over a smaller field set.

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 3 |
| reconcile fails | 0 | 10 |

Flag precision 100.0%, flag recall 76.9%, over 13 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 18 | 0 | 7 | no | total | — |
| r-39e1 | 3 | 3 | 0 | 1 | no | total | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 5 | 0 | 0 | no | ok | — |
| r-517c | 23 | 22 | 1 | 7 | no | total | — |
| r-2387 | 12 | 12 | 0 | 4 | no | total | — |
| r-2e06 | 5 | 1 | 4 | 2 | no | total | — |
| r-2258 | 1 | 0 | 1 | 1 | no | total | — |
| r-2aab | 4 | 0 | 4 | 1 | no | total | — |
| r-4bfb | 4 | 4 | 0 | 1 | no | total | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | total | — |
| r-0c3e | 11 | 0 | 11 | 5 | no | total | — |

## Caveats

- 13 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 0 receipt(s) skipped (config could not accept the prepared input for this run).
- this config takes no prompt — its fixed output schema means the *mapper* (adapter version `v1+map-v1`) is the variable under test, not a prompt file.
- this config reports one price per line, so of the four reconciliation oracles only the global total check is doing any work here: the per-VAT-class check passes trivially when gross equals net, and the savings and EAN checks have nothing to fire on. Read `reconcilePassRate` as that one oracle, and do not compare it like-for-like against a config that reports gross and discount separately.
- this config returns a date with no time of day, so `transactionDate` is scored on the date half only.
- this run was allowed to use an unpinned version, so re-running it later may not reproduce these numbers.
