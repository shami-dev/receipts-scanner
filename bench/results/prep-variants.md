# Prep variants: model or pixels?

`baseline.md`'s central finding was `droppedLineRate` 51.1% on `long` receipts vs 18.4% on
`short`, under `raw` prep — the "poor on medium and larger receipts" complaint, with a named
mechanical cause (pixel budget) rather than a vibe. `tiled` and `cropped` are the two preps this
plan proposed to fix it. This is their head-to-head result against `raw`, same model, same prompt,
same dev split — one variable at a time.

## Setup

- Split: `dev` (13 receipts; 1 is a text-layer PDF `openai-vision` does not accept under any prep,
  so every run below scores 12)
- Model: `openai-vision:gpt-4o-2024-11-20` (the `baseline.md` model)
- Prompt: `prompts/extract.v1.md` (`c94cac838173`) — identical across all three runs
- Runs: `raw` → `openai-vision__gpt-4o-2024-11-20__raw__dev__2026-08-24T20-35-05-563Z`, `tiled` →
  `openai-vision__gpt-4o-2024-11-20__tiled__dev__2026-08-25T14-47-19-729Z`, `cropped` →
  `openai-vision__gpt-4o-2024-11-20__cropped__dev__2026-08-25T14-43-14-089Z`
- Full per-config reports and `bench compare` outputs for each pairing are the other files in this
  directory with these run ids in their name.

## Headline

| metric | `raw` | `tiled` | `cropped` |
| --- | --- | --- | --- |
| lineF1 | 72.3% | 63.2% | 69.4% |
| droppedLineRate | 36.4% | 30.7% | 42.0% |
| extraLineRate | 12.5% | 50.0% | 9.1% |
| totalPaidExact | 91.7% | 0.0% | 100.0% |
| dateExact | 41.7% | 16.7% | 41.7% |
| storeMatch | 50.0% | 25.0% | 58.3% |
| reconcilePassRate | 33.3% | 0.0% | 33.3% |
| cost / receipt | $0.0106 | $0.0314 | $0.0107 |
| latency p50 / p95 (ms) | 7459 / 14304 | 10597 / 23205 | 4163 / 10703 |

`receiptExact` is 0.0% for all three (the same all-or-nothing floor effect `local-ocr`'s writeup
in bench/README.md hit) — `bench compare`'s primary-metric comparison correctly refuses to call a
winner on it (meanDiff 0.0pt, CI `[0.0, 0.0]`pt, n=12, for both pairings). The metrics above are
the informative read, same as that precedent.

## `tiled`: a negative result, and a real one

**`tiled` is worse than `raw` on every metric except `droppedLineRate`, not better.** This was not
the expected direction, and it survived a genuine implementation fix along the way (see below), so
it is reported as the finding, not debugged until it flips.

Two independent mechanisms, both visible in the per-tile artifacts (`bench/runs/`, gitignored,
inspected locally — nothing below quotes corpus text):

1. **A tile without the receipt's header or footer in view still has to emit one**, because the
   canonical schema requires `store`, `transactionDate` and `totalPaidCents` on every extraction —
   there is no `null` a strict-schema call can return for "not in view". `merge-tiles.ts` picks
   header fields from the first tile and total/summary fields from the last on the assumption that
   those are where a receipt's header and footer actually print, but a middle or even an
   edge tile still guesses *something* for the fields it can't see, and when the guess lands in
   the field the merge does pick from, it wins. `totalPaidExact` collapsing to 0.0% and
   `reconcilePassRate` to 0.0% (from 91.7% and 33.3% under `raw`) is this mechanism.
2. **A tile has no way to know it's a partial crop**, so summary and category-subtotal text that
   only makes sense in the context of a whole receipt gets read as if it were a product line. This
   is what mainly drove `extraLineRate` from 12.5% to 50.0% — well beyond what the merge's
   line-dedup logic can be expected to absorb, because these are not duplicate reads of a real
   line, they're new hallucinated ones.

**A real implementation bug was found and fixed mid-experiment, not left in the reported number.**
The first `tiled` run scored even worse (`extraLineRate` 55.7%) because `merge-tiles.ts`'s
line-dedup used a fixed 5-cent tolerance to decide whether two tiles' overlap band read the same
physical line twice — an assumption that cross-tile disagreement would only ever be
rounding jitter. A real receipt in the dev split disproved that: the same thermal-photo line was
read as two different cent amounts 33 cents apart across an overlapping tile boundary — genuine
OCR noise on a low-resolution crop, not rounding. The tolerance is now scaled to the price
(`DEDUP_MONEY_TOLERANCE_FRACTION` / `_FLOOR_CENTS` in `merge-tiles.ts`, mirroring
`score/assign.ts`'s own `moneySimilarity` shape) and the number above is the corrected run. It
narrowed `extraLineRate` from 55.7% to 50.0% and confirmed the remaining gap is mechanism 2, not a
dedup threshold — a bigger tolerance would not fix a hallucinated line that never had a match to
dedupe against.

**Neither mechanism is a dedup-tuning problem; both are downstream of one design choice**: every
tile is extracted with the same whole-receipt prompt and no awareness it is a partial view. Fixing
that would mean either a tile-aware prompt variant (out of scope — the plan's clean-experiment
rules freeze the shared prompt across preps precisely so a prep comparison stays one variable) or
sending every tile as multiple images in a single call so the model has the whole receipt's context
at once (a different strategy, not a prep — worth a future PR, not a fix folded into this one).

**Cost is also real and unfavourable**: `tiled` calls the model once per strip — an average of 3.6
tiles per receipt in this split (range 2–6) — so cost/receipt roughly triples and p95 latency
roughly doubles. Even setting the accuracy regression aside, `tiled` as implemented is worse on
accuracy-per-euro than `raw` by a wide margin.

**`anthropic-vision` + `tiled` — the fix this prep exists to unblock for that adapter — is
confirmed, mechanically.** A first attempt at a full dev-split run hit this account's Anthropic
usage cap after roughly 10 of 12 calls (a deliberate account-level restriction, not a code
failure — every failed call was correctly classified as a transport hard failure). A follow-up
targeted the two specific receipts that `raw` actually hard-fails on
(`anthropic-vision:claude-opus-4-5-20251101:raw`'s only two 8000px rejections in the dev split):
both extracted cleanly under `tiled` — 0 hard failures, 0 skips
(`anthropic-vision__claude-opus-4-5-20251101__tiled__dev__2026-08-25T15-21-06-871Z.md`, this
directory). **The crash is fixed; accuracy is not** — `lineF1` 35.0%, `droppedLineRate` 76.7%,
`totalPaidExact` 50.0% on just these two (n=2, the hardest receipts in the corpus by aspect ratio —
not a claim about `tiled` generally, which the 12-receipt result above already covers). Consistent
with the rest of this writeup: `tiled` turns an unreadable receipt into a readable-but-inaccurate
one, not into a well-read one. Cost was higher than expected going in — $0.49 for the two receipts
(~$0.24/receipt, 6 tiles each at Claude Opus rates) — worth remembering before assuming a "just the
failing receipts" retry is necessarily cheap. `aws-textract`'s 10MB-ceiling fix remains unverified
— not attempted.

## `cropped`: a small, mixed, real improvement — mainly in cost and latency

`cropped` is not a clear win on `lineF1` (69.4% vs `raw`'s 72.3%, and `droppedLineRate` is actually
higher: 42.0% vs 36.4%) — cropping removed some genuinely borderline pixels along with the
background on at least one receipt. But it wins clearly on the metrics that depend on the model
reading the whole receipt coherently rather than line-by-line: `totalPaidExact` 100.0% (vs 91.7%),
`storeMatch` 58.3% (vs 50.0%), `extraLineRate` 9.1% (vs 12.5%, the lowest of the three) —
consistent with the cropped image being a cleaner single read rather than the tiled reads' many
partial ones.

**The clearest win is cost and latency, not accuracy**: `cropped`'s cost/receipt ($0.0107) is
within a rounding error of `raw`'s ($0.0106) — a single call either way — but p50 latency is
4163ms against `raw`'s 7459ms, a 44% reduction, and p95 10703ms against 14304ms. A smaller image
is cheaper for the provider to process even at the same per-token price, since fewer image tokens
are billed. This is a genuine, low-risk operational improvement even where accuracy is a wash.

**On `receiptExact`, `bench compare` cannot call a winner at n=12** — same regime as every other
comparison this plan has run at this split size (PR-6's `anthropic-vision`, PR-7's doc parsers).
The `lineF1`/`totalPaidExact`/latency reads above are the informative ones, not `receiptExact`.

## What this settles about "model or pixels?"

**Pixels, but not the fix this plan first reached for.** `baseline.md` established the pixel-budget
mechanism; this PR tested the two most direct fixes and got a clear negative (`tiled`, as
implemented) and a modest, latency-favouring neutral-to-positive (`cropped`). Neither result argues
the underlying hypothesis was wrong — `droppedLineRate` is still the highest number in every one of
these reports, on every prep — it argues that the specific fix matters: spending the pixel budget
on the receipt (`cropped`) is worth doing, cheaply; splitting the image into independently-read
strips (`tiled`, this implementation) trades the pixel-budget problem for a worse,
context-loss problem. `feat/bench-routing-table` should treat `cropped` as a real per-stratum
candidate (specifically for the 24MP photo strata) and `tiled` as a documented dead end in its
current single-image-per-call form, not as a routing candidate.

## Caveats

- 12 receipt(s) per run cannot resolve a small difference; a two-point gap is not a result at this
  n (same caveat every report in this directory carries).
- The corpus is one household, one country, one phone. Conclusions generalize to these receipts,
  not to receipts.
- `anthropic-vision` + `tiled`'s 2-receipt result above is n=2 and the two hardest receipts in the
  corpus by aspect ratio — it confirms the crash is fixed, it is not a general accuracy claim.
  `aws-textract` + `tiled` remains unverified — see above.
- Ids are hashed in the per-config reports; no item text, address or capture date appears here or
  in them by construction.
