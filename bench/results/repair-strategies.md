# Repair strategies (Bench A)

Three multi-call strategies, each scored on the dev split against the same primary config
(`openai-vision:gpt-4o-2024-11-20:raw`) that a `single` run uses. The question the plan asks of each
one is Δ accuracy **and** Δ cost.

**The short version: none of the three moved a gold-scored metric by more than this config's own
run-to-run spread, and all three cost substantially more.** One of them — `reconcile-repair` —
produced a result that is not about accuracy at all and is the most useful thing here.

## What was run

12 scored receipts (the 13th is a PDF `openai-vision` declines), one repeat, 2026-08-25.

| config | calls | spend | cost / receipt | p50 latency |
| --- | --- | --- | --- | --- |
| `single` (2026-08-24 baseline) | 12 | — | $0.0106 | 7.5 s |
| `+reconcile-repair` (maxRounds 2) | 19 | $0.2318 | $0.0193 (+82%) | 10.7 s |
| `+self-consistency` (k=3) | 36 | $0.3614 | $0.0301 (+184%) | 21.6 s |
| `+two-model-arbitrate` (second `openai-vision:gpt-4o-mini-2024-07-18`) | 36 | $0.3399 | $0.0283 (+167%) | 20.2 s |

| metric | single | repair | vote | arbitrate |
| --- | --- | --- | --- | --- |
| lineF1 | 72.3% | 73.2% | 73.8% | 73.7% |
| lineExact | 2.3% | 0.0% | 2.3% | 2.3% |
| droppedLineRate | 36.4% | 36.4% | 37.5% | 36.4% |
| extraLineRate | 12.5% | 10.2% | 6.8% | 9.1% |
| totalPaidExact | 91.7% | 91.7% | 91.7% | 100.0% |
| dateExact | 41.7% | 33.3% | 33.3% | 33.3% |
| storeMatch | 50.0% | 50.0% | 50.0% | 41.7% |
| reconcilePassRate | 33.3% | 41.7% | 25.0% | 41.7% |
| receiptExact | 0.0% | 0.0% | 0.0% | 0.0% |

`receiptExact` is at floor for every config, which is why `bench compare`'s paired bootstrap returns
`+0.0 pt, CI [0.0, 0.0]` for both comparisons run here: the primary metric has nothing left to
resolve at this n, and the comparison files record that rather than a winner.

## First, the noise floor — and it is larger than every effect below

`temperature: 0` was assumed to make repeated calls near-identical. It does not. The k=3 vote run
made three independent single calls per receipt seconds apart, and **returned three distinct
answers on 10 of the 12 receipts**; only 11 of 61 kept lines (18%) were unanimous field for field.

Scoring each of those three call indices on its own — three legitimate `single` runs of the same
config, on the same receipts, within one minute:

| pseudo-run | lineF1 | dropped | extra | totalPaidExact | reconcile |
| --- | --- | --- | --- | --- | --- |
| call 0 | 73.3% | 37.5% | 8.0% | 91.7% | 25.0% |
| call 1 | 72.8% | 37.5% | 9.1% | 91.7% | 33.3% |
| call 2 | 69.9% | 42.0% | 8.0% | 100.0% | 41.7% |
| **spread** | **3.4 pt** | **4.5 pt** | **1.1 pt** | **8.3 pt** | **16.7 pt** |

Every strategy's lineF1 gain over the baseline (+0.9, +1.5, +1.4 pt) is inside a 3.4 pt spread.
`totalPaidExact`'s +8.3 pt for arbitration is exactly the spread. `reconcilePassRate` moves 16.7 pt
between two calls of the same config, so nothing in that row is readable at all. **By
clean-experiment rule 4, none of these is a win, and this file does not report one.** At 12 receipts
the corpus cannot resolve differences this size; that is a fact about the corpus, not about the
strategies, and the unlabelled set (`feat/bench-unlabelled-set`) is the fix.

Where a comparison *is* available without the cross-run confound — a strategy against the very calls
it itself made — it is used below.

## `reconcile-repair`: the model will not revise itself

It fired on 7 of the 12 receipts (the ones whose extraction failed at least one oracle). On **all
seven**, the repaired receipt was **byte-identical to the answer it was repairing**. Not "similar":
identical, every field, every line. So the accepted-only-if-strictly-better rule rejected all seven,
the base answer stood, and the run bought 7 extra calls (+82% cost) and precisely nothing.

The repair content did reach the model — input tokens roughly doubled on every repair round (1580 →
2333-3478). And the same model, on the same receipts, in the same minute, disagrees with *itself*
three ways when simply asked again. So this is not the model being deterministic. **Showing a model
its own JSON pins it to that JSON**, and hands it back unchanged along with the failing check.

Two candidate explanations were ruled out:

- **Not prompt placement.** The strategy composes its repair into the system prompt, which is a
  weaker form than a real conversation. A separate throwaway probe re-sent three of the failing
  receipts as a proper multi-turn exchange — system prompt, user turn with the image, an assistant
  turn carrying the model's own JSON, then a user turn with the template and the failing checks.
  Same result on all three: identical line names and identical totals.
- **Not a missing signal.** The failing oracle is passed verbatim, and the template explicitly tells
  the model where to look (a missed line, a line read twice, a digit misread, a discount recorded as
  its own line) and forbids the shortcut of inventing a line to balance the arithmetic.

That last instruction is worth keeping even though nothing was repaired: it is the reason a null
result here is good news rather than bad. The failure mode this strategy could have had — satisfying
the total check by fabricating a line, raising `reconcilePassRate` while `lineF1` falls — did not
happen even once.

**Conclusion: self-repair through the same model is a dead end on this corpus, in the same sense
`tiled` is.** The strategy stays in the bench as a measured negative, not as a routing candidate.
The remaining untested variant is a *different* model doing the repair, which is arbitration's
premise rather than this one's.

## `self-consistency`: the vote suppresses hallucinated lines, and costs 3x

Against the baseline the vote looks like noise. Against **its own three calls** — same run, same
receipts, no cross-run confound — one effect is consistent with the mechanism and larger than the
spread of the calls it is made of:

| | call 0 | call 1 | call 2 | vote |
| --- | --- | --- | --- | --- |
| extraLineRate | 8.0% | 9.1% | 8.0% | **6.8%** |
| lineF1 | 73.3% | 72.8% | 69.9% | **73.8%** |
| droppedLineRate | 37.5% | 37.5% | 42.0% | **37.5%** |
| reconcilePassRate | 25.0% | 33.3% | 41.7% | **25.0%** |

A majority threshold drops any line only one of three calls saw, which is what a hallucinated line
looks like — and it does so without adding drops (the vote matches the best of its own calls on
`droppedLineRate`). `lineF1` lands above all three constituent calls. That is the strategy working
as designed, at 3x the price, for about a point.

`reconcilePassRate` moving *down* to the worst of the three is the honest counterweight, and it is
mechanically unsurprising: voting field by field can assemble a receipt no single call returned, and
arithmetic self-consistency is exactly the property that assembly does not preserve. A vote that
takes the best line from each call has no reason to add up.

## `two-model-arbitrate`: a weaker second opinion disagrees everywhere

The second config was `openai-vision:gpt-4o-mini-2024-07-18` — the only genuinely independent
prompt-driven second opinion available at the time (Anthropic is usage-capped until 2026-09-01,
Gemini is billing-blocked, and both doc parsers are refused a strategy because they take no
instructions).

**The two configs disagreed on all 12 receipts, 112 disagreements in total.** The agreement
short-circuit — the mechanism that was supposed to make this strategy cheap by paying for a third
call only where the reads differ — never fired once. Cost is therefore the full 3 calls per receipt.

Within the run, mini is clearly the weaker reader (lineF1 69.6% against the primary's 73.3%,
extraLineRate 17.0% against 8.0%, dateExact 16.7% against 33.3%), and the arbiter's output beats
its own primary call on three rows and matches it elsewhere:

| | primary alone | second alone | arbitrated |
| --- | --- | --- | --- |
| lineF1 | 73.3% | 69.6% | **73.7%** |
| droppedLineRate | 37.5% | 37.5% | **36.4%** |
| extraLineRate | 8.0% | 17.0% | **9.1%** |
| totalPaidExact | 91.7% | 91.7% | **100.0%** |
| reconcilePassRate | 33.3% | 25.0% | **41.7%** |

Read that as a shape, not as a result: +0.4 pt of `lineF1`, and the `totalPaidExact` and
`reconcilePassRate` rows are one receipt each at n=12. The arbiter kept an answer identical to the
primary's on 3 of 12 receipts and changed it on 9.

**What this does say clearly is that disagreement is cheap to detect and useless as a trigger when
the two configs are of unequal strength.** A second opinion worth arbitrating has to be close enough
in quality that agreeing means something. Testing that needs Anthropic or Gemini access — the run
worth doing when a second frontier vision key is available, and the one open question this PR
leaves.

## What this means for the app

Nothing changes in the routing table. No strategy earned a route: two produced effects inside the
noise floor and one produced no effect at all, and every one of them costs 1.8x-2.8x per receipt.
`bench/routing.json` is deliberately not re-derived from these runs — the derivation refuses
strategy runs' terms anyway, and a table frozen over single-call configs stays frozen.

The genuinely actionable findings are two, and neither is a strategy:

1. **This config's run-to-run spread is 3.4 pt of `lineF1` and 16.7 pt of `reconcilePassRate`.**
   Every single-run comparison in `bench/results/` predating this file — including the prep and
   adapter head-to-heads — has been read at a precision the measurement does not have. `--repeat 3`
   is not optional for any future comparison on this corpus.
2. **A model handed its own answer returns it unchanged.** That rules out the whole family of
   same-model self-correction passes for this pipeline, including the obvious product idea of
   re-asking when a receipt fails to reconcile in production.

## Caveats

- 12 scored receipts, one repeat per strategy. The spread table above is the honest reading of what
  that can resolve.
- The baseline column is a run from the previous day, so every strategy-vs-baseline number carries a
  full run's worth of drift. The within-run tables are the ones to trust.
- Costs are recomputed per call at each call's own model rate from `bench/pricing.json`, against
  measured token counts — arbitration's two models are not billed at one rate.
- Only `gpt-4o-2024-11-20` was used as the primary. A reasoning-family model refuses `temperature`
  and varies more between calls; whether that changes any of this is untested.
- `reconcile-repair` was tested at `maxRounds 2`; no receipt ever reached round 2, because round 1
  was rejected on all seven.
