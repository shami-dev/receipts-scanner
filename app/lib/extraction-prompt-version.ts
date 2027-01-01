/**
 * Which extraction prompt is live — for the app and the bench alike.
 *
 * Every version is a file of its own under `app/lib/prompts/`, and none is
 * ever edited once it has been sent: its hash is what makes the bench runs
 * made under it comparable (`bench/src/prompt.test.ts` pins each one). A
 * change of wording is a new file and a new entry here.
 *
 * `EXTRACTION_PROMPT_VERSION` is the one switch. The app inlines the file it
 * names (`extraction-prompt.server.ts`), the bench reads the same file off
 * disk (`bench/src/prompt.ts`), and both send the request text that goes with
 * it — so going back to v1 is a one-line change that takes both with it.
 *
 * The switch picks the words, not the JSON schema. The fields v2 to v4 added
 * to the shared contract (`isDeposit`, the `l` unit, `cardBalanceUsedCents`,
 * `amountDueCents`) stay either way: an older version just never tells the model about them, so
 * it answers them unprompted.
 *
 * Plain TS with no imports: the bench runs under `tsx` and cannot load the
 * app's `?raw` imports, so this is the part of the choice both can share.
 */

export const EXTRACTION_PROMPT_VERSIONS = ["v1", "v2", "v3", "v4"] as const;

export type ExtractionPromptVersion =
	(typeof EXTRACTION_PROMPT_VERSIONS)[number];

/**
 * v2 added the date, unit (`l`) and deposit rules. v3 stops assuming that a
 * discount printed under an item comes off its price — the receipt's own sum
 * decides — and reads spent card balance as payment. v4 tells that balance from
 * a store card the total was paid with, and copies the printed total to pay.
 * None of them has been through a bench run yet; v1 is the version every stored run was scored under.
 */
export const EXTRACTION_PROMPT_VERSION: ExtractionPromptVersion = "v4";

/** Repo-relative — what every bench manifest records as its `promptFile`. */
export function extractionPromptFile(version: ExtractionPromptVersion): string {
	return `app/lib/prompts/extract.${version}.md`;
}

/**
 * The text sent with the receipt itself.
 *
 * The date rule, from v2 on, rules a reading out when it would put the receipt after
 * today, which a fixed prompt can't know, so today's date travels here
 * instead. It is the UTC date; the prompt allows a day either way for that.
 * v1 never mentions today, and keeps the exact message its runs were sent.
 */
export function extractionRequestText(
	version: ExtractionPromptVersion,
	now: Date = new Date(),
): string {
	if (version === "v1") return "Extract this receipt.";
	return `Extract this receipt. Today's date is ${now.toISOString().slice(0, 10)}.`;
}
