# Held-out test (Bench A)

Every number in `bench/results/` so far comes from the 13-receipt dev split — the same receipts that
chose the preps, the models, the reasoning efforts and, through `bench derive-routing`, the routes
themselves. This file spends the 26-receipt held-out split once, on the two configs the whole
programme was built to produce, and records **the rule for reading the result, written down before
the runs happened.**

## Pre-registration

Everything in this section was committed before the first call of this experiment was made. The git
history is the evidence: this file and its rule are one commit, the runs are stamped with that
commit's sha, and the results section below was empty when they started.

### What gets run

Two configs, `--split test --repeat 3`, and nothing else — ever, regardless of what they return:

| # | config | what it is |
| --- | --- | --- |
| 1 | `routed:accuracy` | the frozen table's best-accuracy route per input class |
| 2 | `routed:accuracy-per-euro` | the frozen table's best-`lineF1`-per-dollar route per input class |

Not two flat configs. The deployable artifact is the *table*, not any single tool in it: a flat
config would apply one class's winner to receipts of other classes the table says another tool wins,
and would score something nobody intends to ship. `README.md`'s Routing section has named
`--config routed:accuracy --split test` as this step's command since the routing work landed.

### The table being tested

Routing table `7d19bed24f7a` (v2), derived on dev against corpus `e117eb0ff6a8` — unchanged and
re-verified against the current corpus before this run, so the freeze holds.

| input class | test receipts | `accuracy` route | `accuracy-per-euro` route |
| --- | --- | --- | --- |
| `pdf-text-layer` | 3 | `pdf-text:gpt-4o-mini-2024-07-18:raw` | `pdf-text:gpt-4o-mini-2024-07-18:raw` |
| `tall-narrow-render` | 3 | `local-ocr:gpt-4o-mini-2024-07-18:raw` | `local-ocr:gpt-4o-mini-2024-07-18:raw` |
| `large-photo` | 20 | `azure-doc-intelligence:prebuilt-receipt@2024-11-30:raw` | `openai-vision:gpt-5.4-nano-2026-03-17:raw` |

The class counts are measured, not assumed: all 26 test receipts were classified from their own
pixels before the run, free of charge, and the two empty classes (`small-image`,
`pdf-no-text-layer`) mean the table's fallback never fires here. Preflight also confirmed every
target adapter is registered, credentialed and version-pinned, so neither objective can silently
skip a whole class.

**The two objectives differ on exactly one class**, `large-photo` — but it is 20 of the 26 test
receipts, so the comparison below is effectively azure against nano with six shared receipts
attached.

### What dev says to expect

Per-class dev `lineF1`, weighted by the test class counts above:

| objective | expectation | arithmetic |
| --- | --- | --- |
| `routed:accuracy` | **96.2%** | (3×100.0 + 3×100.0 + 20×95.0) / 26 |
| `routed:accuracy-per-euro` | **89.4%** | (3×100.0 + 3×100.0 + 20×86.2) / 26 |

This is an expectation, not a prediction with an interval, and the weighting is an approximation:
`lineF1` is micro-averaged over *lines*, and weighting by receipts treats every receipt as holding
the same number of them. It is here to be compared against, not to be defended.

### The decision rule

- **Primary metric is `lineF1`**, unchanged from dev — `receiptExact` is near-zero on nearly every
  config and cannot separate anything.
- **Each objective reports mean over 3 repeats plus spread (`max − min`)**, a range and not a σ, an
  SE or a CI. Same instrument as the dev shortlist, so the two are readable side by side.
- **"The dev estimate held up" means the observed test mean lands within 4.7 pt of the expectation
  above.** That band is the test-class-weighted mix of the per-class tie bands the derivation
  measured — (3×2.0 + 3×4.3 + 20×5.2) / 26 — i.e. the bands are inherited from dev rather than
  invented here. Below the band, the dev estimate was optimistic; above it, pessimistic. Either
  direction is a finding and neither is a reason to re-run.
- **The two objectives are compared to each other with `bench compare --metric lineF1`**, paired on
  receipt id over per-receipt means across repeats. This is the question
  `feat/app-adopt-winning-extractor` actually needs answered: does paying for the accuracy route buy
  accuracy on receipts nothing was tuned against, and by how much per euro.
- **A lead is only real if the paired bootstrap CI excludes zero.** If it straddles zero the two
  objectives are reported as indistinguishable on this evidence and the cost delta decides, exactly
  as the dev rules do.
- **If the repeats disagree on their receipt set** (a hard failure that does not reproduce), reports
  are scored with `--intersect` and the excluded receipts are stamped in the report. The run is not
  re-billed to fill the gap.

### Touch accounting

Both touch keys are fresh: `routed:accuracy:7d19bed24f7a` and
`routed:accuracy-per-euro:7d19bed24f7a`, each going from 0 touches to 1. Before this run the test
split had been touched exactly once ever, by `openai-vision:gpt-4o-2024-11-20:raw` for
`baseline.md`. **Nothing else is sent to test in this experiment.** A third config would convert the
held-out set toward a second dev split, which is the one thing that cannot be undone by spending
more money.

### One known wrinkle, recorded before the result is known

The `accuracy-per-euro` route for `large-photo` is `gpt-5.4-nano` **with no reasoning effort set**
(86.2% dev `lineF1`, a single draw), not `gpt-5.4-nano` at `medium` (92.9%, three repeats). The
value objective ranks on `lineF1` per dollar as a pure ratio, and the effortless config is 3.6×
cheaper, so the ratio prefers it despite being 6.7 pt less accurate. That is the pre-registered
definition of the objective doing what it says — `routing-derive.ts` warns in as many words that a
ratio "will happily crown a much *less* accurate config that is much cheaper" — and it is **not**
being changed here. Rewriting a selection rule because its output is unappealing, after the numbers
that make it unappealing are known, is the exact failure the pre-registration discipline exists to
prevent. It is recorded so the value column is read as the ratio's answer and not as a
recommendation.

### What this rule cannot do

26 receipts is a held-out set, not a large one. Three repeats measure a range, not a distribution.
A single test run cannot tell an honest generalization gap from an easy dev split, and nothing here
converts a spread into a confidence interval. The value of this file is that the routes were frozen
in git, dated and hashed, before these receipts were ever scored against them — not that the number
it produces is precise.

## What was run

_Empty until the runs happen._

## Results

_Empty until the runs happen._
