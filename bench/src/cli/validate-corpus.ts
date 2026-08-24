/**
 * `bench validate-corpus` — parses every bench/corpus/*.gold.json against
 * the canonical schema and runs the reconciliation oracles over each. This
 * is the free regression cover bench/README.md promises: it never calls a
 * model, so it costs nothing and runs as often as you like.
 *
 * Also (re)writes bench/corpus/splits.json — the dev/test split is a pure
 * function of the corpus, so it's regenerated here rather than hand-edited.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	CORPUS_DIR,
	lengthStratumOf,
	listGoldFiles,
	loadCorpus,
} from "../corpus";
import { reconcileCanonicalReceipt } from "../reconcile";
import { assignSplits } from "../split";

function main() {
	const total = listGoldFiles().length;
	const { entries, errors } = loadCorpus();

	if (errors.length > 0) {
		console.error(`${errors.length} validation error(s):\n`);
		for (const error of errors) {
			console.error(`  ${error.file}: ${error.message}`);
		}
	}

	let reconciled = 0;
	const reconcileFailures: string[] = [];
	for (const { file, gold } of entries) {
		const result = reconcileCanonicalReceipt(gold.truth);
		if (result.ok) {
			reconciled += 1;
		} else {
			for (const failure of result.failures) {
				reconcileFailures.push(
					`  ${file} [${failure.oracle}]: ${failure.message}`,
				);
			}
		}
	}

	if (reconcileFailures.length > 0) {
		console.error(`\n${reconcileFailures.length} reconciliation failure(s):\n`);
		for (const line of reconcileFailures) console.error(line);
	}

	console.log(
		`\nparsed ${entries.length}/${total} gold files, reconciled ${reconciled}/${entries.length}`,
	);

	if (entries.length > 0) {
		const splits = assignSplits(
			entries.map(({ gold }) => ({
				id: gold.id,
				capture: gold.source.capture,
				lengthStratum: lengthStratumOf(gold),
			})),
		);
		const devCount = Object.values(splits).filter((s) => s === "dev").length;
		writeFileSync(
			join(CORPUS_DIR, "splits.json"),
			`${JSON.stringify(splits, Object.keys(splits).sort(), 2)}\n`,
		);
		console.log(
			`wrote splits.json — dev ${devCount}, test ${entries.length - devCount}`,
		);
	}

	if (errors.length > 0 || reconcileFailures.length > 0) {
		process.exitCode = 1;
	}
}

main();
