# Bench A — aws-textract:analyze-expense:raw

- config: `aws-textract:analyze-expense:raw`
- model: `analyze-expense`
- adapter version: `v1+map-v1`
- prompt: `n/a`
- prep: `raw`
- split: `dev` x1
- git: `2f7daf335b622fd7fdaddd682df965541c92fed5`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T13:30:59.052Z

## Headline

| metric | value |
| --- | --- |
| receipts | 13 |
| gold lines | 92 |
| receiptExact | 0.0% |
| lineF1 | 75.1% |
| lineExact | 9.8% |
| droppedLineRate | 22.8% |
| extraLineRate | 28.3% |
| totalPaidExact | 69.2% |
| dateExact | 53.8% |
| storeMatch | 30.8% |
| reconcilePassRate | 30.8% |
| hardFailureRate | 7.7% |
| cost / receipt | $0.0100 |
| latency p50 / p95 (ms) | 9435 / 706727 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 41.4% | 0.0% | 60.0% | 53.3% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 66.7% | 33.3% | 0.0% | 100.0% | 0.0% |
| creased | 2 | 6 | 0.0% | 80.0% | 0.0% | 0.0% | 50.0% | 0.0% |
| dot-decimal | 2 | 5 | 0.0% | 66.7% | 0.0% | 20.0% | 60.0% | 50.0% |
| foreign-language-names | 1 | 2 | 0.0% | 66.7% | 0.0% | 0.0% | 100.0% | 0.0% |
| has-discounts | 3 | 35 | 0.0% | 49.3% | 0.0% | 51.4% | 48.6% | 0.0% |
| has-ean | 1 | 1 | 0.0% | 50.0% | 0.0% | 0.0% | 200.0% | 0.0% |
| long | 2 | 41 | 0.0% | 73.3% | 0.0% | 19.5% | 39.0% | 0.0% |
| medium | 4 | 33 | 0.0% | 76.4% | 12.1% | 36.4% | 3.0% | 50.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 66.7% | 20.0% | 0.0% | 100.0% | 0.0% |
| photo | 10 | 58 | 0.0% | 90.2% | 13.8% | 5.2% | 15.5% | 40.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 66.7% | 33.3% | 0.0% | 100.0% | 0.0% |
| reported-savings-not-deducted | 1 | 4 | 0.0% | 88.9% | 25.0% | 0.0% | 25.0% | 0.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| short | 5 | 16 | 0.0% | 78.9% | 31.3% | 6.3% | 43.8% | 40.0% |
| single-item | 2 | 2 | 0.0% | 66.7% | 0.0% | 0.0% | 100.0% | 0.0% |
| store-product-codes | 2 | 4 | 0.0% | 80.0% | 75.0% | 0.0% | 50.0% | 50.0% |
| store-sections | 4 | 16 | 0.0% | 88.2% | 25.0% | 6.3% | 18.8% | 50.0% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 90.9% | 0.0% | 0.0% | 20.0% | 0.0% |
| text-pdf | 1 | 4 | 0.0% | 88.9% | 25.0% | 0.0% | 25.0% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 41.4% | 0.0% | 60.0% | 53.3% | 0.0% |
| thermal | 10 | 58 | 0.0% | 90.2% | 13.8% | 5.2% | 15.5% | 40.0% |
| transliterated-names | 1 | 5 | 0.0% | 100.0% | 80.0% | 0.0% | 0.0% | 100.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 41.4% | 0.0% | 60.0% | 53.3% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 73.8% | 4.2% | 27.8% | 23.6% | 33.3% |
| weight-omitted | 1 | 4 | 0.0% | 88.9% | 25.0% | 0.0% | 25.0% | 0.0% |
| zero-price-line | 1 | 12 | 0.0% | — | 0.0% | 100.0% | 0.0% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 71.8% |
| quantity | 57.7% |
| unit | not attempted |
| unitPriceCents | 33.8% |
| netTotalCents | 70.4% |
| grossPriceCents | not attempted |
| discountCents | not attempted |
| taxClass | not attempted |
| taxRatePercent | not attempted |
| ean | not attempted |
| storeProductCode | 75.0% |
| storeSection | not attempted |
| lineKind | not attempted |
| storeName | 30.8% |
| storeAddress | 0.0% |
| transactionDate | 53.8% |
| currency | 69.2% |
| totalPaidCents | 69.2% |
| totalSavingsCents | not attempted |
| basketDiscountCents | not attempted |

Fields this config cannot express: `basketDiscountCents`, `discountCents`, `ean`, `grossPriceCents`, `lineKind`, `storeSection`, `taxClass`, `taxRatePercent`, `totalSavingsCents`, `unit`. Its other numbers are therefore over a smaller field set.

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 4 |
| reconcile fails | 0 | 8 |

Flag precision 100.0%, flag recall 66.7%, over 12 scored receipt(s); 1 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | total | — |
| r-a9be | 18 | 12 | 6 | 16 | no | total | — |
| r-39e1 | 3 | 3 | 0 | 3 | no | total | — |
| r-0cc8 | 2 | 2 | 0 | 2 | no | total | — |
| r-5a38 | 5 | 5 | 0 | 0 | no | ok | — |
| r-517c | 23 | 21 | 2 | 0 | no | total | — |
| r-2387 | 12 | 0 | 12 | 0 | no | — | transport |
| r-2e06 | 5 | 5 | 0 | 1 | no | total | — |
| r-2258 | 1 | 1 | 0 | 2 | no | total | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-4bfb | 4 | 4 | 0 | 1 | no | total | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 13 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 0 receipt(s) skipped (config could not accept the prepared input for this run).
- this config takes no prompt — its fixed output schema means the *mapper* (adapter version `v1+map-v1`) is the variable under test, not a prompt file.
- this config reports one price per line, so of the four reconciliation oracles only the global total check is doing any work here: the per-VAT-class check passes trivially when gross equals net, and the savings and EAN checks have nothing to fire on. Read `reconcilePassRate` as that one oracle, and do not compare it like-for-like against a config that reports gross and discount separately.
- this config returns a date with no time of day, so `transactionDate` is scored on the date half only.
- this run was allowed to use an unpinned version, so re-running it later may not reproduce these numbers.
