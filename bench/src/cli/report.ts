/**
 * `bench report --run <runId> [--out <path>]`
 *
 * Reads the artifacts and manifest a `bench run` wrote, scores them against
 * the gold corpus, and writes the anonymized Markdown report — the only
 * bench output ever committed. Free and network-free: this step never
 * calls a model, so a scorer bug is re-runnable against a stored run for
 * free (see `bench/README.md`'s caching section).
 *
 * Scope note: with `--repeat > 1`, only repeat index 0 is scored here. The
 * other repeats are still captured on disk for a future variance pass —
 * see the bench plan's clean-experiment rule 4 — this PR does not implement
 * the mean-and-range analysis itself.
 */

import { join } from "node:path";
import { getAdapter } from "../adapters/registry";
import type { ReportMeta } from "../score";
import { renderReport, writeReport } from "../score";
import { scoreRun } from "../score-run";
import { strategyNotes } from "../strategy/summary";

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "results");

function parseArgs(argv: string[]): { runId: string; out: string } {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};
	const runId = get("--run");
	if (!runId) throw new Error("--run <runId> is required");
	return { runId, out: get("--out") ?? join(RESULTS_DIR, `${runId}.md`) };
}

function main() {
	const args = parseArgs(process.argv.slice(2));

	const { manifest, scores, summary, forbidden, skippedCount, strategies } =
		scoreRun(args.runId);

	const notes = [
		`${skippedCount} receipt(s) skipped (config could not accept the prepared input for this run).`,
	];
	if (manifest.repeat > 1) {
		notes.push(
			`this run captured ${manifest.repeat} repeats per receipt; this report scores repeat 0 only.`,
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
		testTouchCount: manifest.testTouchCount,
		gitSha: manifest.gitSha ?? undefined,
		corpusHash: manifest.corpusHash,
		generatedAt: new Date().toISOString(),
		notes,
	};

	const markdown = renderReport(scores, summary, meta);
	writeReport(args.out, markdown, forbidden);
	console.log(`wrote ${args.out}`);
	console.log(
		`receiptExact ${(summary.overall.receiptExactRate * 100).toFixed(1)}%, ${scores.length} scored, ${skippedCount} skipped`,
	);
}

main();
