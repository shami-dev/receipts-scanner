/**
 * `bench blind-check run --pass <name> --model <id> [--prep <name>] [--allow-floating]`
 * `bench blind-check worksheet`
 * `bench blind-check report`
 *
 * The three steps of `chore/bench-blind-transcription-check`: transcribe the
 * dev split blind (once per pass), diff the passes against gold and emit the
 * adjudication worksheet, then turn the human's verdicts into
 * `results/anchoring.md`.
 *
 * `run` costs real money; `worksheet` and `report` are free and re-runnable,
 * and `worksheet` merges verdicts already recorded, so adjudicating in
 * several sittings is the expected path rather than a special case.
 *
 * Deliberately dev-split only. The bias being measured is a property of the
 * *labelling process*, which was uniform across all 39 receipts, so dev
 * generalizes — while reading test images and their extractions by eye is
 * exactly the erosion `test-touches.ts` exists to prevent.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isFloatingAlias } from "../adapters/floating-alias";
import { createOpenAiVisionAdapter } from "../adapters/openai-vision";
import type { ExtractionAdapter } from "../adapters/types";
import { computeAnchoring } from "../blind/anchoring";
import { createAnthropicBlindAdapter } from "../blind/anthropic-blind";
import { diffReceipt, type PassReceipt, type ReceiptDiff } from "../blind/diff";
import { renderAnchoringReport } from "../blind/report";
import { type Vendor, vendorFor } from "../blind/vendor";
import {
	buildWorksheet,
	readWorksheet,
	renderWorksheet,
	type Worksheet,
	writeWorksheet,
} from "../blind/worksheet";
import { CORPUS_DIR, lengthStratumOf, loadCorpus } from "../corpus";
import {
	buildRunId,
	corpusHash,
	currentGitSha,
	hashPrompt,
	type RunManifest,
} from "../manifest";
import { PREP_NAMES, type PrepName } from "../prep";
import { formatSpend, summarizeSpend } from "../pricing";
import {
	type ReceiptSource,
	RUNS_DIR,
	readArtifacts,
	runAll,
	writeArtifact,
} from "../runner";
import { canonicalReceiptSchema } from "../schema";
import { collectForbiddenStrings, writeReport } from "../score/report";
import { assignSplits } from "../split";

/**
 * A pass is a free-form label (`claude-opus-5`, `openai`) plus the vendor
 * whose adapter runs it. Labels are free-form because gold's exact author is
 * recorded only as "claude-opus", so more than one Claude generation gets
 * run and each needs its own column; the vendor is what decides which is a
 * Claude pass and which is the reference in the family delta.
 */
type PassName = string;

const SPLIT = "dev" as const;

const PROMPT_PATH = join(
	import.meta.dirname,
	"..",
	"..",
	"prompts",
	"extract.v1.md",
);
const BLIND_DIR = join(RUNS_DIR, "blind-check");
const PASSES_PATH = join(BLIND_DIR, "passes.json");
const WORKSHEET_PATH = join(BLIND_DIR, "worksheet.json");
const WORKSHEET_MD_PATH = join(BLIND_DIR, "worksheet.md");
const REPORT_PATH = join(
	import.meta.dirname,
	"..",
	"..",
	"results",
	"anchoring.md",
);

type PassRecord = {
	runId: string;
	model: string;
	prep: PrepName;
	vendor: Vendor;
};
type PassIndex = Record<PassName, PassRecord>;

function readPassIndex(): PassIndex {
	if (!existsSync(PASSES_PATH)) return {};
	return JSON.parse(readFileSync(PASSES_PATH, "utf-8")) as PassIndex;
}

function writePassIndex(index: PassIndex): void {
	mkdirSync(BLIND_DIR, { recursive: true });
	writeFileSync(PASSES_PATH, `${JSON.stringify(index, null, 2)}\n`);
}

function adapterFor(vendor: Vendor): ExtractionAdapter {
	return vendor === "anthropic"
		? createAnthropicBlindAdapter()
		: createOpenAiVisionAdapter();
}

/** Exactly one non-Anthropic pass is the reference the deltas are measured against. */
function splitFamily(index: PassIndex): {
	claudePasses: string[];
	reference: string | undefined;
} {
	const entries = Object.entries(index);
	return {
		claudePasses: entries
			.filter(([, record]) => record.vendor === "anthropic")
			.map(([pass]) => pass)
			.sort(),
		reference: entries.find(([, record]) => record.vendor !== "anthropic")?.[0],
	};
}

function flag(argv: string[], name: string): string | undefined {
	const i = argv.indexOf(name);
	return i === -1 ? undefined : argv[i + 1];
}

function loadDevEntries() {
	const { entries, errors } = loadCorpus();
	if (errors.length > 0) {
		throw new Error(
			`corpus has ${errors.length} validation error(s) — run "bench validate-corpus" first`,
		);
	}
	const splits = assignSplits(
		entries.map(({ gold }) => ({
			id: gold.id,
			capture: gold.source.capture,
			lengthStratum: lengthStratumOf(gold),
		})),
	);
	return {
		entries: entries.filter(({ gold }) => splits[gold.id] === SPLIT),
		all: entries,
	};
}

async function runPass(argv: string[]): Promise<void> {
	const pass = flag(argv, "--pass");
	if (!pass || pass.startsWith("--")) {
		throw new Error("--pass <label> is required, e.g. --pass claude-opus-5");
	}
	const model = flag(argv, "--model");
	if (!model) throw new Error("--model <pinned-model-id> is required");
	const vendor = vendorFor(model, flag(argv, "--vendor"));
	if (isFloatingAlias(model) && !argv.includes("--allow-floating")) {
		throw new Error(
			`"${model}" looks like a floating alias (no dated snapshot suffix) — pin a snapshot, or pass --allow-floating`,
		);
	}
	const prep = (flag(argv, "--prep") ?? "raw") as PrepName;
	if (!(PREP_NAMES as readonly string[]).includes(prep)) {
		throw new Error(`--prep must be one of ${PREP_NAMES.join(", ")}`);
	}

	const adapter = adapterFor(vendor);
	const missingEnv = adapter.requiredEnv.filter((key) => !process.env[key]);
	if (missingEnv.length > 0) {
		throw new Error(
			`pass "${pass}" requires ${missingEnv.join(", ")}, not set in this environment`,
		);
	}

	const { entries, all } = loadDevEntries();
	const prompt = readFileSync(PROMPT_PATH, "utf-8");
	const sources: ReceiptSource[] = entries.map(({ gold }) => ({
		id: gold.id,
		strata: gold.strata,
		file: gold.source.file,
		bytes: readFileSync(join(CORPUS_DIR, gold.source.file)),
	}));

	const runId = buildRunId(adapter.id, model, prep, SPLIT);
	console.log(`blind pass "${pass}": ${sources.length} receipt(s) as ${runId}`);

	const artifacts = await runAll(
		adapter,
		sources,
		prep,
		{ model, prompt, promptHash: hashPrompt(prompt) },
		1,
	);
	for (const artifact of artifacts) writeArtifact(RUNS_DIR, runId, artifact);

	const manifest: RunManifest = {
		runId,
		adapter: adapter.id,
		adapterVersion: adapter.version,
		model,
		prep,
		split: SPLIT,
		repeat: 1,
		allowFloating: argv.includes("--allow-floating"),
		promptFile: "prompts/extract.v1.md",
		promptHash: hashPrompt(prompt),
		gitSha: currentGitSha(),
		corpusHash: corpusHash(all),
		createdAt: new Date().toISOString(),
	};
	writeFileSync(
		join(RUNS_DIR, runId, "manifest.json"),
		`${JSON.stringify(manifest, null, 2)}\n`,
	);

	writePassIndex({
		...readPassIndex(),
		[pass]: { runId, model, prep, vendor },
	});

	const extracted = artifacts.filter((a) => a.status === "extracted");
	const skipped = artifacts.filter((a) => a.status === "skipped");
	const failures = extracted.filter((a) => a.result.receipt === null);
	const spend = summarizeSpend(extracted.map((a) => a.result.usage?.costUsd));
	console.log(
		`${extracted.length} transcribed (${failures.length} hard failure(s)), ${skipped.length} skipped, ${formatSpend(spend, model)}`,
	);
}

/** Reads back one pass's artifacts as `receiptId -> canonical receipt or null`. */
function passReceipts(runId: string): Map<string, PassReceipt["receipt"]> {
	const byReceipt = new Map<string, PassReceipt["receipt"]>();
	for (const artifact of readArtifacts(RUNS_DIR, runId)) {
		if (artifact.status !== "extracted") continue;
		const receipt = artifact.result.receipt;
		byReceipt.set(
			artifact.receiptId,
			receipt === null ? null : canonicalReceiptSchema.parse(receipt),
		);
	}
	return byReceipt;
}

function buildDiffs(index: PassIndex): {
	diffs: ReceiptDiff[];
	skipped: { id: string; reason: string }[];
} {
	const present = Object.keys(index).sort();
	if (present.length === 0) {
		throw new Error(
			'no blind passes recorded yet — run "bench blind-check run --pass ... --model ..." first',
		);
	}
	const byPass = new Map(
		present.map((pass) => {
			const record = index[pass];
			if (!record) throw new Error(`missing record for pass ${pass}`);
			return [pass, passReceipts(record.runId)] as const;
		}),
	);

	const { entries } = loadDevEntries();
	const diffs: ReceiptDiff[] = [];
	const skipped: { id: string; reason: string }[] = [];
	for (const { gold } of entries) {
		const passes: PassReceipt[] = [];
		for (const pass of present) {
			const receipts = byPass.get(pass);
			if (!receipts?.has(gold.id)) continue;
			passes.push({ pass, receipt: receipts.get(gold.id) ?? null });
		}

		// Every pass must have read this receipt, or none of them scores it.
		// Keeping a receipt only some passes managed would give the passes
		// different denominators and break the paired comparison the family
		// delta rests on — and it would drop exactly the hardest receipts from
		// whichever pass struggled most, flattering it.
		const missing = present.filter(
			(pass) => !passes.some((p) => p.pass === pass && p.receipt !== null),
		);
		if (missing.length > 0) {
			skipped.push({
				id: gold.id,
				reason:
					passes.length === 0
						? "no blind pass accepts this input type"
						: `not read by every pass (${missing.join(", ")}), so scoring it would give the passes different denominators`,
			});
			continue;
		}
		diffs.push(diffReceipt(gold.id, gold.truth, passes));
	}
	return { diffs, skipped };
}

function worksheetCommand(): void {
	const index = readPassIndex();
	const { diffs, skipped } = buildDiffs(index);
	const previous = existsSync(WORKSHEET_PATH)
		? readWorksheet(WORKSHEET_PATH)
		: undefined;
	const runs = Object.fromEntries(
		Object.entries(index).map(([pass, record]) => [pass, record.runId]),
	);
	const sources = Object.fromEntries(
		loadDevEntries().entries.map(({ gold }) => [gold.id, gold.source.file]),
	);
	const worksheet = buildWorksheet(diffs, runs, sources, previous);

	mkdirSync(BLIND_DIR, { recursive: true });
	writeWorksheet(WORKSHEET_PATH, worksheet);
	writeFileSync(WORKSHEET_MD_PATH, renderWorksheet(worksheet));

	const carried = worksheet.rows.filter((row) => row.verdict !== "").length;
	console.log(
		`${diffs.length} receipt(s) diffed, ${skipped.length} skipped, ${worksheet.rows.length} disagreement(s) (${carried} already adjudicated)`,
	);
	console.log(`adjudicate: ${WORKSHEET_MD_PATH}`);
	console.log(`record verdicts in: ${WORKSHEET_PATH}`);
}

/** One line per distinct reason, so the report says why the sample shrank rather than only that it did. */
function groupReasons(
	skipped: readonly { id: string; reason: string }[],
): { count: number; reason: string }[] {
	const counts = new Map<string, number>();
	for (const { reason } of skipped) {
		counts.set(reason, (counts.get(reason) ?? 0) + 1);
	}
	return [...counts].map(([reason, count]) => ({ count, reason }));
}

function reportCommand(): void {
	const index = readPassIndex();
	const { diffs, skipped } = buildDiffs(index);
	if (!existsSync(WORKSHEET_PATH)) {
		throw new Error(
			'no worksheet yet — run "bench blind-check worksheet" and adjudicate it first',
		);
	}
	const worksheet: Worksheet = readWorksheet(WORKSHEET_PATH);
	const { claudePasses, reference } = splitFamily(index);
	if (!reference) {
		throw new Error(
			"no non-Anthropic pass recorded — the family delta needs one reference pass to measure against",
		);
	}
	const anchoring = computeAnchoring(diffs, worksheet, {
		claudePasses,
		reference,
	});

	if (anchoring.headlineVerdicts.unadjudicated > 0) {
		console.warn(
			`warning: ${anchoring.headlineVerdicts.unadjudicated} rawName disagreement(s) still unadjudicated — the gold error rate below is incomplete`,
		);
	}

	const prompt = readFileSync(PROMPT_PATH, "utf-8");
	const { entries, all } = loadDevEntries();

	const markdown = renderAnchoringReport(anchoring, {
		claudePasses,
		referencePass: reference,
		models: Object.fromEntries(
			Object.entries(index).map(([pass, record]) => [pass, record.model]),
		),
		runIds: worksheet.runs,
		promptFile: "prompts/extract.v1.md",
		promptHash: hashPrompt(prompt),
		prep: index[reference]?.prep ?? "raw",
		split: SPLIT,
		gitSha: currentGitSha(),
		corpusHash: corpusHash(all),
		excluded: groupReasons(skipped),
		generatedAt: new Date().toISOString(),
	});

	writeReport(
		REPORT_PATH,
		markdown,
		collectForbiddenStrings(
			all.map(({ gold }) => ({
				id: gold.id,
				strata: gold.strata,
				truth: gold.truth,
			})),
		),
	);
	console.log(
		`wrote ${REPORT_PATH} (${entries.length} dev receipt(s), ${diffs.length} diffed)`,
	);
}

async function main(): Promise<void> {
	const argv = process.argv.slice(2);
	const command = argv[0];
	switch (command) {
		case "run":
			return runPass(argv);
		case "worksheet":
			return worksheetCommand();
		case "report":
			return reportCommand();
		default:
			throw new Error(
				`usage: bench blind-check <run|worksheet|report>, got "${command ?? ""}"`,
			);
	}
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
