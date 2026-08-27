/**
 * `bench report --run <runId> [--out <path>]`
 *
 * Reads the artifacts and manifest a `bench run` wrote, scores them against
 * the gold corpus, and writes the anonymized Markdown report — the only
 * bench output ever committed. Free and network-free: this step never
 * calls a model, so a scorer bug is re-runnable against a stored run for
 * free (see `bench/README.md`'s caching section).
 *
 * Scope note: with `--repeat > 1`, every repeat is scored independently and
 * the headline metrics are aggregated across them (mean + spread); all other
 * sections reflect repeat 0. `--intersect` scores only the receipts common to
 * every repeat when the repeats disagree on their receipt set.
 */

import { join } from "node:path";
import { getAdapter } from "../adapters/registry";
import type { ReportMeta } from "../score";
import { anonymizeReceiptId, renderReport, writeReport } from "../score";
import { scoreRun } from "../score-run";
import { strategyNotes } from "../strategy/summary";

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "results");

function parseArgs(argv: string[]): {
	runId: string;
	out: string;
	intersect: boolean;
} {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};
	const runId = get("--run");
	if (!runId) throw new Error("--run <runId> is required");
	return {
		runId,
		out: get("--out") ?? join(RESULTS_DIR, `${runId}.md`),
		intersect: argv.includes("--intersect"),
	};
}

function main() {
	const args = parseArgs(process.argv.slice(2));

	const {
		manifest,
		scores,
		summary,
		forbidden,
		skippedCount,
		strategies,
		repeatSummary,
		intersect,
	} = scoreRun(args.runId, { intersect: args.intersect });

	const notes = [
		`${skippedCount} receipt(s) skipped (config could not accept the prepared input for this run).`,
	];
	if (repeatSummary.n > 1) {
		notes.push(
			`${repeatSummary.n} repeats per receipt were scored and aggregated; the headline shows the mean and spread (max − min) across them, and every other section reflects repeat 0.`,
		);
	}
	if (intersect) {
		notes.push(
			`\`--intersect\`: ${intersect.excluded.length} receipt(s) were not scored in every repeat and were excluded from all of them, leaving the ${intersect.commonReceiptCount} receipt(s) common to every repeat. Excluded: ${intersect.excluded.map(anonymizeReceiptId).join(", ")}.`,
		);
	}

	// The doc-parser asymmetries the plan requires the report to state rather
	// than hide. All three are properties of the adapter, so they are read back
	// from the registry rather than re-typed per report.
	const adapter = getAdapter(manifest.adapter);
	if (adapter?.usesPrompt === false) {
		notes.push(
			`this config takes no prompt — its fixed output schema means the *mapper* (adapter version \`${manifest.adapterVersion}\`) is the variable under test, not a prompt file.`,
		);
	}
	if (adapter?.discountConvention === "net-only") {
		notes.push(
			"this config reports one price per line, so of the four reconciliation oracles only the global total check is doing any work here: the per-VAT-class check passes trivially when gross equals net, and the savings and EAN checks have nothing to fire on. Read `reconcilePassRate` as that one oracle, and do not compare it like-for-like against a config that reports gross and discount separately.",
		);
	}
	if (adapter?.dateGranularity === "day") {
		notes.push(
			"this config returns a date with no time of day, so `transactionDate` is scored on the date half only.",
		);
	}
	// What the strategy did, and — for `reconcile-repair` — the standing
	// warning that the oracles it optimizes are self-consistency, not truth.
	const strategyLabel = manifest.strategy
		? `${manifest.strategy.name}${Object.entries(manifest.strategy.params)
				.map(([key, value]) => ` ${key}=${value}`)
				.join("")}`
		: "single";
	notes.push(...strategyNotes(strategyLabel, strategies));
	if (manifest.strategy?.promptFile) {
		notes.push(
			`the strategy's extra rounds were composed from \`${manifest.strategy.promptFile}\` (hash \`${manifest.strategy.promptHash}\`) on top of the extraction prompt above. The composed per-round prompt carries the model's own previous answer and is deliberately not hashed here — the template is the part under experimental control.`,
		);
	}

	if (manifest.allowFloating) {
		notes.push(
			"this run was allowed to use an unpinned version, so re-running it later may not reproduce these numbers.",
		);
	}

	const meta: ReportMeta = {
		configId: `${manifest.adapter}:${manifest.model}:${manifest.prep}${manifest.strategy ? `+${manifest.strategy.name}` : ""}`,
		adapterVersion: manifest.adapterVersion,
		model: manifest.model,
		prompt: manifest.promptHash ?? "n/a",
		prep: manifest.prep,
		split: manifest.split,
		repeat: manifest.repeat,
		repeatsScored: repeatSummary.n,
		testTouchCount: manifest.testTouchCount,
		gitSha: manifest.gitSha ?? undefined,
		corpusHash: manifest.corpusHash,
		generatedAt: new Date().toISOString(),
		notes,
	};

	const markdown = renderReport(scores, summary, meta, repeatSummary);
	writeReport(args.out, markdown, forbidden);
	console.log(`wrote ${args.out}`);
	const lineF1 = repeatSummary.byMetric.lineF1;
	console.log(
		repeatSummary.n > 1
			? `lineF1 ${((lineF1.mean ?? 0) * 100).toFixed(1)}% (mean of ${repeatSummary.n}; spread ${((lineF1.spread ?? 0) * 100).toFixed(1)} pp), ${scores.length} scored/repeat, ${skippedCount} skipped`
			: `receiptExact ${(summary.overall.receiptExactRate * 100).toFixed(1)}%, ${scores.length} scored, ${skippedCount} skipped`,
	);
}

main();
