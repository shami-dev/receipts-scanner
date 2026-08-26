/**
 * What a run must record to be reproducible: prompt hash, model, adapter
 * version, prep version, git SHA, corpus hash and params (clean-experiment
 * rule #2). Written once to `bench/runs/<runId>/manifest.json`; `bench
 * report` reads it back so the rendered report never has to be told the
 * same facts twice.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { CorpusEntry } from "./corpus";
import type { PrepName } from "./prep";
import type { ReceiptSource } from "./runner";
import type { SplitName } from "./split";

export type RunManifest = {
	runId: string;
	adapter: string;
	adapterVersion: string;
	model: string;
	prep: string;
	split: SplitName;
	repeat: number;
	allowFloating: boolean;
	/** `null` for a promptless doc parser, whose behaviour no prompt can change — the mapper is its variable, and `adapterVersion` records that. */
	promptFile: string | null;
	promptHash: string | null;
	gitSha: string | null;
	corpusHash: string;
	createdAt: string;
	/** How many times this config has touched `test`, including this run. Unset on a `dev` run. */
	testTouchCount?: number;
	/** OpenAI `reasoning.effort`, when set — see `RunConfig.reasoningEffort`. */
	reasoningEffort?: "none" | "low" | "medium" | "high";
	/** OpenAI `text.verbosity`, when set — see `RunConfig.verbosity`. */
	verbosity?: "low" | "medium" | "high";
	/**
	 * Set only by a `routed` run: which frozen table, at which fingerprint,
	 * decided each receipt's config. Without it a routed run's numbers could
	 * not be attributed to a specific router, and re-deriving the table would
	 * silently orphan them.
	 */
	routing?: {
		objective: string;
		tableHash: string;
		derivedFromRunIds: string[];
	};
	/**
	 * Set only by a run with a strategy other than `single`: which strategy,
	 * with which parameters, and the hash of the *template* its extra rounds
	 * were composed from. The composed prompt itself is per-receipt and
	 * carries real receipt content, so it is never hashed into a manifest —
	 * the template is the part under experimental control, and it is committed.
	 */
	strategy?: {
		name: string;
		params: Record<string, string | number>;
		promptFile: string | null;
		promptHash: string | null;
	};
};

/**
 * What an unlabelled run must record. Deliberately a separate, smaller shape
 * from `RunManifest` rather than a reuse with optional fields bolted on:
 * there is no split, no test-touch counter (nothing here can leak into a
 * held-out set that does not exist), and no routing or strategy support
 * (out of scope for this PR — a single `(adapter, model, prep)` config only).
 */
export type UnlabelledRunManifest = {
	runId: string;
	adapter: string;
	adapterVersion: string;
	model: string;
	prep: string;
	promptFile: string | null;
	promptHash: string | null;
	gitSha: string | null;
	/** Which snapshot of `corpus/unlabelled/` produced this run — see `unlabelledCorpusHash`. */
	corpusHash: string;
	receiptCount: number;
	allowFloating: boolean;
	createdAt: string;
};

export function hashPrompt(prompt: string): string {
	return createHash("sha256").update(prompt).digest("hex").slice(0, 12);
}

/** A cheap fingerprint of the whole loaded corpus — every gold id and its full `truth`, sorted. */
export function corpusHash(entries: readonly CorpusEntry[]): string {
	const hash = createHash("sha256");
	for (const { gold } of [...entries].sort((a, b) =>
		a.gold.id.localeCompare(b.gold.id),
	)) {
		hash
			.update(gold.id)
			.update("\0")
			.update(JSON.stringify(gold.truth))
			.update("\0");
	}
	return hash.digest("hex").slice(0, 12);
}

/**
 * A cheap fingerprint of the unlabelled corpus actually run: every source
 * id and a hash of its bytes, sorted. Bytes rather than filenames alone —
 * two runs against files with the same names but different content (a
 * re-captured photo replacing a blurry one) must not read as the same
 * snapshot.
 */
export function unlabelledCorpusHash(
	sources: readonly ReceiptSource[],
): string {
	const hash = createHash("sha256");
	for (const source of [...sources].sort((a, b) => a.id.localeCompare(b.id))) {
		hash
			.update(source.id)
			.update("\0")
			.update(createHash("sha256").update(source.bytes).digest("hex"))
			.update("\0");
	}
	return hash.digest("hex").slice(0, 12);
}

/** `null` outside a git checkout (or when git is unavailable) rather than throwing — a manifest is still useful without it. */
export function currentGitSha(
	run: (args: string[]) => string = (args) =>
		execFileSync("git", args, { encoding: "utf-8" }),
): string | null {
	try {
		return run(["rev-parse", "HEAD"]).trim();
	} catch {
		return null;
	}
}

/**
 * The strategy segment is omitted for `single` so every run id written before
 * strategies existed still reads the same way, and every ordinary run keeps
 * producing the id (and the `results/<runId>.md` filename) it always did.
 */
export function buildRunId(
	adapterId: string,
	model: string,
	/** A prep name, or `"routed"` when the table picks a different prep per receipt. */
	prep: PrepName | "routed",
	split: SplitName,
	now: Date = new Date(),
	strategySlug = "single",
	/** Omitted (`null`) for every config that never sets `RunConfig.reasoningEffort`. */
	reasoningEffort: "none" | "low" | "medium" | "high" | null = null,
	/**
	 * Omitted (`null`) for every config the OpenAI Responses API param doesn't
	 * apply to — a non-OpenAI adapter, or an OpenAI model outside
	 * `supportsVerbosity`'s reasoning-era regex — even though the CLI's own
	 * `--verbosity` flag defaults to `"low"`; `cli/run.ts` gates the value it
	 * passes here on the model, so this never collides an existing config's
	 * run id/touch key with one that never sent the param.
	 */
	verbosity: "low" | "medium" | "high" | null = null,
): string {
	const stamp = now.toISOString().replace(/[:.]/g, "-");
	const strategy = strategySlug === "single" ? "" : `${strategySlug}__`;
	const effort = reasoningEffort ? `${reasoningEffort}__` : "";
	const verb = verbosity ? `${verbosity}__` : "";
	return `${adapterId}__${model}__${prep}__${strategy}${effort}${verb}${split}__${stamp}`;
}

export function buildUnlabelledRunId(
	adapterId: string,
	model: string,
	prep: PrepName,
	now: Date = new Date(),
): string {
	const stamp = now.toISOString().replace(/[:.]/g, "-");
	return `${adapterId}__${model}__${prep}__unlabelled__${stamp}`;
}
