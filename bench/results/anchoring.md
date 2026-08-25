# Residual anchoring bias in the gold labels
The gold set was transcribed by Claude and then verified by hand, so it is not independent
evidence for a Claude extractor. The reconciliation oracles already validate the money, so
the exposure is confined to the fields with no oracle — above all `rawName`. This measures
how large that exposure actually is.
## Setup
- Receipts: 10 (split `dev`, prep `raw`)
- Blind passes: `openai` = `gpt-5.5-2026-04-23`, `claude-opus-5` = `claude-opus-5`, `claude-opus-4-5` = `claude-opus-4-5-20251101`
- Prompt: `prompts/extract.v1.md` (c94cac838173) — identical for both passes
- Runs: `openai` → `openai-vision__gpt-5.5-2026-04-23__raw__dev__2026-08-24T21-32-50-488Z`, `claude-opus-5` → `anthropic-blind__claude-opus-5__raw__dev__2026-08-24T21-44-51-758Z`, `claude-opus-4-5` → `anthropic-blind__claude-opus-4-5-20251101__raw__dev__2026-08-24T21-47-10-667Z`
- Git SHA: `312a57c2af765ac78df04b51b975a50d5ff7411b`
- Corpus hash: `e117eb0ff6a8`
- Generated: 2026-08-25T08:01:32.212Z
Excluded from the sample:

- 2 receipt(s) — not read by every pass (claude-opus-4-5, claude-opus-5), so scoring it would give the passes different denominators
- 1 receipt(s) — no blind pass accepts this input type

## Agreement with gold

`rawName` is reported separately from the oracle-free set as a whole: it is the
field with no oracle at all, the one with the most comparisons per receipt, and the one the
app's entity resolution depends on. Averaging it together with near-constant fields like
`unit` would dilute exactly the signal being measured.

| pass | rawName agreed / compared | rate | all oracle-free fields | rate | hard failures |
|---|---|---|---|---|---|
| `claude-opus-4-5` | 52 / 57 | 91.2% | 141 / 159 | 88.7% | 0 |
| `claude-opus-5` | 53 / 57 | 93.0% | 142 / 160 | 88.8% | 0 |
| `openai` | 50 / 57 | 87.7% | 135 / 160 | 84.4% | 0 |

## The family delta

How much more often each Claude pass agrees with gold than the non-Claude reference does,
on `rawName`.

**These are upper bounds on the flattery, not the flattery itself.** Part of any excess may
simply be Claude reading receipts more accurately — which is the very thing a cross-vendor
comparison exists to measure. Only the adjudicated rows below separate the two.

The passes read the same lines, so each delta is tested paired (McNemar's), over the lines
where exactly one of the two agreed with gold:

| Claude pass | delta vs `openai` | Claude-only agreements | reference-only | neither | z |
|---|---|---|---|---|---|
| `claude-opus-4-5` | +3.5 pts | 2 | 0 | 5 | 0.71 |
| `claude-opus-5` | +5.3 pts | 3 | 0 | 4 | 1.15 |

## Adjudicated disagreements

Every `rawName` disagreement, ruled on by eye against the receipt image:

| verdict | count |
|---|---|
| gold wrong, blind right | 0 |
| gold right, blind wrong | 7 |
| both wrong | 0 |
| equivalent (cosmetic) | 0 |
| image does not settle it | 0 |
| not yet adjudicated | 0 |

Gold error rate on `rawName`: **0.0%** —
**a floor, not an estimate.** A gold error that both blind passes happen to reproduce
produces no disagreement and is invisible to this method. The true rate is at least this.

## The handicap

The directly usable number: the share of each pass's score that comes from agreeing with a
label a human ruled wrong.

| pass | reproduced gold errors | handicap |
|---|---|---|
| `claude-opus-4-5` | 0 | 0.0% |
| `claude-opus-5` | 0 | 0.0% |
| `openai` | 0 | 0.0% |

## How this gates the cross-vendor comparison

`feat/bench-adapters-frontier` is not blocked by this number, and no threshold aborts it.
The rule is that every cross-vendor table carries the handicap above as an explicit
uncertainty band on the Anthropic column's `rawName` score. Where the
measured vendor gap is larger than the band, the comparison stands on its own. Where it is
not, the table says the gap is within the anchoring band rather than naming a winner.

## What this does not measure

- **Errors both passes reproduce.** See the floor caveat above.
- **The gold process itself.** Gold was produced by careful transcription with a human in the
  loop; these passes are single-shot extraction calls under the bench's own prompt. A
  disagreement can therefore be prompt-shaped rather than perception-shaped.
- **Fields with an oracle.** Money, quantities and EANs are validated arithmetically and are
  out of scope here by design.
- **The rest of the corpus.** Measured on one split only. The claim that it generalizes rests
  on the labelling process having been uniform across all receipts, not on sampling.

