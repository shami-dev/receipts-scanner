/**
 * Turns a set of scored dev runs into the routing table — the ranking rules
 * live here, in one pure function over already-scored receipts, so they can
 * be unit-tested without a corpus, a network call or a run on disk.
 *
 * The rules are pre-registered (clean-experiment rule 6) rather than chosen
 * after looking at the numbers:
 *
 * - **Primary metric is `lineF1`.** The bench's headline metric elsewhere is
 *   `receiptExact`, and it is the wrong instrument here: a class holds 1-10
 *   dev receipts, `receiptExact` is 0 for nearly every config on nearly
 *   every receipt, and a metric that cannot separate the candidates cannot
 *   choose between them. `lineF1` is micro-averaged over lines — hundreds of
 *   observations per class instead of a handful — so it still has resolution
 *   at this n. Every other metric is reported, none is ranked on.
 * - **A candidate must cover the whole class to win it.** The denominator is
 *   the class's dev receipts, counted from the corpus and not from any run.
 *   A config that skipped an input (an adapter refusing a 10,000px-tall PNG)
 *   is listed with its coverage and excluded from selection — it has not
 *   solved that class, and ranking it on the subset it did accept is exactly
 *   the sub-setting bias `bench compare` already refuses elsewhere.
 * - **A candidate must be able to express the fields the product needs.**
 *   Coverage of the *class* is not the only coverage that matters: a config
 *   whose schema has no slot for `taxClass`, `storeSection`, `ean`, `lineKind`
 *   or the gross/discount split is not a more-or-less accurate version of the
 *   contract, it is a different and smaller one, and routing to it would ship
 *   a tool that cannot produce fields the product is built on. That is the
 *   whole argument, and it holds whatever the numbers say — `lineF1` is
 *   matching-based (`score/assign.ts` pairs on name and net money) and is
 *   *not* inflated by a narrow schema, so this is not a claim that such a
 *   config's rank is unearned. What a narrow schema does inflate is
 *   everything a reader compares next to that rank: `not-attempted` is not a
 *   failure, so `receiptExact` and per-field accuracy are computed over fewer
 *   and easier fields, and the reconciliation oracles have less to fire on.
 *   The old footnote asked the reader to hold all of that in mind while
 *   reading the table; that was a gate's job. It is now a gate: a config
 *   missing any `REQUIRED_FIELDS` entry is listed with what it cannot
 *   express, and is not selectable for either objective.
 * - **A lead inside the tie band is not a lead, and the band is measured.**
 *   It used to be a hardcoded two points of `lineF1` — a guess that happened
 *   to sit near the right order of magnitude. It is now `tieBandFor`: the
 *   largest `lineF1` spread any eligible candidate showed across its own
 *   repeats, i.e. the most this class's own configs disagreed with
 *   *themselves* on identical inputs. A gap narrower than that cannot be
 *   attributed to the config. Candidates inside the band are tied and broken
 *   on cost, then latency, then config id for determinism.
 * - **Selection is two-phase, because a tolerance band is not an ordering.**
 *   "Within the band, compare on cost; outside it, compare on accuracy" is
 *   not transitive — A ties B, B ties C, yet A beats C — so feeding it to
 *   `sort` returned a winner that depended on the order the runs were listed
 *   in. The band is now applied once, against the single best accuracy, and
 *   only the survivors are ordered, on keys that are a total order.
 * - **A winner still has to survive the paired test.** Picking the top of a
 *   ranking says nothing about whether the gap is real, so each class also
 *   carries a paired bootstrap of the winner against its runner-up on
 *   per-receipt `lineF1` (clean-experiment rule 5). At these n the interval
 *   will usually straddle zero; the report says so rather than dressing a
 *   tie up as a choice.
 * - **Value is `lineF1` per dollar**, over candidates with a known non-zero
 *   cost. It is a ratio, so it will happily crown a much *less* accurate
 *   config that is much cheaper; that is the question "accuracy per euro"
 *   asks, and the absolute `lineF1` sits in the next column so the reader
 *   sees the trade rather than just its quotient.
 */

import type { InputClass } from "./input-class";
import { formatRouteTarget, type RouteTarget } from "./routing";
import {
	LINE_FIELDS,
	lineF1Metric,
	type Metrics,
	meanMetrics,
	meanPerReceipt,
	metricsFor,
	type PairedComparison,
	pairedBootstrap,
	pairMeans,
	RECEIPT_FIELDS,
	type ReceiptScore,
	type ScoredField,
	summarizeRepeats,
} from "./score";

/**
 * The band to use when **nothing was repeated** and there is therefore no
 * measured noise to derive one from — the pre-repeat constant, kept as an
 * explicitly-labelled prior rather than deleted, because the alternative
 * (a zero band) asserts that run-to-run noise is zero, which this bench has
 * directly measured to be false. A derivation that falls back to it says so
 * in its notes.
 */
export const UNMEASURED_TIE_BAND = 0.02;

export const PRIMARY_METRIC = "lineF1";

/**
 * The fields a config has to be *able* to produce to be a candidate at all.
 *
 * Today that is the whole scored contract, and the constant exists so that
 * narrowing it later is one reviewable line rather than a rewrite: if a field
 * is ever agreed to be optional for the product, it comes off this list on
 * purpose and the report shows the routes move.
 *
 * Deriving it from the field lists rather than restating them fails closed —
 * a field added to the contract is required until someone deliberately
 * exempts it, which is the direction that cannot silently let a narrower tool
 * back in. (`transactionDay` is on it and costs nothing: scoring makes it
 * `not-attempted` only when `transactionDate` already is.)
 */
export const REQUIRED_FIELDS: readonly ScoredField[] = [
	...LINE_FIELDS,
	...RECEIPT_FIELDS,
];

export type CandidateRun = {
	runId: string;
	target: RouteTarget;
	/**
	 * One entry per repeat, each holding one score per receipt that repeat
	 * extracted — `scoreRun`'s `repeats`, straight through. A single-repeat run
	 * has exactly one entry, and every rule below collapses to its pre-repeat
	 * behaviour on that input.
	 */
	repeats: readonly (readonly ReceiptScore[])[];
};

export type ClassCandidate = {
	runId: string;
	target: RouteTarget;
	/** Receipts of this class the run scored, over the class's total dev membership. */
	covered: number;
	classSize: number;
	/** Every receipt of the class read in every repeat. Kept beside `eligible` so the report can name which gate a candidate failed. */
	coversClass: boolean;
	/** `REQUIRED_FIELDS` this config's schema cannot express. Non-empty means it is measuring a smaller contract than the others. */
	missingRequired: readonly ScoredField[];
	/** False when the config skipped part of the class or cannot express a required field — reported, never selected. */
	eligible: boolean;
	/** Averaged across repeats, never pooled across them — see `meanMetrics`. */
	metrics: Metrics;
	/** How many repeats fed `metrics`. 1 for every run made before `--repeat` scored anything. */
	repeats: number;
	/**
	 * `max − min` of this candidate's per-repeat `lineF1` within the class — a
	 * range, not a σ and not a CI. `0` for a single repeat, which means "not
	 * measured", not "no noise"; `null` when no repeat produced a value.
	 */
	lineF1Spread: number | null;
	/** `lineF1` per dollar per receipt; null when cost is unknown or zero. */
	valuePerUsd: number | null;
	/**
	 * Every field this config's schema cannot express, required or not.
	 * Alphabetical; `missingRequired` is the required subset, in contract order.
	 *
	 * Read only by the `asymmetric` note at the bottom of `deriveClass`, which
	 * is unreachable while `REQUIRED_FIELDS` is the whole contract. Both exist
	 * for the day a field is deliberately exempted — do not delete this as dead
	 * weight without deleting that note and the caveat it carries.
	 */
	notAttempted: readonly ScoredField[];
	/**
	 * This candidate's per-receipt `lineF1`, averaged across its repeats and
	 * restricted to the class — what the paired test resamples. Averaging
	 * before the bootstrap is what makes the interval read a config difference
	 * rather than a draw difference.
	 */
	meanLineF1ByReceipt: ReadonlyMap<string, number>;
};

export type ClassDerivation = {
	inputClass: InputClass;
	classSize: number;
	candidates: ClassCandidate[];
	accuracyWinner: ClassCandidate | null;
	valueWinner: ClassCandidate | null;
	/** The accuracy winner against the next eligible candidate, paired on receipt id. Null when there is no second candidate. */
	winnerMargin: {
		runnerUp: RouteTarget;
		comparison: PairedComparison;
	} | null;
	/** The tie band this class was decided with, and where it came from. */
	tieBand: TieBand;
	/** Why a winner is missing, or why one was picked on thin evidence. Rendered into the report verbatim. */
	notes: string[];
};

export type TieBand = {
	/** `lineF1` points within which two candidates are treated as indistinguishable. */
	band: number;
	/**
	 * "measured" — derived from a non-zero repeat spread among this class's
	 * eligible candidates. "unmeasured" — no *eligible* candidate in this class
	 * was repeated, so `UNMEASURED_TIE_BAND` stood in and the band is a prior,
	 * not a result; a repeated but ineligible candidate prints a spread in the
	 * table without setting the band, so the two can disagree on the page and
	 * the note says why. "measured-zero" — an *eligible* candidate was repeated
	 * and showed no spread at all,
	 * which is a real observation but does not license a zero band: at three
	 * draws on a dozen receipts, "no spread yet" is "not resolved at this n",
	 * not "no noise exists" — the same prior the unmeasured case uses stands in
	 * here too, but the note says a repeat actually ran.
	 */
	source: "measured" | "unmeasured" | "measured-zero";
	/** The candidate whose spread set the band, for the report to name. Also set for `"measured-zero"`, naming a repeated candidate. */
	widestRunId: string | null;
};

function accuracyOf(candidate: ClassCandidate): number {
	return candidate.metrics.lineF1 ?? 0;
}

/**
 * Cheapest, then fastest, then config id — the keys a tie is broken on once
 * the band has already decided who is tied. Each key is a total order and
 * they are applied in sequence, so this is transitive and `sort`-safe, which
 * the old band-inside-the-comparator version was not.
 */
function betterOnCost(a: ClassCandidate, b: ClassCandidate): number {
	const costA = a.metrics.costUsdPerReceipt ?? Number.POSITIVE_INFINITY;
	const costB = b.metrics.costUsdPerReceipt ?? Number.POSITIVE_INFINITY;
	if (costA !== costB) return costA - costB;

	const latencyA = a.metrics.latencyMsP50 ?? Number.POSITIVE_INFINITY;
	const latencyB = b.metrics.latencyMsP50 ?? Number.POSITIVE_INFINITY;
	if (latencyA !== latencyB) return latencyA - latencyB;

	// Plain comparison, not `localeCompare` — this key exists so the tiebreak
	// is machine-independent, and locale collation is exactly the thing that
	// would put it back in a different reader's hands.
	return a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0;
}

/**
 * Display order for the candidate table: strictly by accuracy, then the
 * tiebreak keys. No band — the band decides the *winner*, and folding it into
 * the listing too would print a table whose rows are not in the order the
 * column says they are.
 */
function betterOnAccuracy(a: ClassCandidate, b: ClassCandidate): number {
	const byAccuracy = accuracyOf(b) - accuracyOf(a);
	if (byAccuracy !== 0) return byAccuracy;
	return betterOnCost(a, b);
}

function valueRatio(candidate: ClassCandidate): number {
	return candidate.valuePerUsd ?? Number.NEGATIVE_INFINITY;
}

function betterOnValue(a: ClassCandidate, b: ClassCandidate): number {
	const byValue = valueRatio(b) - valueRatio(a);
	if (byValue !== 0) return byValue;
	return betterOnAccuracy(a, b);
}

/**
 * The band for one class: the widest `lineF1` spread any eligible candidate
 * showed across its own repeats.
 *
 * **Max, not mean, and that is a deliberate bias.** A wider band ties more
 * candidates, and a tie breaks toward the cheaper config — so erring wide errs
 * toward not paying for a lead that has not been demonstrated. Taking the max
 * across candidates also refuses to average away the one config that turned
 * out to be unstable: if any candidate in the class swings that much between
 * identical repeats, a gap of that size is not evidence about any of them.
 *
 * Only *eligible* candidates count — under both gates. A config that skipped
 * part of the class, or that cannot express a required field, cannot win it,
 * so letting its spread widen the band would let a config that is not in the
 * running decide who is.
 */
export function tieBandFor(eligible: readonly ClassCandidate[]): TieBand {
	let band = 0;
	let widestRunId: string | null = null;
	// The first repeated candidate seen, kept only for the zero-spread report —
	// once any candidate's spread is actually positive it is replaced below.
	let firstRepeatedRunId: string | null = null;
	let repeatedCount = 0;
	for (const candidate of eligible) {
		if (candidate.repeats < 2 || candidate.lineF1Spread === null) continue;
		repeatedCount += 1;
		firstRepeatedRunId ??= candidate.runId;
		if (candidate.lineF1Spread > band) {
			band = candidate.lineF1Spread;
			widestRunId = candidate.runId;
		}
	}
	if (repeatedCount === 0) {
		return {
			band: UNMEASURED_TIE_BAND,
			source: "unmeasured",
			widestRunId: null,
		};
	}
	// Something was repeated, but every eligible candidate's repeats agreed
	// exactly — a real result, not evidence of zero noise at this n. Floor at
	// the same prior the unmeasured case uses rather than collapsing the band
	// to a value that turns the cost tiebreak into float-equality trivia.
	if (band === 0) {
		return {
			band: UNMEASURED_TIE_BAND,
			source: "measured-zero",
			widestRunId: firstRepeatedRunId,
		};
	}
	return { band, source: "measured", widestRunId };
}

/**
 * The tied set: every eligible candidate whose `lineF1` is within the band of
 * the best. Applied once, against one reference value, rather than pairwise —
 * that is what makes membership independent of listing order.
 */
function tiedWithBest(
	eligible: readonly ClassCandidate[],
	band: number,
): ClassCandidate[] {
	if (eligible.length === 0) return [];
	const best = Math.max(...eligible.map(accuracyOf));
	return eligible.filter((candidate) => best - accuracyOf(candidate) <= band);
}

/**
 * Coverage is judged per repeat and then required of *every* repeat: a config
 * that read the whole class twice and skipped a receipt on the third has not
 * covered the class. `covered` reports the worst repeat, so the number in the
 * table is the guarantee rather than the best case.
 */
function candidateFor(
	run: CandidateRun,
	classMembers: readonly string[],
): ClassCandidate | null {
	const members = new Set(classMembers);
	const perRepeat = run.repeats.map((scores) =>
		scores.filter((score) => members.has(score.receiptId)),
	);
	// A repeat that scored *nothing* of this class still counts against
	// eligibility and coverage below — only dropped from `scored`, which feeds
	// the metrics a repeat that scored zero of the class has nothing to add to.
	const scored = perRepeat.filter((scores) => scores.length > 0);
	if (scored.length === 0) return null;

	const perRepeatMetrics = scored.map((scores) => metricsFor([...scores]));
	const metrics = meanMetrics(perRepeatMetrics);
	const spread = summarizeRepeats(perRepeatMetrics).byMetric.lineF1;

	const cost = metrics.costUsdPerReceipt;
	const f1 = metrics.lineF1;
	const coversClass = perRepeat.every(
		(scores) => scores.length === classMembers.length,
	);
	// Pooled across the class's repeats and receipts: a field is unexpressable
	// for this config if any scored receipt said so, since it is a property of
	// the adapter's schema, not of a receipt. `notAttempted` below is derived
	// from this same set rather than recomputed, so the two cannot drift.
	const unexpressable = new Set(
		scored.flatMap((scores) => scores.flatMap((score) => score.notAttempted)),
	);
	const missingRequired = REQUIRED_FIELDS.filter((field) =>
		unexpressable.has(field),
	);
	return {
		runId: run.runId,
		target: run.target,
		covered: Math.min(...perRepeat.map((scores) => scores.length)),
		classSize: classMembers.length,
		coversClass,
		// In `REQUIRED_FIELDS` order — deterministic, and it groups line fields
		// before receipt ones, which reads better in the note than alphabetical.
		missingRequired,
		eligible: coversClass && missingRequired.length === 0,
		metrics,
		repeats: scored.length,
		lineF1Spread: spread.spread,
		notAttempted: [...unexpressable].sort(),
		meanLineF1ByReceipt: meanPerReceipt(
			scored.map((scores) => ({ scores })),
			lineF1Metric,
		),
		valuePerUsd: cost !== null && cost > 0 && f1 !== null ? f1 / cost : null,
	};
}

/**
 * Derives one class's ranking. `classMembers` is every dev receipt id of
 * that class — including any no candidate managed to score, which is what
 * keeps a universally-skipped receipt visible as missing coverage instead of
 * silently leaving the denominator.
 */
export function deriveClass(
	inputClass: InputClass,
	classMembers: readonly string[],
	runs: readonly CandidateRun[],
): ClassDerivation {
	const candidates = runs
		.map((run) => candidateFor(run, classMembers))
		.filter((candidate): candidate is ClassCandidate => candidate !== null)
		.sort(betterOnAccuracy);

	const eligible = candidates.filter((candidate) => candidate.eligible);
	const tieBand = tieBandFor(eligible);
	// Phase 1: who is indistinguishable from the best. Phase 2: order those,
	// and only those, on the tiebreak keys.
	const tied = tiedWithBest(eligible, tieBand.band).sort(betterOnCost);
	const accuracyWinner = tied[0] ?? null;
	const valueWinner =
		[...eligible].sort(betterOnValue).find((c) => c.valuePerUsd !== null) ??
		null;

	// The runner-up is the best candidate the winner actually beat or tied,
	// in accuracy order — not `tied[1]`, which is ordered on cost and would
	// make the margin a comparison against whoever happened to be second
	// cheapest.
	const runnerUp =
		eligible.filter((c) => c !== accuracyWinner).sort(betterOnAccuracy)[0] ??
		null;
	const winnerMargin =
		accuracyWinner && runnerUp
			? {
					runnerUp: runnerUp.target,
					// a = runner-up, b = winner, so a positive meanDiff is the
					// winner's lead — the same orientation `bench compare` uses.
					// Paired on per-receipt means across repeats, matching what
					// `cli/compare.ts` does for a multi-repeat run.
					comparison: pairedBootstrap(
						pairMeans(
							runnerUp.meanLineF1ByReceipt,
							accuracyWinner.meanLineF1ByReceipt,
						),
					),
				}
			: null;

	const notes: string[] = [];
	if (candidates.length === 0) {
		notes.push(
			"no dev run scored any receipt of this class — routing falls back to the table's default config.",
		);
	} else if (eligible.length === 0) {
		// Three exact messages rather than one hedged one: naming the wrong
		// gate sends a reader after a bigger corpus when the answer is a
		// narrower schema, or the reverse. Each says only what actually held.
		const bestCoverage = Math.max(...candidates.map((c) => c.covered));
		const anyNarrow = candidates.some((c) => c.missingRequired.length > 0);
		const allCovered = candidates.every((c) => c.coversClass);
		notes.push(
			allCovered
				? `every candidate covered this class but none can express all ${REQUIRED_FIELDS.length} required fields, so none is eligible to win it.`
				: anyNarrow
					? `no candidate both covered this class (best coverage ${bestCoverage}/${classMembers.length}) and expressed every required field, so none is eligible to win it.`
					: `every candidate skipped part of this class (best coverage ${bestCoverage}/${classMembers.length}), so none is eligible to win it.`,
		);
	}
	if (classMembers.length > 0 && classMembers.length < 3) {
		notes.push(
			`this class has ${classMembers.length} dev receipt(s); its winner rests on that much evidence and no more.`,
		);
	}
	if (eligible.length > 0) {
		const pt = (tieBand.band * 100).toFixed(1);
		const widest = tieBand.widestRunId ? ` (\`${tieBand.widestRunId}\`)` : "";
		notes.push(
			tieBand.source === "measured"
				? `tie band ${pt} pt \`lineF1\`, measured as the widest run-to-run spread among this class's eligible candidates${widest}; candidates within that of the best are tied and broken on cost, then latency.`
				: tieBand.source === "measured-zero"
					? `tie band ${pt} pt \`lineF1\` — this class's eligible repeats${widest} showed **zero** spread, which is a real observation but not enough to trust as "no noise" at this repeat count: falling back to the pre-repeat prior rather than a zero band.`
					: `tie band ${pt} pt \`lineF1\` — **not measured**: no *eligible* candidate for this class was run more than once, so this is the pre-repeat prior, not a result. A repeated candidate that cannot win the class does not set its band, so this can read unmeasured while the table above prints a spread. Re-run an eligible candidate with \`--repeat\` to derive it.`,
		);
	}
	const accuracyBest =
		eligible.length > 0 ? Math.max(...eligible.map(accuracyOf)) : null;
	// Fires when cost is what actually distinguished the winner: either the
	// winner isn't the accuracy max at all (the band let a cheaper, less
	// accurate candidate through), or more than one candidate shares the exact
	// max and cost broke that tie. It must NOT fire just because some other,
	// strictly-worse candidate happens to also fall inside the band — a unique
	// accuracy leader that is also cheapest was decided by accuracy, and saying
	// otherwise is the false claim this branch's review caught.
	const atAccuracyBest = eligible.filter(
		(c) => accuracyOf(c) === accuracyBest,
	).length;
	if (
		tied.length > 1 &&
		accuracyWinner &&
		accuracyBest !== null &&
		(accuracyOf(accuracyWinner) < accuracyBest || atAccuracyBest > 1)
	) {
		notes.push(
			`${tied.length} candidates fall inside the tie band; \`${accuracyWinner.runId}\` wins it on cost, not on accuracy.`,
		);
	}
	if (winnerMargin) {
		const [low, high] = winnerMargin.comparison.ci95;
		if (low <= 0 && high >= 0) {
			notes.push(
				"the winner's lead over the runner-up does not clear its own 95% interval — on this evidence the top two are indistinguishable, and the route is a tie broken by the rules above rather than a measured preference.",
			);
		} else if (high < 0) {
			notes.push(
				"**the paired test says the runner-up actually beats this winner** — the tie band put them in the same set on the mean, micro-style `lineF1` comparison, but the per-receipt paired bootstrap excludes zero in the runner-up's favor. Treat this route as unresolved rather than decided; widening the repeat count or narrowing the band is the fix, not taking this route as measured.",
			);
		}
	}
	if (accuracyWinner && eligible.length === 1) {
		// `eligible` is now two gates, so this note must not name only the
		// first: a class where every candidate read every receipt can still
		// have exactly one selectable config, and saying "only one covered the
		// class" directly under a table of full-coverage rows is a false claim.
		notes.push(
			candidates.length === 1
				? "only one candidate scored this class at all, so this is an unopposed winner rather than a measured lead."
				: `only ${eligible.length} of ${candidates.length} candidates was eligible — covered the class *and* expressed every required field — so this is an unopposed winner rather than a measured lead.`,
		);
	}
	const skipped = candidates.filter((c) => !c.coversClass);
	const narrow = candidates.filter((c) => c.missingRequired.length > 0);
	if (skipped.length > 0) {
		notes.push(
			`${skipped.length} candidate(s) listed but not selectable — incomplete coverage of the class.`,
		);
	}
	if (narrow.length > 0) {
		// One line: a note is rendered as a single markdown blockquote, so a
		// template literal wrapped for source width would put tabs in the report.
		// Fields are backticked to match every other field list in these reports.
		const listing = narrow
			.map(
				(c) =>
					`\`${formatRouteTarget(c.target)}\` (${c.missingRequired.map((f) => `\`${f}\``).join(", ")})`,
			)
			.join("; ");
		// Deliberately does *not* claim their `lineF1` is inflated: the primary
		// metric is match-based and a narrow schema does not raise it. What it
		// raises are the columns printed beside it, which is what a reader
		// comparing rows would otherwise take at face value.
		const alsoSkipped = narrow.filter((c) => !c.coversClass).length;
		notes.push(
			`${narrow.length} candidate(s) listed but not selectable — they cannot express fields the contract requires: ${listing}.${alsoSkipped > 0 ? ` ${alsoSkipped} of them also appear in the coverage note above.` : ""} Their \`receiptExact\` and per-field numbers are computed over fewer and easier fields than their neighbours', and their reconcile column has fewer oracles firing on it, so those columns are not like-for-like — which is why they are listed rather than ranked.`,
		);
	}
	// Unreachable while `REQUIRED_FIELDS` is the whole scored contract: every
	// not-attempted field is then also required, so the gate above already
	// caught it — including the `grossPriceCents`/`discountCents` pair that
	// `notAttemptedFields` derives from a `net-only` convention rather than
	// from any adapter declaration. It survives for the day a field is
	// deliberately exempted from `REQUIRED_FIELDS`: a config could then skip
	// something and stay selectable, and PR #30's caveat would have to be
	// said again for exactly what the gate no longer covers.
	const asymmetric = candidates.filter(
		(c) => c.notAttempted.length > 0 && c.missingRequired.length === 0,
	);
	if (
		asymmetric.length > 0 &&
		candidates.some((c) => c.notAttempted.length === 0)
	) {
		notes.push(
			"this class mixes configs that attempt every canonical field with ones that skip a field the requirement list does not cover; the latter give the reconciliation oracles less to catch, so read the reconcile column per config rather than as a ranking.",
		);
	}
	if (valueWinner && candidates.some((c) => c.valuePerUsd === null)) {
		notes.push(
			"candidates with no recorded cost are excluded from the accuracy-per-euro ranking.",
		);
	}

	return {
		inputClass,
		classSize: classMembers.length,
		candidates,
		accuracyWinner,
		valueWinner,
		winnerMargin,
		tieBand,
		notes,
	};
}

/**
 * The `REQUIRED_FIELDS` a declared fallback cannot express.
 *
 * The gate keeps a narrow config from *winning* a class. A fallback is not
 * won, it is declared, and it serves every class with no dev evidence at all —
 * so the same config the gate rejects everywhere can still land on exactly the
 * inputs least is known about. Read off the run rather than off the derived
 * candidates: a run that scored nothing inside any class's dev membership
 * produces no `ClassCandidate` anywhere, and scanning candidates would then
 * return an empty list, which reads identically to "this fallback is fine" —
 * the one conclusion this check exists to prevent.
 *
 * Not-attempted is a property of the adapter's schema, constant across the
 * run, so the first scored receipt answers it.
 */
export function fallbackMissingRequired(
	runs: readonly CandidateRun[],
	fallbackId: string,
	formatId: (target: RouteTarget) => string = formatRouteTarget,
): ScoredField[] {
	const run = runs.find((r) => formatId(r.target) === fallbackId);
	if (!run) return [];
	const notAttempted = new Set(
		run.repeats.flatMap((repeat) =>
			repeat.flatMap((score) => score.notAttempted),
		),
	);
	return REQUIRED_FIELDS.filter((field) => notAttempted.has(field));
}

export function deriveAllClasses(
	membership: ReadonlyMap<InputClass, readonly string[]>,
	runs: readonly CandidateRun[],
): ClassDerivation[] {
	return [...membership.entries()].map(([inputClass, members]) =>
		deriveClass(inputClass, members, runs),
	);
}
