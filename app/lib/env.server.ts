import { z } from "zod";
import { resetLinkOrigin } from "./reset-link";

/**
 * Environment validation, scoped by blast radius.
 *
 * The distinction matters more than the validation does: anything checked at
 * import time takes down *every* route when it is absent, because
 * `auth.server.ts` is on the path of all of them. So only keys the whole app
 * genuinely cannot serve a request without belong in `env` — a key that one
 * feature needs is validated when that feature runs, and its absence breaks
 * that feature alone.
 *
 * Database env vars (DB_FILE_NAME, DB_URL, DB_AUTH_TOKEN, USE_REMOTE_DB) are
 * validated separately in db/config.ts, which already fails loudly with a
 * local/remote-specific message — this schema deliberately does not
 * duplicate that.
 */

const globalSchema = z.object({
	BETTER_AUTH_SECRET: z.string().min(1, "required to sign sessions"),
	// Optional on purpose. Better Auth infers its base URL from the incoming
	// request when this is unset, which is how production ran before it was
	// ever validated. Requiring it took the whole site down on a deployment
	// that had never needed it. Worth setting explicitly all the same — an
	// inferred base URL is derived from the Host header, which also builds
	// password-reset links.
	BETTER_AUTH_URL: z.string().min(1).optional(),
	// Blank counts as unset: `.env.example` ships it blank.
	RESEND_API_KEY: z
		.string()
		.optional()
		.transform((key) => key || undefined),
	RESEND_FROM_EMAIL: z.string().min(1).default("onboarding@resend.dev"),
});

const openaiSchema = z.object({
	OPENAI_API_KEY: z.string().min(1, "required to extract receipts"),
});

// Trimmed because these three are pasted into a deployment's env UI by hand and
// a trailing newline survives `.min(1)` — it then goes into the upload
// signature and the `api_key` form field, where Cloudinary cannot match the key
// and falls back to treating the request as an (unauthorised) unsigned upload.
const cloudinarySchema = z.object({
	CLOUDINARY_CLOUD_NAME: z
		.string()
		.trim()
		.min(1, "required to store receipt PDFs"),
	CLOUDINARY_API_KEY: z
		.string()
		.trim()
		.min(1, "required to store receipt PDFs"),
	CLOUDINARY_API_SECRET: z
		.string()
		.trim()
		.min(1, "required to store receipt PDFs"),
});

/**
 * Email intake through Resend Inbound. Every key is required *together*, and
 * the feature is simply off when any is missing: the webhook route answers 404
 * rather than throwing, since a deployment that never set up a receiving
 * domain is not misconfigured, just not using email.
 *
 * `RESEND_API_KEY` is repeated from the global schema because it is optional
 * there (password reset degrades to a console log) but not here — the webhook
 * only carries attachment metadata, so without the key nothing can be read.
 */
const inboundEmailSchema = z.object({
	RESEND_API_KEY: z.string().trim().min(1),
	RESEND_WEBHOOK_SECRET: z.string().trim().min(1),
	// Lowercased so an address is compared on its domain the way mail routing
	// compares it: case-insensitively.
	INBOUND_EMAIL_DOMAIN: z
		.string()
		.trim()
		.min(1)
		.transform((domain) => domain.toLowerCase()),
});

export type Env = z.infer<typeof globalSchema>;
export type InboundEmailEnv = z.infer<typeof inboundEmailSchema>;
export type OpenAIEnv = z.infer<typeof openaiSchema>;
export type CloudinaryEnv = z.infer<typeof cloudinarySchema>;

export function parseEnv<T extends z.ZodType>(
	schema: T,
	source: NodeJS.ProcessEnv,
	feature?: string,
): z.infer<T> {
	const result = schema.safeParse(source);
	if (!result.success) {
		const missing = result.error.issues
			.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
			.join("\n");
		const scope = feature ? ` for ${feature}` : "";
		throw new Error(
			`Invalid environment configuration${scope}:\n${missing}\n\nCheck .env against .env.example.`,
		);
	}
	return result.data;
}

/** Checked at import: without these the app cannot serve any request. */
export const env: Env = parseEnv(globalSchema, process.env);

/**
 * Feature-scoped accessors. Each throws only when the feature is used, so a
 * missing key degrades that feature instead of the whole deployment. Memoized
 * so a valid environment is parsed once.
 */
function once<T>(read: () => T): () => T {
	let value: T | undefined;
	return () => {
		if (value === undefined) value = read();
		return value;
	};
}

export const requireOpenAIEnv = once(() =>
	parseEnv(openaiSchema, process.env, "receipt extraction"),
);

/**
 * Dev and Preview must never share Cloudinary files with production: a
 * discard deletes the file. `PROD_CLOUDINARY_CLOUD_NAME` names the production
 * cloud; outside production, pointing at it is refused. Unset, the check is off.
 * Production is detected by `VERCEL_ENV`, which Vercel sets on its own.
 */
export function assertNotProductionCloud(
	cloudinary: CloudinaryEnv,
	source: NodeJS.ProcessEnv,
): void {
	const prodCloud = source.PROD_CLOUDINARY_CLOUD_NAME?.trim().toLowerCase();
	if (!prodCloud || source.VERCEL_ENV === "production") return;
	if (cloudinary.CLOUDINARY_CLOUD_NAME.trim().toLowerCase() === prodCloud) {
		throw new Error(
			`CLOUDINARY_CLOUD_NAME is the production cloud ("${prodCloud}"), but this is not a production deployment. Use the dev cloud's keys here.`,
		);
	}
}

export const requireCloudinaryEnv = once(() => {
	const cloudinary = parseEnv(cloudinarySchema, process.env, "receipt storage");
	assertNotProductionCloud(cloudinary, process.env);
	return cloudinary;
});

/**
 * The email-intake config, or `null` when the feature is not set up.
 *
 * Not memoized and not throwing, unlike the `require*` accessors above: a
 * missing key here is a valid, feature-off deployment rather than an error.
 */
export function readInboundEmailEnv(
	source: NodeJS.ProcessEnv = process.env,
): InboundEmailEnv | null {
	const result = inboundEmailSchema.safeParse(source);
	return result.success ? result.data : null;
}

/**
 * This deployment's own origin, for a request it makes to itself: the
 * configured `BETTER_AUTH_URL` when there is one, since the incoming request's
 * Host header is whatever its sender wrote.
 */
export function selfOrigin(request: Request): string {
	const configured = env.BETTER_AUTH_URL;
	return configured && URL.canParse(configured)
		? new URL(configured).origin
		: new URL(request.url).origin;
}

/** The origin for a link in a password-reset email; see `resetLinkOrigin`. */
export function resetOrigin(request: Request): string | null {
	return resetLinkOrigin({
		configured: env.BETTER_AUTH_URL,
		vercelEnv: process.env.VERCEL_ENV,
		vercelProductionHost: process.env.VERCEL_PROJECT_PRODUCTION_URL,
		requestUrl: request.url,
	});
}
