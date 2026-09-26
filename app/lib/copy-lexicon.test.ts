import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Enforces the mechanical half of docs/voice-and-tone.md: the words and
 * punctuation the guide rules out. Judgement calls (sentence case, "receipt"
 * vs "scan" as a noun, whether a full stop belongs) stay with review.
 *
 * Every string literal, template literal (read whole, interpolations as "x")
 * and JSX text node in app/ is checked, except:
 * - tests and the `dev.flow-*` galleries, which quote copy rather than own it;
 * - lowercase tokens with no spaces — code values, keys, import paths;
 * - arguments to `console.*`, which developers read, not users;
 * - the one statement, property or attribute directly under a
 *   `// copy-lexicon-ignore: <reason>` comment (a model prompt, an env-var
 *   error). It doesn't cover the rest of the block. Always give the reason.
 *
 * Copy written before the guide is grandfathered in `baseline`: file → how
 * many hits that file had when the rule arrived. The check is exact, so it
 * ratchets both ways: a new hit anywhere fails, and so does a file that got
 * cleaner without its entry shrinking. A copy sweep fixes its files, then
 * deletes their entries. When a rule's baseline is empty, it's fully on.
 */

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));
const IGNORE_MARKER = "copy-lexicon-ignore";
const CODE_VALUE = /^[a-z0-9_./~@:#-]*$/;

type Rule = {
	id: string;
	/** What the guide says instead; shown on failure. */
	fix: string;
	pattern: RegExp;
	baseline: Record<string, number>;
};

const RULES: Rule[] = [
	{
		id: "account-words",
		fix: "Sign in · Sign out · Create account — never Log in, Log out or Sign up",
		pattern: /\b[Ll]og (?:in|out)\b|\b[Ss]ign up\b/g,
		baseline: {
			"routes/auth/login.tsx": 1,
			"routes/auth/register.tsx": 3,
			"routes/marketing.tsx": 2,
		},
	},
	{
		id: "error-openers",
		fix: 'open an error with "Couldn\'t …", then say what to do next',
		pattern: /\b(?:Failed to|Could not|Unable to|Cannot)\b/g,
		baseline: {
			"components/dashboard/subcategory-list.tsx": 1,
			"lib/cloudinary-upload.client.ts": 1,
			"lib/cloudinary.server.ts": 1,
			"lib/inbound-address.server.ts": 2,
			"lib/inbound-email.server.ts": 3,
			"lib/openai.server.ts": 1,
			"lib/receipt-ingest.server.ts": 6,
			"lib/receipts.server.ts": 2,
			"routes/api/check-duplicate.ts": 3,
			"routes/auth/forgot-password.tsx": 1,
			"routes/auth/login.tsx": 1,
			"routes/auth/register.tsx": 1,
			"routes/auth/reset-password.tsx": 1,
			"routes/dashboard.tsx": 1,
			"routes/prices.tsx": 1,
			"routes/receipts.$id.tsx": 1,
			"routes/receipts.tsx": 1,
			"routes/resources.subcategory-items.tsx": 1,
			"routes/to-review.receipt.tsx": 1,
			"routes/to-review.tsx": 1,
			"routes/upload.tsx": 2,
		},
	},
	{
		id: "vendor-names",
		fix: "say what happened to the receipt, not which service did it",
		pattern:
			/\b(?:OpenAI|Cloudinary|Turso|Resend|Vercel|GPT)\b|\bimage host\b/g,
		baseline: {
			"lib/cloudinary-upload.client.ts": 1,
			"lib/cloudinary.server.ts": 1,
			"lib/openai.server.ts": 4,
			"routes/upload.tsx": 1,
		},
	},
	{
		id: "please",
		fix: 'drop "Please" — the instruction is enough ("Try again.")',
		pattern: /\b[Pp]lease\b/g,
		baseline: {
			"lib/auth-rate-limit.server.ts": 1,
			"lib/cloudinary-upload.client.ts": 1,
			"lib/file-type.ts": 2,
			"lib/openai.server.ts": 4,
			"lib/rate-limit.server.ts": 1,
			"lib/receipt-ingest.server.ts": 6,
			"lib/receipt-upload.ts": 2,
			"routes/receipts.$id.tsx": 1,
			"routes/to-review.receipt.tsx": 1,
			"routes/to-review.tsx": 4,
			"routes/upload.tsx": 7,
		},
	},
	{
		id: "exclamation",
		fix: "no exclamation marks",
		pattern: /[\p{L}\d)'’]!(?=\s|$)/gu,
		baseline: {
			"root.tsx": 1,
		},
	},
	{
		id: "store-not-shop",
		fix: '"store", not "shop"',
		pattern: /\b[Ss]hops?\b/g,
		baseline: {
			"components/prices/price-history-card.tsx": 2,
			"routes/prices.tsx": 1,
		},
	},
	{
		id: "item-not-line",
		fix: '"item", not "line", for a row on a receipt',
		pattern: /(?:^|\s)[Ll]ines?(?=[\s.,:;]|$)/g,
		baseline: {
			"components/receipts/receipt-view.tsx": 2,
			"components/review/non-food-cue.tsx": 3,
			"components/review/review-item-row.tsx": 1,
			"lib/reconciliation.ts": 2,
			"lib/saved-receipt-draft.ts": 1,
			"routes/dashboard.tsx": 1,
			"routes/receipts.tsx": 1,
		},
	},
	{
		id: "implementation-words",
		fix: 'say what the user sees: "read", "photo", "scans" — not extraction, schema, blob, quota or credits',
		pattern: /\b(?:[Ee]xtraction|[Ss]chema|[Bb]lobs?|[Qq]uota|[Cc]redits?)\b/g,
		baseline: {
			"lib/env.server.ts": 1,
			"lib/openai.server.ts": 1,
			"lib/receipt-ingest.server.ts": 1,
			"routes/marketing.tsx": 1,
			"routes/upload.tsx": 1,
		},
	},
	{
		id: "device-neutral",
		fix: 'keep it device-neutral ("choose files"), not "your computer"',
		pattern: /\b(?:your|the) computer\b/g,
		baseline: {
			"components/upload/dropzone.tsx": 1,
			"routes/upload.tsx": 1,
		},
	},
	{
		id: "ascii-ellipsis",
		fix: 'use "…", not three full stops',
		pattern: /(?<!\.)\.{3}(?!\.)/g,
		baseline: {},
	},
	{
		id: "spaced-hyphen",
		fix: 'use an en dash for ranges and an em dash for a break, not " - "',
		pattern: /\S - \S/g,
		baseline: {
			"lib/email.server.ts": 1,
			"lib/format.ts": 1,
			"lib/period-comparison.ts": 1,
			"lib/reconciliation.ts": 1,
		},
	},
	{
		id: "oxford-comma",
		fix: 'no comma before the last "and"/"or" in a list (UK style)',
		pattern: /\b[\p{L}-]+, [\p{L}-]+(?: [\p{L}-]+)?, (?:and|or)\b/gu,
		baseline: {
			"lib/file-type.ts": 1,
			"routes/marketing.tsx": 1,
			"routes/upload.tsx": 1,
		},
	},
	{
		id: "us-spelling",
		fix: "en-GB spelling: categorised, itemised, organise, recognise, summarise",
		pattern:
			/\b\w*(?:categori|itemi|organi|recogni|summari|customi|prioriti|finali|analy)z\w*/gi,
		baseline: {
			"lib/receipt-taxonomy.ts": 2,
		},
	},
];

type Hit = { rule: string; text: string; line: number };

/** Every lexicon hit in a source file's user-facing strings. */
function findHits(source: string, fileName: string, rules = RULES): Hit[] {
	const sf = ts.createSourceFile(
		fileName,
		source,
		ts.ScriptTarget.Latest,
		true,
		fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
	);
	const hits: Hit[] = [];

	const check = (node: ts.Node, text: string) => {
		for (const rule of rules) {
			for (const match of text.matchAll(rule.pattern)) {
				hits.push({
					rule: rule.id,
					text: match[0].trim(),
					line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
				});
			}
		}
	};

	const visit = (node: ts.Node): void => {
		if (isIgnored(node, source) || isConsoleCall(node)) return;
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
			// A lowercase token with no spaces is a code value, key or path
			// ("quota", "~/lib/extraction-schema") — unless it's the noun handed
			// to `describeCount`, which renders it ("3 lines").
			if (!CODE_VALUE.test(node.text) || isCountedNoun(node)) {
				check(node, node.text);
			}
		} else if (ts.isTemplateExpression(node)) {
			// Read the template whole, each `${…}` standing in as "x", so
			// `${from} - ${to}` and `${name}!` are seen the way they render.
			// The expressions themselves are still visited below.
			const text = [
				node.head.text,
				...node.templateSpans.map((span) => `x${span.literal.text}`),
			].join("");
			check(node, text);
		} else if (ts.isJsxText(node)) {
			// JSX collapses the whitespace a formatter wraps text across.
			check(node, node.text.replace(/\s+/g, " "));
		}
		ts.forEachChild(node, visit);
	};
	visit(sf);
	return hits;
}

function isIgnored(node: ts.Node, source: string): boolean {
	const comments = ts.getLeadingCommentRanges(source, node.getFullStart());
	return (
		comments?.some((c) => source.slice(c.pos, c.end).includes(IGNORE_MARKER)) ??
		false
	);
}

function isCountedNoun(node: ts.Node): boolean {
	const call = node.parent;
	return (
		ts.isCallExpression(call) &&
		ts.isIdentifier(call.expression) &&
		call.expression.text === "describeCount"
	);
}

function isConsoleCall(node: ts.Node): boolean {
	return (
		ts.isCallExpression(node) &&
		ts.isPropertyAccessExpression(node.expression) &&
		ts.isIdentifier(node.expression.expression) &&
		node.expression.expression.text === "console"
	);
}

function appSourceFiles(): string[] {
	return readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
		.filter((file) => /\.tsx?$/.test(file))
		.filter((file) => !/\.test\.tsx?$/.test(file))
		.filter((file) => !/(^|\/)dev\.flow-/.test(file))
		.sort();
}

const ids = (hits: Hit[]) => hits.map((hit) => hit.rule);

describe("findHits", () => {
	it("flags banned words in strings, templates and JSX text", () => {
		const src = [
			`const a = "Failed to save";`,
			`const b = \`Log in as \${name}\`;`,
			"const c = <p>Scanned in the shop</p>;",
			`const d = describeCount(n, "line");`,
		].join("\n");
		expect(ids(findHits(src, "x.tsx"))).toEqual([
			"error-openers",
			"account-words",
			"store-not-shop",
			"item-not-line",
		]);
	});

	it("ignores code, console calls and marked strings", () => {
		const src = [
			`const shop = login(); // Failed to — only a comment`,
			`console.error("Could not reach OpenAI!");`,
			"// copy-lexicon-ignore: model-facing prompt",
			`const prompt = "Please classify each line, and so on...";`,
		].join("\n");
		expect(findHits(src, "x.ts")).toEqual([]);
	});

	it("ignores a marked return of a multi-line template", () => {
		const src = [
			"function prompt(names: string[]) {",
			"\t// copy-lexicon-ignore: model-facing prompt",
			`\treturn \`Classify each line below, please.`,
			`\${names.join(", ")}\`;`,
			"}",
		].join("\n");
		expect(findHits(src, "x.ts")).toEqual([]);
	});

	it("reads a template whole, across its interpolations", () => {
		const src = [
			`const range = \`\${from} - \${to}\`;`,
			`const done = \`Saved \${name}!\`;`,
		].join("\n");
		expect(ids(findHits(src, "x.ts"))).toEqual([
			"spaced-hyphen",
			"exclamation",
		]);
	});

	it("reads class names and paths as non-copy", () => {
		const src = [
			`<p className="line-clamp-2 !px-0 underline" />;`,
			`const path = "/login"; const key = "shopId"; const reason = "quota";`,
			`import { schema } from "~/lib/extraction-schema";`,
		].join("\n");
		expect(findHits(src, "x.tsx")).toEqual([]);
	});

	it("catches punctuation the guide rules out", () => {
		const src = [
			`"Saved!";`,
			`"Loading...";`,
			`"Reset your password - Receipts Scanner";`,
			`"PDF, JPEG, PNG, or HEIC";`,
		].join("\n");
		expect(ids(findHits(src, "x.ts"))).toEqual([
			"exclamation",
			"ascii-ellipsis",
			"spaced-hyphen",
			"oxford-comma",
		]);
	});

	it("allows the words the guide asks for", () => {
		const src = [
			`"Couldn't save your receipt. Try again.";`,
			`"Sign in"; "Create account"; "Where you shopped";`,
			`"Name, email and password"; "1–18 Aug"; "Loading…";`,
			`"No categorised items in this period.";`,
		].join("\n");
		expect(findHits(src, "x.ts")).toEqual([]);
	});
});

describe("copy in app/", () => {
	const files = appSourceFiles();
	const hitsByFile = new Map(
		files.map((file) => [
			file,
			findHits(readFileSync(join(APP_DIR, file), "utf8"), file),
		]),
	);

	for (const rule of RULES) {
		it(`${rule.id}: ${rule.fix}`, () => {
			const offenders: string[] = [];
			const drift: string[] = [];
			for (const [file, hits] of hitsByFile) {
				const own = hits.filter((hit) => hit.rule === rule.id);
				const allowed = rule.baseline[file] ?? 0;
				if (own.length > allowed) {
					offenders.push(
						...own.map((hit) => `app/${file}:${hit.line} "${hit.text}"`),
					);
				} else if (own.length < allowed) {
					drift.push(`app/${file}: baseline ${allowed}, now ${own.length}`);
				}
			}
			for (const file of Object.keys(rule.baseline)) {
				if (!hitsByFile.has(file)) drift.push(`app/${file}: file is gone`);
			}

			expect(offenders, "new copy breaks the guide").toEqual([]);
			expect(drift, "copy got cleaner — shrink the baseline").toEqual([]);
		});
	}
});
