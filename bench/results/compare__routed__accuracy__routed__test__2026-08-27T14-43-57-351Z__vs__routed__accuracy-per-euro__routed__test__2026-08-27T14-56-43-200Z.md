# Bench A head-to-head — routed:accuracy:routed vs routed:accuracy-per-euro:routed

- A: `routed:accuracy:routed`
- B: `routed:accuracy-per-euro:routed`
- metric: `lineF1`
- split: `test`
- paired receipts: **26**
- repeats per side: A 3× · B 3× (paired on each run's per-receipt mean across its repeats)
- bootstrap: 10000 resamples, seed 20260825 (deterministic — rerunning this comparison reproduces this file exactly)
- generated: 2026-08-27T15:10:32.737Z

## Result

| | A | B | B − A |
| --- | --- | --- | --- |
| mean | 96.2% | 95.1% | -1.2 pt |

95% bootstrap CI on the paired difference: **[-3.8 pt, +1.5 pt]**.

The interval straddles zero — at n = 26 this corpus **cannot** resolve which config is better. Do not headline this as a win for either side.

Win/loss/tie (B vs A, per receipt): **3** / **6** / **17**.

## Per receipt

| receipt | A | B | Δ |
| --- | --- | --- | --- |
| r-942c | 0.500 | 0.667 | +0.167 |
| r-e788 | 1 | 0.970 | -0.030 |
| r-a929 | 1 | 0.952 | -0.048 |
| r-a403 | 1 | 1 | +0 |
| r-b989 | 1 | 1 | +0 |
| r-9eb5 | 1 | 1 | +0 |
| r-e7df | 1 | 1 | +0 |
| r-e882 | 1 | 1 | +0 |
| r-be6c | 1 | 1 | +0 |
| r-9988 | 1 | 1 | +0 |
| r-6307 | 1 | 1 | +0 |
| r-f8e1 | 1 | 1 | +0 |
| r-81e7 | 1 | 1 | +0 |
| r-a0b5 | 0.833 | 0.878 | +0.045 |
| r-daa5 | 1 | 0.808 | -0.192 |
| r-4d2e | 1 | 0.905 | -0.095 |
| r-5ebf | 1 | 0.877 | -0.123 |
| r-a885 | 1 | 1 | +0 |
| r-64dd | 0.800 | 0.667 | -0.133 |
| r-971b | 1 | 1 | +0 |
| r-c681 | 1 | 1 | +0 |
| r-c9a7 | 0.889 | 1 | +0.111 |
| r-7e88 | 1 | 1 | +0 |
| r-8b43 | 1 | 1 | +0 |
| r-cdd4 | 1 | 1 | +0 |
| r-675e | 1 | 1 | +0 |

## Caveats

- Only receipts both configs scored are paired; a receipt one side skipped is excluded from both, not counted as a loss.
- A paired bootstrap at n < ~20 separates clearly-better from clearly-worse; it does not resolve a small gap. See the interval above before reading the mean as a ranking.
- Ids are hashed; no item text, address or capture date appears here by construction.
