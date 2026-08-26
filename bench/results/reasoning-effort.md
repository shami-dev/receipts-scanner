# Reasoning effort (Bench A)

`supportsReasoningEffort`/`supportsVerbosity` (`bench/src/adapters/openai-client.ts`) gate on
`gpt-5*`/`o[1-9]`, so every OpenAI reasoning-era model in the registry accepts the
`reasoningEffort` param. `REASONING_EFFORTS` (`bench/src/cli/run-args.ts`) originally allowed only
`none`/`low`/`medium`; `high` was added to it and to the three duplicated `reasoningEffort` literal
types (`manifest.ts`, `adapters/types.ts`, `adapters/openai-client.ts`) once these `high` runs were
requested — the OpenAI SDK already accepted the value (`ReasoningEffort` in
`openai/resources/shared.d.ts`), the bench just hadn't wired it in. Two models measured, four
single-repeat dev-split runs each, same config otherwise, differing only in `--reasoning-effort`.

## What was run

- `--split dev`, verbosity `low` (the bench's default; not varied here)
- `openai-vision:gpt-5.6-luna:raw` — needs `--allow-floating` (no dated snapshot; these numbers
  describe however OpenAI resolved the alias during this window and are **not guaranteed
  reproducible** on a later run). Date 2026-08-26, `15:59:11Z`-`16:40:34Z`.
- `openai-vision:gpt-5.4-mini-2026-03-17:raw` — a **pinned** snapshot, run without
  `--allow-floating`, so this one is reproducible. Date 2026-08-26, `16:19:30Z`-`16:54:32Z`.
- git: `26dd7672db13e09aca35823291da362952e30c03` (`none`/`low`/`medium` runs) and one commit ahead
  on the same branch, adding `high` support, for the `high` runs. corpus: `e117eb0ff6a8` throughout.
- 13 dev receipts per run, 12 extracted + 1 skipped (same input every run, on both models —
  `openai-vision` declines it regardless of reasoning effort or model), 0 hard failures
- run ids: `openai-vision__gpt-5.6-luna__raw__{none,low,medium,high}__low__dev__2026-08-26T*` and
  `openai-vision__gpt-5.4-mini-2026-03-17__raw__{none,low,medium,high}__low__dev__2026-08-26T*`
- full per-run reports live alongside this file, one per run id above

## `gpt-5.6-luna` (floating)

| metric | none | low | medium | high |
| --- | --- | --- | --- | --- |
| receiptExact | 0.0% | 0.0% | 0.0% | 0.0% |
| lineF1 | 86.8% | 90.8% | 92.4% | 91.9% |
| lineExact | 19.3% | 18.2% | 17.0% | 23.9% |
| droppedLineRate | 10.2% | 10.2% | 10.2% | 10.2% |
| extraLineRate | 17.0% | 8.0% | 4.5% | 5.7% |
| totalPaidExact | 83.3% | 83.3% | 83.3% | 83.3% |
| dateExact | 25.0% | 8.3% | 0.0% | 8.3% |
| storeMatch | 25.0% | 25.0% | 50.0% | 33.3% |
| reconcilePassRate | 58.3% | 66.7% | 83.3% | 83.3% |
| cost / receipt | $0.0063 | $0.0068 | $0.0083 | $0.0136 |
| latency p50 (ms) | 10844 | 16295 | 24662 | 61863 |
| latency p95 (ms) | 21111 | 30976 | 56702 | 121759 |

**`high` is not a further win over `medium` — it's a plateau (or slight regression) at over double
the latency.** `lineF1` actually dips 92.4%→91.9%, `extraLineRate` ticks back up 4.5%→5.7%, and
`reconcilePassRate` is flat at 83.3%. Meanwhile p50 latency jumps 24.7s→61.9s (2.5x, the single
largest step in the whole sweep) and cost/receipt rises 64%. `dateExact`/`storeMatch` are still
1-receipt-per-step noise at this n.

## `gpt-5.4-mini-2026-03-17` (pinned)

| metric | none | low | medium | high |
| --- | --- | --- | --- | --- |
| receiptExact | 0.0% | 8.3% | 0.0% | 0.0% |
| lineF1 | 94.4% | 96.6% | 98.9% | 98.9% |
| lineExact | 47.7% | 46.6% | 40.9% | 40.9% |
| droppedLineRate | 4.5% | 4.5% | 1.1% | 1.1% |
| extraLineRate | 6.8% | 2.3% | 1.1% | 1.1% |
| totalPaidExact | 91.7% | 91.7% | 100.0% | 100.0% |
| dateExact | 58.3% | 50.0% | 41.7% | 25.0% |
| storeMatch | 58.3% | 58.3% | 66.7% | 66.7% |
| reconcilePassRate | 91.7% | 83.3% | 100.0% | 100.0% |
| cost / receipt | $0.0193 | $0.0203 | $0.0264 | $0.0370 |
| latency p50 (ms) | 7905 | 13415 | 28117 | 41516 |
| latency p95 (ms) | 19360 | 28014 | 74590 | 127106 |

**`high` is byte-for-byte flat against `medium` on every line/reconciliation metric** — `lineF1`,
`lineExact`, `droppedLineRate`, `extraLineRate`, `totalPaidExact`, `storeMatch` and
`reconcilePassRate` are all identical at `medium` and `high`. The only rows that move are `cost`
(+40%) and latency (p50 +48%, p95 +70%), plus `dateExact`, which keeps falling
(58.3%→50.0%→41.7%→25.0% across all four levels) — the one metric that gets monotonically *worse*
with more reasoning, on a small-n row (3 of 12 correct at `high`).

## Cross-model read

- **`medium` is the practical ceiling for both models on this corpus — `high` buys nothing on
  accuracy and costs meaningfully more.** `gpt-5.4-mini` plateaus exactly; `luna` plateaus and
  arguably regresses slightly. Neither model's per-line accuracy improves from `medium` to `high`.
- **Latency is the clearest signal in the whole sweep.** Both models' p50 roughly doubles or more
  at each step (`luna`: 10.8s→16.3s→24.7s→61.9s; `gpt-5.4-mini`: 7.9s→13.4s→28.1s→41.5s), and
  `luna`'s `medium`→`high` jump is the steepest single step either model has.
- **`gpt-5.4-mini` starts from and stays at a much higher baseline than `luna`** at every effort
  level (94.4% vs 86.8% `lineF1` at `none`, 98.9% vs 91.9% at `high`), and the plateau-at-`medium`
  shape replicates on a second, independently priced and independently pinned model — not an
  artifact of one floating alias.
- **Only `gpt-5.4-mini` is pinned**, so it is the one of these two sweeps a future run can actually
  reproduce byte-for-byte; the `luna` numbers are a snapshot, not a baseline.

## Caveats

- **One run per level per model, no `--repeat`.** `repair-strategies.md` measured a third model's
  (`gpt-4o-2024-11-20`) run-to-run spread at temperature-uncontrolled defaults as 3.4 pt `lineF1` /
  16.7 pt `reconcilePassRate` on this corpus. The `none`→`medium` `lineF1` moves in both sweeps
  exceed that spread; the `medium`→`high` moves (flat or -0.5 pt) are well inside it, so "plateau"
  is the safe read there rather than "proven equal." The smaller-magnitude rows (`dateExact`,
  `storeMatch`) are noise at this n regardless of direction.
- **`luna` is a floating alias**; re-running its exact command later may hit a different model
  version entirely. `gpt-5.4-mini-2026-03-17` does not have this problem.
- **n=12 scored receipts per run** (1 of 13 dev receipts skipped every time, both models, all four
  levels). Same small-corpus caveat as every other file in this directory: a two-point gap is not a
  result.
- `routing.json` was not re-derived from these runs — reasoning effort is a call-time param, not a
  routing candidate in its current form.
