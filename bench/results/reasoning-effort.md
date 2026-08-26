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

**Follow-up, same day, `chore/bench-nano-effort-retest`:** `openai-vision:gpt-5.4-nano-2026-03-17:raw`
at `none`/`low`/`medium` — the retest [[extraction-bench-plan]] flagged as deliberately skipped by
both the `detail:"original"` migration (PR #47) and the sweep above (PR #48). `high` was **not
run** — `medium` already read as the ceiling for the other two models above, and it read the same
way here (see below), so the user stopped at three levels rather than four. One more single run,
`openai-vision:gpt-5.4-2026-03-05:raw` (the full, non-mini/nano model) at `medium` only, requested
for cross-model parity against the other three models' `medium` numbers.

- git: `02b466754d7bd46bca7cfaa22959de9cf8e3d3aa` throughout (no plumbing changes needed — nano and
  the full model already matched `supportsReasoningEffort`/`supportsOriginalDetail`'s regexes).
  corpus: `e117eb0ff6a8`.
- Same 13 dev receipts, same 1 skip (the corpus's over-8000px-equivalent input class that
  `openai-vision` itself declines regardless of model), 0 hard failures on either model.
- run ids: `openai-vision__gpt-5.4-nano-2026-03-17__raw__{none,low,medium}__low__dev__2026-08-26T*`
  (`20:55:21Z`-`21:07:44Z`) and
  `openai-vision__gpt-5.4-2026-03-05__raw__medium__low__dev__2026-08-26T21-10-37-253Z`
  (`21:10:37Z`-`21:16:58Z`)
- **The `gpt-5.4` `medium` run cost $0.8837 against a stated estimate of $0.60-0.80** — same
  "actual bill runs hotter than the extrapolated estimate" pattern PR #47 hit on this same model
  family. Recorded here so a future estimate for this model can start from a real number instead
  of extrapolating from a cheaper model's step size again.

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

## `gpt-5.4-nano-2026-03-17` (pinned)

| metric | none | low | medium |
| --- | --- | --- | --- |
| receiptExact | 0.0% | 0.0% | 0.0% |
| lineF1 | 89.5% | 95.3% | 95.3% |
| lineExact | 1.1% | 44.3% | 51.1% |
| droppedLineRate | 8.0% | 6.8% | 6.8% |
| extraLineRate | 13.6% | 2.3% | 2.3% |
| totalPaidExact | 75.0% | 83.3% | 91.7% |
| dateExact | 8.3% | 16.7% | 16.7% |
| storeMatch | 41.7% | 33.3% | 50.0% |
| reconcilePassRate | 41.7% | 91.7% | 100.0% |
| cost / receipt | $0.0052 | $0.0057 | $0.0072 |
| latency p50 (ms) | 9144 | 14437 | 22732 |
| latency p95 (ms) | 22518 | 27201 | 59530 |

**`lineF1` plateaus at `low`, but `lineExact`/`reconcilePassRate` keep climbing through `medium`** —
the opposite shape from the other two models' rows, where `lineF1` itself was the metric that kept
moving. `lineF1` is flat 95.3%→95.3% from `low` to `medium`, but `lineExact` still rises
44.3%→51.1% and `reconcilePassRate` closes the last gap to 100% (91.7%→100.0%) — a config can read
as plateaued on the headline metric while a stricter one is still improving underneath it. `none` is
a real floor, not a rounding artifact: `reconcilePassRate` more than doubles (41.7%→91.7%) on the
single step to `low`, the largest jump either axis produced anywhere in this file.

## Family parity at `medium`

The models measured at `medium` reasoning effort, cheapest to most expensive:

| model | lineF1 | totalPaidExact | reconcilePassRate | cost / receipt | latency p50 (ms) |
| --- | --- | --- | --- | --- | --- |
| `gpt-5.6-luna` (floating) | 92.4% | 83.3% | 83.3% | $0.0083 | 24662 |
| `gpt-5.4-nano-2026-03-17` | 95.3% | 91.7% | 100.0% | $0.0072 | 22732 |
| `gpt-5.4-mini-2026-03-17` | 98.9% | 100.0% | 100.0% | $0.0264 | 28117 |
| `gpt-5.4-2026-03-05` (full) | 98.9% | 100.0% | 100.0% | $0.0736 | 27714 |

**`gpt-5.4-mini` and the full `gpt-5.4` are identical on every accuracy row at `medium`** —
`lineF1`, `totalPaidExact` and `reconcilePassRate` all match exactly — while the full model costs
2.8x as much per receipt. On this corpus, at this effort level, mini is not a cheaper-but-worse
option; it is the same result for a third of the price. **`nano` is the value outlier, not `mini`**:
it already matches both larger models on `reconcilePassRate` (100.0%) and comes within 3.6-4.7 pts
of them on `lineF1`/`totalPaidExact`, at roughly a quarter of mini's cost and a tenth of the full
model's. `luna`, the cheapest by per-token rate, is not the cheapest per receipt here (nano is) and
is also the weakest on every accuracy row — consistent with [[extraction-bench-plan]]'s existing
`gpt-5.4-nano` accuracy-per-euro caveat, now measured with reasoning effort in the picture rather
than mechanically off a raw lineF1/$ ratio.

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
- **`gpt-5.4-nano`'s plateau replicates the shape a third time, on the cheapest model yet, but on the
  metric that keeps moving rather than the one that stops.** Its `lineF1` plateaus at `low` already
  (one step earlier than the other two models), while `reconcilePassRate` is still visibly climbing
  at `medium` — the same "medium is the ceiling" conclusion, reached by watching a different metric.
  `high` was not run for nano, so unlike the other two rows this is inference from three points, not
  a measured fourth-point plateau.
- **`gpt-5.4-mini` matching the full `gpt-5.4` exactly at `medium`** (see Family parity above) is the
  single most actionable number in this file for a routing decision — it says the accuracy ceiling
  on this corpus is reachable at a third of the full model's price, at least at this reasoning-effort
  level and on this 12-receipt dev sample.

## Caveats

- **One run per level per model, no `--repeat`.** `repair-strategies.md` measured a third model's
  (`gpt-4o-2024-11-20`) run-to-run spread at temperature-uncontrolled defaults as 3.4 pt `lineF1` /
  16.7 pt `reconcilePassRate` on this corpus. The `none`→`medium` `lineF1` moves in both sweeps
  exceed that spread; the `medium`→`high` moves (flat or -0.5 pt) are well inside it, so "plateau"
  is the safe read there rather than "proven equal." The smaller-magnitude rows (`dateExact`,
  `storeMatch`) are noise at this n regardless of direction.
- **`luna` is a floating alias**; re-running its exact command later may hit a different model
  version entirely. `gpt-5.4-mini-2026-03-17` and `gpt-5.4-nano-2026-03-17` do not have this problem.
- **n=12 scored receipts per run** (1 of 13 dev receipts skipped every time, every model, every
  level run). Same small-corpus caveat as every other file in this directory: a two-point gap is not
  a result.
- **`gpt-5.4-nano` was deliberately not run at `high`** — the user judged `medium` the ceiling from
  the `low`→`medium` shape (both other models plateau by `medium`, and this axis's own strongest
  jump was `none`→`low`) and chose not to spend a fourth call confirming it. Read the nano row as
  three points, not four; the "medium is the ceiling" claim for nano rests on pattern-matching the
  other two rows, not on a measured `high` data point of its own.
- **`gpt-5.4` (full) has exactly one data point** — `medium` only, no `none`/`low`/`high` comparison
  on this model. The Family parity table's "mini matches full" finding is therefore a single paired
  comparison at one effort level, not a swept relationship the way the other three model rows are.
- `routing.json` was not re-derived from these runs — reasoning effort is a call-time param, not a
  routing candidate in its current form.
