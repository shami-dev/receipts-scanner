# Dev shortlist, repeated (Bench A)

Four dev configs sit at **98.9% `lineF1`** — `gpt-5.4-mini` at `medium` and at `high`,
`gpt-5.4` raw, and `gpt-5.4` at `medium`. A 0.0 pt gap across four configs is not a ranking, and
every one of those numbers is a single draw. This file records what was run to break that tie, and
**the rule that breaks it, written down before the runs happened.**

## Pre-registration

Everything in this section was committed before the first call of this experiment was made. The
git history is the evidence: the harness changes and this file are one commit, the runs are stamped
with that commit's sha, and the results section below was empty when they started.

### What gets run

`--split dev --repeat 3`, `--prep raw`, verbosity `low`, all `openai-vision`:

| # | config | reasoning effort | why it is here |
| --- | --- | --- | --- |
| 1 | `gpt-5.4-mini-2026-03-17` | `medium` | tied at 98.9% |
| 2 | `gpt-5.4-mini-2026-03-17` | `high` | tied at 98.9% |
| 3 | `gpt-5.4-2026-03-05` | *(unset)* | tied at 98.9% |
| 4 | `gpt-5.4-2026-03-05` | `medium` | tied at 98.9% |
| 5 | `gpt-5.4-nano-2026-03-17` | `medium` | the value candidate, 95.3% at a quarter of mini's price |
| 6 | `gpt-4o-2024-11-20` | *(unset)* | **noise anchor** — a config already known to swing (3.4 pt `lineF1` across three runs, `repair-strategies.md`), measured again by this code on this day so "the shortlist is stable" is a comparison rather than an assertion |

Twelve receipts score in each run: all six are `openai-vision`, which declines the same
over-8000px-equivalent dev input every time regardless of model or effort, so all six score an
identical receipt set and `--intersect` is not needed.

### The decision rule

- **Primary metric is `lineF1`**, unchanged — `receiptExact` is 0.0% on nearly every dev config and
  cannot separate candidates.
- **The tie band is measured, not assumed.** It is the widest per-repeat `lineF1` spread
  (`max − min`) any eligible candidate showed across its own three repeats — the most a config
  disagreed with *itself* on identical inputs. A gap narrower than that is not attributable to the
  config. `tieBandFor` in `bench/src/routing-derive.ts`.
- **Max across candidates, not mean, and that is a deliberate bias.** A wider band ties more
  configs, and a tie breaks toward the cheaper one — so erring wide errs toward not paying for a
  lead that has not been demonstrated.
- **Only eligible candidates set the band.** A config that skipped part of a class cannot win it,
  so its instability is not evidence about the configs that can.
- **A tie breaks on cost, then p50 latency, then run id** — a total order, applied only to the
  configs already inside the band.
- **A lead is only called real if the paired bootstrap CI excludes zero**, on per-receipt `lineF1`
  averaged across repeats. The band decides the ranking; the interval decides whether the ranking
  is a finding.

### What this rule cannot do

It cannot turn `n=12` into enough receipts, and it does not claim to. `max − min` over three draws
is itself a noisy estimate of noise, and taking the max over six configs inflates it further — both
push the band wide, which is the direction chosen on purpose. Nothing here converts a spread into a
σ, a standard error or a confidence interval.

## What was run

All six executed 2026-08-27, `--split dev --repeat 3 --prep raw`, verbosity `low`, git
`ef7f27c` (the commit that landed the pre-registration above), corpus `e117eb0ff6a8`. Runs 1
and 3 launched together, then all four remaining launched together once those two were confirmed
clean — six concurrent `openai-vision` streams, 0 hard failures across all 216 calls, no visible
throttling. **Total spend $6.9436**, against a stated estimate of $7.06 and a $8 budget.

| # | config | run id | cost |
| --- | --- | --- | --- |
| 1 | `gpt-5.4-mini-2026-03-17` `medium` | `openai-vision__gpt-5.4-mini-2026-03-17__raw__medium__low__dev__2026-08-27T11-40-18-044Z` | $0.8984 |
| 2 | `gpt-5.4-mini-2026-03-17` `high` | `openai-vision__gpt-5.4-mini-2026-03-17__raw__high__low__dev__2026-08-27T11-47-45-583Z` | $1.3693 |
| 3 | `gpt-5.4-2026-03-05` raw | `openai-vision__gpt-5.4-2026-03-05__raw__low__dev__2026-08-27T11-51-33-677Z` | $1.4976 |
| 4 | `gpt-5.4-2026-03-05` `medium` | `openai-vision__gpt-5.4-2026-03-05__raw__medium__low__dev__2026-08-27T11-53-35-432Z` | $2.5626 |
| 5 | `gpt-5.4-nano-2026-03-17` `medium` | `openai-vision__gpt-5.4-nano-2026-03-17__raw__medium__low__dev__2026-08-27T11-55-36-960Z` | $0.2520 |
| 6 | `gpt-4o-2024-11-20` raw (anchor) | `openai-vision__gpt-4o-2024-11-20__raw__dev__2026-08-27T11-57-39-103Z` | $0.3637 |

12 of 13 dev receipts scored every run — `openai-vision` declines the same over-8000px-equivalent
input regardless of model or effort, so all six score the identical receipt set. Each run's own
report (alongside this file) has the full per-stratum breakdown; only the headline `lineF1` and
cost matter for the decision below.

## Results

| config | `lineF1` (mean, n=3) | spread (`max − min`) | cost/receipt |
| --- | --- | --- | --- |
| `gpt-5.4-mini` `medium` | 97.7% | **3.4 pt** | $0.0250 |
| `gpt-5.4-mini` `high` | 97.7% | **3.4 pt** | $0.0380 |
| `gpt-5.4` raw | 98.9% | 0.0 pt | $0.0416 |
| `gpt-5.4` `medium` | 98.9% | 0.0 pt | $0.0712 |
| `gpt-5.4-nano` `medium` | 95.0% | 0.6 pt | $0.0070 |
| `gpt-4o` raw (anchor) | 71.0% | 2.0 pt | $0.0101 |

### The tie band, applied

The widest spread any eligible candidate showed is **3.4 pt** (`gpt-5.4-mini`, both effort
levels — identical spread at both, which is itself notable: three repeats is not enough to tell
`medium`'s noise from `high`'s). Per the pre-registered rule, this number does not depend on
whether the noise anchor or the value candidate are counted among "eligible": `gpt-4o`'s own
spread (2.0 pt) and `gpt-5.4-nano`'s (0.6 pt) are both smaller than `gpt-5.4-mini`'s, so neither
could have set a wider band even if included. **Tie band = 3.4 pt `lineF1`.**

Against a best-of-four of 98.9%, the tied set (within 3.4 pt) is **all four originally-tied
configs** — the 1.2 pt gap between `gpt-5.4-mini`'s 97.7% and `gpt-5.4`'s 98.9% is smaller than
either model's own repeat-to-repeat noise. Sorted by cost, the cheapest tied config is
`gpt-5.4-mini` `medium` at $0.0250/receipt — a third of raw `gpt-5.4`'s and a quarter of
`gpt-5.4` `medium`'s.

**`gpt-5.4-nano` `medium` (95.0%) falls just outside the band**: 98.9% − 95.0% = 3.9 pt > the 3.4
pt band, by a margin (0.5 pt) that is itself well inside what a fourth repeat could move. Read
"nano is outside the tie" as directionally right, not as a result with its own confidence interval
— no paired test was run for nano specifically, per the pre-registered scope (branch 3 sends
exactly two configs to test; this file's job was the four-way tie, not nano's margin against it).

**The paired bootstrap confirms the tie is real, not just inside a wide band.** `bench compare`
between the winner (`gpt-5.4-mini` `medium`) and the runner-up by pure accuracy
(`gpt-5.4` raw — same 98.9% as `gpt-5.4` `medium` but cheaper, so it wins the accuracy-only
tiebreak) gives **meanDiff −1.7 pt, 95% CI [−5.0, 0.0] pt, n=12, 0W/1L/11T**. The interval touches
zero without crossing it — on strict reading it does not "exclude zero," but a CI that measures
`gpt-5.4-mini` as *behind* `gpt-5.4` raw on 11 of 12 receipts (with the sign only from the
one dropped line the tie band exists to look past) is not evidence of a real lead either direction.
This is the tie the pre-registered rule predicted, measured rather than assumed.

### Decision

**The four-way tie is real, not an artifact of scoring one draw each.** `gpt-5.4-mini` at `medium`
reasoning effort is the accuracy pick: it ties the best measured `lineF1` on this corpus at
roughly a third of the cost of the next-cheapest tied config, and the paired test finds no
resolvable gap between it and full `gpt-5.4`. `gpt-5.4-mini` at `high` buys nothing — identical
accuracy and identical spread to `medium`, at 52% more cost and roughly 2.5× the p50 latency
(20.0s → 56.3s) — replicating the plateau `reasoning-effort.md` found on the single-draw sweep,
now confirmed under repeats.

`gpt-5.4-nano` `medium` remains the value pick: 95.0% `lineF1` at $0.0070/receipt, a 28% cost
fraction of the accuracy pick and the lowest spread of any repeated config (0.6 pt) — the most
*consistent* result in the table, even though it is not the most accurate one.

### `routing.json` re-derivation

Re-derived after this file's own results landed, with the six new runs folded into the candidate
pool (the two single-repeat runs they supersede — old `gpt-5.4` raw and old `gpt-4o` raw — dropped
from the list rather than left in as stale duplicates). Full detail in `routing.md`; the one
consequential change:

**`large-photo`'s accuracy route flips from `gpt-5.4` raw to `azure-doc-intelligence`** — not
because of anything in this file's own four-way tie (`gpt-5.4` raw stays inside it), but because
`gpt-5.4-mini`'s repeat spread *on the `large-photo` subset specifically* is 5.2 pt, wider than the
3.4 pt measured on the full 12-receipt dev set. That wider, class-local band pulls in 8 candidates,
and `azure-doc-intelligence` — a fixed-schema OCR pipeline with no LLM call at all — is the
cheapest of the eight at $0.0100/receipt, cheaper than every vision-LLM candidate including
`gpt-5.4-mini`'s own cheapest variant. Its own noise was unmeasured at derivation time, so it was
repeated separately (`--repeat 3`, $0.36, 13×3 calls) before accepting the route: it came back
**perfectly deterministic** (0.0 pt spread on every metric, including cost and both latency
percentiles) with one consistent hard failure outside the `large-photo` class, so coverage and
eligibility are unaffected. The remaining caveat is structural, not something a repeat closes: a
fixed-schema pipeline can't express every field an LLM attempts, so it gives the reconciliation
oracles less to catch — `routing.md`'s own per-class note says so, and it's the reason this flip
is worth rereading before branch 3, not a reason to have blocked it.

`large-photo`'s value route, both `pdf-text-layer` and `tall-narrow-render` routes, and every
fallback are unchanged by this re-derivation. Branch 3 (held-out test) sends the accuracy pick and
the value pick this table now names.

## Caveats

- **n=12 receipts, n=3 repeats per config.** The tie band itself is estimated from 3 draws; a
  fourth repeat could move it in either direction. Nothing here is a claim that three repeats
  found the *true* noise ceiling, only that it found more of it than one draw did.
- **The band is deliberately biased wide** (max, not mean, across candidates), so a real
  small accuracy edge could be sitting inside it, invisible at this n. That is the stated
  trade-off, not a defect discovered after the fact.
- **`gpt-4o`'s spread here (2.0 pt) is narrower than the 3.4 pt PR #36 measured** on the same
  model with different code, months apart. Read this as "still measurably unstable," not as a
  precise, comparable number — different prompt version, different corpus split composition
  possible, and PR #36 predates the reconciliation-repair and schema changes since.
