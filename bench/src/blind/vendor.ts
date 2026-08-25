/**
 * Which adapter runs a given blind pass. Kept out of `cli/blind-check.ts` so
 * it can be unit-tested without importing a module whose top level runs the
 * CLI.
 */

export type Vendor = "anthropic" | "openai";

/** Explicit `--vendor` wins; otherwise the model id decides, which is unambiguous for these two. */
export function vendorFor(model: string, explicit?: string): Vendor {
	if (explicit === "anthropic" || explicit === "openai") return explicit;
	if (explicit !== undefined) {
		throw new Error(
			`--vendor must be "anthropic" or "openai", got "${explicit}"`,
		);
	}
	return model.startsWith("claude") ? "anthropic" : "openai";
}
