// First, and on its own: it loads `.env`, which the app modules below read as
// soon as they are imported.
import "../db/config";
import type OpenAI from "openai";
import { describeError } from "../app/lib/describe-error";
import {
	buildClassificationPrompt,
	CLASSIFICATION_MODELS,
	type ClassificationModel,
	classifyWith,
	getOpenAIClient,
} from "../app/lib/openai.server";
import { listedProductNamed } from "../app/lib/product-list";
import { LABELLED_NAMES } from "./labelled-names";

const SEND_FLAG = "--send";
const COMMAND = "npm run scan:check-picks --";

/** About what a receipt has, so a call takes about as long as a real one. */
const NAMES_PER_CALL = 18;
/** The labelled names come from many stores, so no one of them is right. */
const STORE = "Supermarket";

/** US dollars per million tokens, for the estimate and the bill. */
const PRICES: Record<ClassificationModel, { input: number; output: number }> = {
	"gpt-4o-mini-2024-07-18": { input: 0.15, output: 0.6 },
	"gpt-5.4-mini-2026-03-17": { input: 0.75, output: 4.5 },
	"gpt-6-luna": { input: 0.1, output: 0.5 },
};
/** Rough, and on the high side: a token is nearer four characters of English. */
const CHARACTERS_PER_TOKEN = 3.5;
const ANSWER_TOKENS_PER_NAME = 30;
/** What a model that reasons may think before it answers. It is billed as output. */
const REASONING_TOKENS_PER_CALL = 2_000;

const MODELS = Object.keys(CLASSIFICATION_MODELS) as ClassificationModel[];

type LabelledName = (typeof LABELLED_NAMES)[number];

const CALLS: LabelledName[][] = Array.from(
	{ length: Math.ceil(LABELLED_NAMES.length / NAMES_PER_CALL) },
	(_, i) => LABELLED_NAMES.slice(i * NAMES_PER_CALL, (i + 1) * NAMES_PER_CALL),
);

const printedNames = (names: LabelledName[]): string[] =>
	names.map(([printed]) => printed);

const sum = (numbers: number[]): number =>
	numbers.reduce((total, each) => total + each, 0);

const dollars = (
	model: ClassificationModel,
	tokens: { input: number; output: number },
): number =>
	(tokens.input * PRICES[model].input + tokens.output * PRICES[model].output) /
	1_000_000;

const share = (part: number, whole: number): string =>
	`${part} of ${whole} (${whole === 0 ? 0 : Math.round((100 * part) / whole)}%)`;

/** What one model would cost, at full price: OpenAI may charge less for repeats. */
function estimate(model: ClassificationModel): number {
	const characters = sum(
		CALLS.map(
			(names) => buildClassificationPrompt(STORE, printedNames(names)).length,
		),
	);
	const reasoning =
		"reasoning" in CLASSIFICATION_MODELS[model] ? REASONING_TOKENS_PER_CALL : 0;
	return dollars(model, {
		input: characters / CHARACTERS_PER_TOKEN,
		output:
			LABELLED_NAMES.length * ANSWER_TOKENS_PER_NAME + CALLS.length * reasoning,
	});
}

/** Sends every name to one model, a receipt's worth at a time, and says how it did. */
async function check(
	client: OpenAI,
	model: ClassificationModel,
): Promise<string> {
	const seconds: number[] = [];
	const mistakes: string[] = [];
	const tokens = { input: 0, output: 0 };
	let missed = 0;
	let rightAsked = 0;
	let wrongAsked = 0;

	for (const names of CALLS) {
		const startedAt = performance.now();
		const { classification, usage } = await classifyWith(
			client,
			model,
			STORE,
			printedNames(names),
		);
		seconds.push((performance.now() - startedAt) / 1000);
		tokens.input += usage?.input_tokens ?? 0;
		tokens.output += usage?.output_tokens ?? 0;

		for (const [i, [printed, expected]] of names.entries()) {
			const { productType, scanPick } = classification.items[i];
			const isMissed = scanPick.productId === null;
			const isAsked = !isMissed && scanPick.choices !== undefined;
			if (scanPick.productId === listedProductNamed(expected)?.id) {
				if (isAsked) rightAsked++;
				continue;
			}
			if (isMissed) missed++;
			if (isAsked) wrongAsked++;
			const answer = isMissed
				? `not on the list, suggests "${productType}"`
				: `${productType}${isAsked ? " (unsure)" : ""}`;
			mistakes.push(`  ${printed}: ${answer}. It is ${expected}.`);
		}
	}

	const total = LABELLED_NAMES.length;
	const right = total - mistakes.length;
	return [
		model,
		`  Right: ${share(right, total)}`,
		`  Wrongly not on the list: ${missed}`,
		`  Unsure: ${rightAsked + wrongAsked}. That is ${share(rightAsked, right)} right picks`,
		`    and ${share(wrongAsked, mistakes.length - missed)} wrong ones.`,
		`  Time per call: ${(sum(seconds) / seconds.length).toFixed(1)} s on average, ` +
			`${Math.max(...seconds).toFixed(1)} s at most, ${seconds[0].toFixed(1)} s for the first`,
		`  Tokens: ${tokens.input} in, ${tokens.output} out, about $${dollars(model, tokens).toFixed(3)}`,
		...(mistakes.length > 0 ? ["  Mistakes:", ...mistakes] : []),
	].join("\n");
}

/**
 * Measures how well the scan picks products: sends names whose product is known
 * (`labelled-names.ts`) through the app's own prompt, answer format and checks.
 *
 * Every call costs money, so it only says what it would do until it is told to
 * send. Name one or more models to leave the others out.
 */
async function main() {
	const args = process.argv.slice(2);
	const named = args.filter((arg) => arg !== SEND_FLAG);
	const unknown = named.find((arg) => !MODELS.some((model) => model === arg));
	if (unknown) {
		throw new Error(`${unknown} isn't one of: ${MODELS.join(", ")}.`);
	}
	const models = MODELS.filter(
		(model) => named.length === 0 || named.includes(model),
	);

	console.log(
		`${LABELLED_NAMES.length} names, ${CALLS.length} calls a model, ` +
			`${models.length * CALLS.length} calls in all.`,
	);
	for (const model of models) {
		console.log(`  ${model}: about $${estimate(model).toFixed(3)}`);
	}
	console.log(`  Together: about $${sum(models.map(estimate)).toFixed(2)}`);

	if (!args.includes(SEND_FLAG)) {
		console.log(
			`\nNothing was sent. To send it: ${[COMMAND, SEND_FLAG, ...named].join(" ")}`,
		);
		return;
	}

	const client = getOpenAIClient();
	// Side by side, as each only waits for its own answers.
	const reports = await Promise.all(
		models.map((model) =>
			check(client, model).catch(
				(error: unknown) => `${model}\n  Stopped: ${describeError(error)}`,
			),
		),
	);
	console.log(`\n${reports.join("\n\n")}`);
}

main().catch((err) => {
	console.error("Couldn't check the scan's picks:", describeError(err));
	process.exit(1);
});
