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

_Pending — the runs have not been made yet._

## Results

_Pending._
