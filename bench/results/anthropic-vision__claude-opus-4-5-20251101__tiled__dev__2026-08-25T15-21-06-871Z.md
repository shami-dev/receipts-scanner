# Bench A — anthropic-vision:claude-opus-4-5-20251101:tiled

- config: `anthropic-vision:claude-opus-4-5-20251101:tiled`
- model: `claude-opus-4-5-20251101`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `tiled`
- split: `dev` x1
- git: `902070ca066755fa59072b62cb56d1e10d29cf9e`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T15:23:29.088Z

## Headline

| metric | value |
| --- | --- |
| receipts | 2 |
| gold lines | 30 |
| receiptExact | 0.0% |
| lineF1 | 35.0% |
| lineExact | 3.3% |
| droppedLineRate | 76.7% |
| extraLineRate | 10.0% |
| totalPaidExact | 50.0% |
| dateExact | 0.0% |
| storeMatch | 50.0% |
| reconcilePassRate | 0.0% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.2429 |
| latency p50 / p95 (ms) | 54550 / 71717 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 35.0% | 3.3% | 76.7% | 10.0% | 0.0% |
| has-discounts | 2 | 30 | 0.0% | 35.0% | 3.3% | 76.7% | 10.0% | 0.0% |
| long | 1 | 18 | 0.0% | 27.3% | 0.0% | 83.3% | 5.6% | 0.0% |
| medium | 1 | 12 | 0.0% | 44.4% | 8.3% | 66.7% | 16.7% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 35.0% | 3.3% | 76.7% | 10.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 35.0% | 3.3% | 76.7% | 10.0% | 0.0% |
| weighed-items | 2 | 30 | 0.0% | 35.0% | 3.3% | 76.7% | 10.0% | 0.0% |
| zero-price-line | 1 | 12 | 0.0% | 44.4% | 8.3% | 66.7% | 16.7% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 85.7% |
| quantity | 57.1% |
| unit | 100.0% |
| unitPriceCents | 14.3% |
| netTotalCents | 85.7% |
| grossPriceCents | 85.7% |
| discountCents | 100.0% |
| taxClass | 100.0% |
| taxRatePercent | 100.0% |
| ean | — |
| storeProductCode | — |
| storeSection | — |
| lineKind | — |
| storeName | 50.0% |
| storeAddress | 50.0% |
| transactionDate | 0.0% |
| currency | 100.0% |
| totalPaidCents | 50.0% |
| totalSavingsCents | 50.0% |
| basketDiscountCents | — |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 0 |
| reconcile fails | 0 | 2 |

Flag precision 100.0%, flag recall 100.0%, over 2 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-a9be | 18 | 3 | 15 | 1 | no | total, savings | — |
| r-2387 | 12 | 4 | 8 | 2 | no | total | — |

## Caveats

- 2 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 0 receipt(s) skipped (config could not accept the prepared input for this run).
