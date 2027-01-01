import { demoPicturePath } from "~/lib/demo-picture.server";
import { demoAnchor, SAMPLE_REVIEWS } from "~/lib/demo-receipts.server";
import { resolveDbConfig } from "../../db/config";

/**
 * Whether this is a preview or a computer of our own, whose databases hold
 * nobody's receipts. A dev server can be pointed at the real one, and then it
 * isn't (`USE_REMOTE_DB`).
 */
export const isForTrying = (): boolean =>
	process.env.VERCEL_ENV === "preview" ||
	(import.meta.env.DEV && !resolveDbConfig().isRemote);

/** The address of an account made for trying things out (`/demo/try`). */
const TRYING_DOMAIN = "@receipts-scanner.invalid";

export const tryingEmail = (id: string): string => `sam-${id}${TRYING_DOMAIN}`;

/** Drawn receipts that such an account can upload, or none for any other. */
export function samplesToUpload(
	{ email }: { email: string },
	now: Date = new Date(),
): string[] {
	if (!email.endsWith(TRYING_DOMAIN) || !isForTrying()) return [];
	const anchor = demoAnchor(now);
	return SAMPLE_REVIEWS.map(({ id }) => demoPicturePath(id, anchor));
}
