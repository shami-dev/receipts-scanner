# Bench A head-to-head — openai-vision:gpt-4o-2024-11-20:raw vs azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw

- A: `openai-vision:gpt-4o-2024-11-20:raw`
- B: `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw`
- metric: `receiptExact`
- split: `dev`
- paired receipts: **12**
- bootstrap: 10000 resamples, seed 20260825 (deterministic — rerunning this comparison reproduces this file exactly)
- generated: 2026-08-25T13:46:12.003Z

## Result

| | A | B | B − A |
| --- | --- | --- | --- |
| mean | 0.0% | 8.3% | +8.3 pt |

95% bootstrap CI on the paired difference: **[+0.0 pt, +25.0 pt]**.

The interval straddles zero — at n = 12 this corpus **cannot** resolve which config is better. Do not headline this as a win for either side.

Win/loss/tie (B vs A, per receipt): **1** / **0** / **11**.

## Per receipt

| receipt | A | B | Δ |
| --- | --- | --- | --- |
| r-20c2 | 0 | 0 | +0 |
| r-a9be | 0 | 0 | +0 |
| r-39e1 | 0 | 0 | +0 |
| r-0cc8 | 0 | 0 | +0 |
| r-5a38 | 0 | 1 | +1 |
| r-517c | 0 | 0 | +0 |
| r-2387 | 0 | 0 | +0 |
| r-2e06 | 0 | 0 | +0 |
| r-2258 | 0 | 0 | +0 |
| r-2aab | 0 | 0 | +0 |
| r-30f3 | 0 | 0 | +0 |
| r-0c3e | 0 | 0 | +0 |

## Caveats

- Only receipts both configs scored are paired; a receipt one side skipped is excluded from both, not counted as a loss.
- A paired bootstrap at n < ~20 separates clearly-better from clearly-worse; it does not resolve a small gap. See the interval above before reading the mean as a ranking.
- Ids are hashed; no item text, address or capture date appears here by construction.
- 12 receipt(s) scored for A, 13 for B, but only 12 were scored on both sides and are paired below.
