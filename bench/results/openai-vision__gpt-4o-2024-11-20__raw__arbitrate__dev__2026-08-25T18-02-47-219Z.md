# Bench A — openai-vision:gpt-4o-2024-11-20:raw+two-model-arbitrate

- config: `openai-vision:gpt-4o-2024-11-20:raw+two-model-arbitrate`
- model: `gpt-4o-2024-11-20`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `6cd2adc0acc2c8a34434b742ddd1d23d5769e681`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T18:10:42.010Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% |
| lineF1 | 73.7% |
| lineExact | 2.3% |
| droppedLineRate | 36.4% |
| extraLineRate | 9.1% |
| totalPaidExact | 100.0% |
| dateExact | 33.3% |
| storeMatch | 41.7% |
| reconcilePassRate | 41.7% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0283 |
| latency p50 / p95 (ms) | 20169 / 141390 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 80.0% | 0.0% | 33.3% | 0.0% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| creased | 2 | 6 | 0.0% | 50.0% | 0.0% | 50.0% | 50.0% | 50.0% |
| dot-decimal | 2 | 5 | 0.0% | 80.0% | 0.0% | 20.0% | 20.0% | 100.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 73.3% | 0.0% | 37.1% | 8.6% | 0.0% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 64.5% | 0.0% | 51.2% | 2.4% | 0.0% |
| medium | 4 | 33 | 0.0% | 74.2% | 6.1% | 30.3% | 18.2% | 0.0% |
| non-latin-script | 1 | 4 | 0.0% | 75.0% | 0.0% | 25.0% | 25.0% | 100.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| photo | 10 | 58 | 0.0% | 70.6% | 3.4% | 37.9% | 13.8% | 50.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 91.7% | 0.0% | 8.3% | 8.3% | 75.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 50.0% |
| store-sections | 3 | 12 | 0.0% | 66.7% | 0.0% | 33.3% | 33.3% | 33.3% |
| store-tax-letters | 1 | 11 | 0.0% | 95.2% | 18.2% | 9.1% | 0.0% | 0.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 40.0% | 0.0% | 60.0% | 60.0% | 0.0% |
| text-quality | 2 | 30 | 0.0% | 80.0% | 0.0% | 33.3% | 0.0% | 0.0% |
| thermal | 10 | 58 | 0.0% | 70.6% | 3.4% | 37.9% | 13.8% | 50.0% |
| transliterated-names | 1 | 5 | 0.0% | 22.2% | 0.0% | 80.0% | 60.0% | 0.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 80.0% | 0.0% | 33.3% | 0.0% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 74.4% | 2.8% | 37.5% | 5.6% | 0.0% |
| zero-price-line | 1 | 12 | 0.0% | 90.9% | 0.0% | 16.7% | 0.0% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 64.3% |
| quantity | 58.9% |
| unit | 85.7% |
| unitPriceCents | 33.9% |
| netTotalCents | 41.1% |
| grossPriceCents | 46.4% |
| discountCents | 91.1% |
| taxClass | 50.0% |
| taxRatePercent | 71.4% |
| ean | 0.0% |
| storeProductCode | 50.0% |
| storeSection | 0.0% |
| lineKind | 0.0% |
| storeName | 41.7% |
| storeAddress | 25.0% |
| transactionDate | 33.3% |
| currency | 100.0% |
| totalPaidCents | 100.0% |
| totalSavingsCents | 66.7% |
| basketDiscountCents | — |

## Oracles vs ground truth

Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.

|  | receiptExact | not exact |
| --- | --- | --- |
| reconcile ok | 0 | 5 |
| reconcile fails | 0 | 7 |

Flag precision 100.0%, flag recall 58.3%, over 12 scored receipt(s); 0 hard failure(s) excluded.

## Per receipt

| receipt | lines | matched | dropped | extra | exact | reconcile | hard failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| r-20c2 | 1 | 1 | 0 | 0 | no | ok | — |
| r-a9be | 18 | 10 | 8 | 0 | no | total, savings | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | ok | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 1 | 4 | 3 | no | total | — |
| r-517c | 23 | 10 | 13 | 1 | no | total | — |
| r-2387 | 12 | 10 | 2 | 0 | no | total, savings | — |
| r-2e06 | 5 | 2 | 3 | 3 | no | total | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 1 | no | ok | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | total | — |
| r-0c3e | 11 | 10 | 1 | 0 | no | total | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
- strategy `two-model-arbitrate second=openai-vision:gpt-4o-mini-2024-07-18`: fired on 12/12 receipt(s) and changed the scored answer on 9; 36 provider call(s) in total, 3.00 per receipt (24 beyond what a single-call run would have made).
- the two configs disagreed on 12/12 receipt(s) (100%), 112 disagreement(s) in total; only those receipts paid for a third call.
- the strategy's extra rounds were composed from `prompts/arbitrate.v1.md` (hash `445d28748dab`) on top of the extraction prompt above. The composed per-round prompt carries the model's own previous answer and is deliberately not hashed here — the template is the part under experimental control.
