# Bench A — azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw

- config: `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw`
- model: `prebuilt-receipt@2024-11-30`
- adapter version: `v1+map-v1`
- prompt: `n/a`
- prep: `raw`
- split: `dev` x3
- git: `bbf51c987675390655f5e714ffd9b57cbf29b34c`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-27T14:12:41.751Z

## Headline

| metric | value |
| --- | --- |
| receipts | 13 |
| gold lines | 92 |
| receiptExact | 7.7% (mean of 3; spread 0.0 pp) |
| lineF1 | 84.4% (mean of 3; spread 0.0 pp) |
| lineExact | 21.7% (mean of 3; spread 0.0 pp) |
| droppedLineRate | 20.7% (mean of 3; spread 0.0 pp) |
| extraLineRate | 8.7% (mean of 3; spread 0.0 pp) |
| totalPaidExact | 92.3% (mean of 3; spread 0.0 pp) |
| dateExact | 46.2% (mean of 3; spread 0.0 pp) |
| storeMatch | 30.8% (mean of 3; spread 0.0 pp) |
| reconcilePassRate | 76.9% (mean of 3; spread 0.0 pp) |
| hardFailureRate | 7.7% (mean of 3; spread 0.0 pp) |
| cost / receipt | $0.0100 (mean of 3; spread $0.0000) |
| latency p50 / p95 (ms) | 4999 (mean of 3; spread 479) / 32364 (mean of 3; spread 6130) |

This run was scored as **3 independent repeats**. Each headline metric above shows the unweighted mean across them, then the spread; every other section reflects repeat 0 only.
- **n** is the number of repeats, never a receipt count.
- **mean** is the unweighted arithmetic mean of the per-repeat values. Each repeat is scored to completion first, so a rate is macro-averaged *across* repeats — deliberately not pooled over every line from every repeat.
- **spread** is `max − min` across repeats. It is a range, not a standard deviation and not a confidence interval; nothing converts it to σ, a standard error, or a CI.

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 53.3% | 10.0% | 60.0% | 10.0% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 75.0% | 16.7% | 0.0% | 66.7% | 50.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 57.6% | 11.4% | 51.4% | 20.0% | 0.0% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 71.9% | 14.6% | 43.9% | 0.0% | 50.0% |
| medium | 4 | 33 | 25.0% | 90.4% | 36.4% | 0.0% | 21.2% | 50.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 20.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 10.0% | 95.0% | 29.3% | 1.7% | 8.6% | 90.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| reported-savings-not-deducted | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 5 | 16 | 0.0% | 93.8% | 12.5% | 6.3% | 6.3% | 100.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 100.0% | 25.0% | 0.0% | 0.0% | 100.0% |
| store-sections | 4 | 16 | 0.0% | 83.3% | 12.5% | 6.3% | 31.3% | 75.0% |
| store-tax-letters | 1 | 11 | 0.0% | 100.0% | 27.3% | 0.0% | 0.0% | 100.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 33.3% | 0.0% | 0.0% | 100.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 71.4% | 20.0% | 0.0% | 80.0% | 0.0% |
| text-pdf | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| text-quality | 2 | 30 | 0.0% | 53.3% | 10.0% | 60.0% | 10.0% | 0.0% |
| thermal | 10 | 58 | 10.0% | 95.0% | 29.3% | 1.7% | 8.6% | 90.0% |
| transliterated-names | 1 | 5 | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 53.3% | 10.0% | 60.0% | 10.0% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 81.2% | 19.4% | 25.0% | 9.7% | 50.0% |
| weight-omitted | 1 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| zero-price-line | 1 | 12 | 0.0% | 88.9% | 25.0% | 0.0% | 25.0% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 90.4% |
| quantity | 72.6% |
| unit | 93.2% |
| unitPriceCents | 43.8% |
| netTotalCents | 89.0% |
| grossPriceCents | not attempted |
| discountCents | not attempted |
| taxClass | not attempted |
| taxRatePercent | not attempted |
| ean | not attempted |
| storeProductCode | 50.0% |
| storeSection | not attempted |
| lineKind | not attempted |
| storeName | 30.8% |
| storeAddress | 15.4% |
| transactionDate | 46.2% |
| currency | 92.3% |
| totalPaidCents | 92.3% |
| totalSavingsCents | not attempted |
| basketDiscountCents | not attempted |

Fields this config cannot express: `basketDiscountCents`, `discountCents`, `ean`, `grossPriceCents`, `lineKind`, `storeSection`, `taxClass`, `taxRatePercent`, `totalSavingsCents`. Its other numbers are therefore over a smaller field set.

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 1 | 9 |
| reconcile fails | 0 | 2 |

Flag precision 100.0%, flag recall 18.2%, over 12 scored receipt(s); 1 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 0 | 18 | 0 | no | — | transport |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 5 | 0 | 0 | yes | ok | — |
| r-517c | 23 | 23 | 0 | 0 | no | ok | — |
| r-2387 | 12 | 12 | 0 | 3 | no | total | — |
| r-2e06 | 5 | 5 | 0 | 4 | no | total | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-4bfb | 4 | 4 | 0 | 0 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0c3e | 11 | 11 | 0 | 0 | no | ok | — |

## Caveats

- 13 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 0 receipt(s) skipped (config could not accept the prepared input for this run).
- 3 repeats per receipt were scored and aggregated; the headline shows the mean and spread (max − min) across them, and every other section reflects repeat 0.
- this config takes no prompt — its fixed output schema means the *mapper* (adapter version `v1+map-v1`) is the variable under test, not a prompt file.
- this config reports one price per line, so of the four reconciliation oracles only the global total check is doing any work here: the per-VAT-class check passes trivially when gross equals net, and the savings and EAN checks have nothing to fire on. Read `reconcilePassRate` as that one oracle, and do not compare it like-for-like against a config that reports gross and discount separately.
