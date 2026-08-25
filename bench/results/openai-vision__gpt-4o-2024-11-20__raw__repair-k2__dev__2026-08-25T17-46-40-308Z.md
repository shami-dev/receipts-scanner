# Bench A — openai-vision:gpt-4o-2024-11-20:raw+reconcile-repair

- config: `openai-vision:gpt-4o-2024-11-20:raw+reconcile-repair`
- model: `gpt-4o-2024-11-20`
- adapter version: `v1`
- prompt: `c94cac838173`
- prep: `raw`
- split: `dev` x1
- git: `6cd2adc0acc2c8a34434b742ddd1d23d5769e681`
- corpus: `e117eb0ff6a8`
- generated: 2026-08-25T17:50:21.279Z

## Headline

| metric | value |
| --- | --- |
| receipts | 12 |
| gold lines | 88 |
| receiptExact | 0.0% |
| lineF1 | 73.2% |
| lineExact | 0.0% |
| droppedLineRate | 36.4% |
| extraLineRate | 10.2% |
| totalPaidExact | 91.7% |
| dateExact | 33.3% |
| storeMatch | 50.0% |
| reconcilePassRate | 41.7% |
| hardFailureRate | 0.0% |
| cost / receipt | $0.0193 |
| latency p50 / p95 (ms) | 10736 / 37492 |

## Per stratum

A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.

| stratum | receipts | lines | receiptExact | lineF1 | lineExact | dropped | extra | reconcile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-share | 2 | 30 | 0.0% | 63.8% | 0.0% | 50.0% | 6.7% | 0.0% |
| cash-payment | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| creased | 2 | 6 | 0.0% | 54.5% | 0.0% | 50.0% | 33.3% | 100.0% |
| dot-decimal | 2 | 5 | 0.0% | 88.9% | 0.0% | 20.0% | 0.0% | 50.0% |
| foreign-language-names | 1 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| has-discounts | 3 | 35 | 0.0% | 60.7% | 0.0% | 51.4% | 11.4% | 33.3% |
| has-ean | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| long | 2 | 41 | 0.0% | 64.6% | 0.0% | 48.8% | 7.3% | 0.0% |
| medium | 4 | 33 | 0.0% | 72.1% | 0.0% | 33.3% | 18.2% | 50.0% |
| non-latin-script | 1 | 4 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |
| non-pantry | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| numeric-tax-class | 2 | 5 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 50.0% |
| photo | 10 | 58 | 0.0% | 77.4% | 0.0% | 29.3% | 12.1% | 50.0% |
| quantity-prefix-line | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| service-receipt | 1 | 1 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| short | 4 | 12 | 0.0% | 95.7% | 0.0% | 8.3% | 0.0% | 25.0% |
| single-item | 2 | 2 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| store-product-codes | 2 | 4 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 50.0% |
| store-sections | 3 | 12 | 0.0% | 72.7% | 0.0% | 33.3% | 16.7% | 33.3% |
| store-tax-letters | 1 | 11 | 0.0% | 95.2% | 0.0% | 9.1% | 0.0% | 0.0% |
| struck-through-price | 1 | 3 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| tax-code-prefix | 1 | 5 | 0.0% | 44.4% | 0.0% | 60.0% | 40.0% | 100.0% |
| text-quality | 2 | 30 | 0.0% | 63.8% | 0.0% | 50.0% | 6.7% | 0.0% |
| thermal | 10 | 58 | 0.0% | 77.4% | 0.0% | 29.3% | 12.1% | 50.0% |
| transliterated-names | 1 | 5 | 0.0% | 20.0% | 0.0% | 80.0% | 80.0% | 100.0% |
| two-discount-tiers | 2 | 30 | 0.0% | 63.8% | 0.0% | 50.0% | 6.7% | 0.0% |
| weighed-items | 6 | 72 | 0.0% | 73.8% | 0.0% | 37.5% | 6.9% | 16.7% |
| zero-price-line | 1 | 12 | 0.0% | 85.7% | 0.0% | 25.0% | 0.0% | 0.0% |

## Per field

Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.

| field | accuracy |
| --- | --- |
| rawName | 64.3% |
| quantity | 48.2% |
| unit | 76.8% |
| unitPriceCents | 23.2% |
| netTotalCents | 30.4% |
| grossPriceCents | 35.7% |
| discountCents | 91.1% |
| taxClass | 50.0% |
| taxRatePercent | 69.6% |
| ean | 0.0% |
| storeProductCode | 50.0% |
| storeSection | 0.0% |
| lineKind | 0.0% |
| storeName | 50.0% |
| storeAddress | 33.3% |
| transactionDate | 33.3% |
| currency | 100.0% |
| totalPaidCents | 91.7% |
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
| r-a9be | 18 | 6 | 12 | 2 | no | total, savings | — |
| r-39e1 | 3 | 3 | 0 | 0 | no | total | — |
| r-0cc8 | 2 | 2 | 0 | 0 | no | ok | — |
| r-5a38 | 5 | 1 | 4 | 4 | no | ok | — |
| r-517c | 23 | 15 | 8 | 1 | no | total | — |
| r-2387 | 12 | 9 | 3 | 0 | no | total, savings | — |
| r-2e06 | 5 | 2 | 3 | 2 | no | ok | — |
| r-2258 | 1 | 1 | 0 | 0 | no | ok | — |
| r-2aab | 4 | 3 | 1 | 0 | no | total | — |
| r-30f3 | 3 | 3 | 0 | 0 | no | total | — |
| r-0c3e | 11 | 10 | 1 | 0 | no | total | — |

## Caveats

- 12 receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 1 receipt(s) skipped (config could not accept the prepared input for this run).
- strategy `reconcile-repair maxRounds=2`: fired on 7/12 receipt(s) and changed the scored answer on 0; 19 provider call(s) in total, 1.58 per receipt (7 beyond what a single-call run would have made).
- oracle failures across the run: 9 before repair, 9 after; 0/7 receipt(s) that failed a check ended up passing all of them.
- **A repaired receipt that passes its oracles is not a correct receipt.** The oracles check the transcription against itself, and a model can satisfy the total check by inventing a line as easily as by finding the one it missed. Read `reconcilePassRate` here as the thing the strategy optimizes, and the gold-scored metrics — `lineF1`, `droppedLineRate`, `extraLineRate` — as whether that optimization found anything real.
- the strategy's extra rounds were composed from `prompts/repair.v1.md` (hash `7a2a3dd4a1f8`) on top of the extraction prompt above. The composed per-round prompt carries the model's own previous answer and is deliberately not hashed here — the template is the part under experimental control.
