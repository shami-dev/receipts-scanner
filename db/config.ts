import { config as loadEnvFile } from "dotenv";

/**
 * Single source of truth for which database this process talks to.
 *
 * The rule is *local unless proven otherwise*: outside production, a remote
 * URL is only reachable when `USE_REMOTE_DB` is set, and the Turso credentials
 * themselves live in `.env.remote`, which is loaded only under that opt-in.
 * `npm run dev` therefore cannot see production even by accident.
 */

const DEFAULT_LOCAL_URL = "file:db/data/local.db";
const REMOTE_ENV_FILE = ".env.remote";

loadEnvFile();

/** `USE_REMOTE_DB` is the loud, deliberate opt-in to a non-local database. */
export const remoteOptIn = isTruthy(process.env.USE_REMOTE_DB);

if (remoteOptIn) {
	// Turso credentials are kept out of `.env` so that no command which does
	// not opt in can resolve them, whatever it does with `process.env`.
	loadEnvFile({ path: REMOTE_ENV_FILE });
}

function isTruthy(value: string | undefined): boolean {
	if (!value) return false;
	const normalized = value.trim().toLowerCase();
	return normalized !== "" && normalized !== "0" && normalized !== "false";
}

/**
 * Anything that is not a local file is remote. Deliberately conservative: a
 * self-hosted sqld on `http://localhost:8080` counts as remote and needs the
 * opt-in, because guessing wrong in the other direction is unrecoverable.
 */
export function isRemoteUrl(url: string): boolean {
	return !url.startsWith("file:") && url !== ":memory:";
}

/** Safe for logs and error messages — strips any embedded credentials. */
export function describeDbUrl(url: string): string {
	return url.replace(/\/\/[^@/]*@/, "//***@");
}

export type DbConfig = {
	url: string;
	authToken?: string;
	isRemote: boolean;
};

/**
 * Resolves the database target, throwing rather than silently connecting to a
 * remote database from a development process.
 */
export function resolveDbConfig(): DbConfig {
	// `VERCEL` is checked alongside NODE_ENV deliberately: the guard failing
	// open would be a dev-machine data bug, but failing *closed* on a deploy
	// would be an outage, so the deployed environment gets two ways to say so.
	const isDeployed =
		process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
	const remoteAllowed = isDeployed || remoteOptIn;

	const localUrl = process.env.DB_FILE_NAME || DEFAULT_LOCAL_URL;
	const url = remoteAllowed ? process.env.DB_URL || localUrl : localUrl;
	const isRemote = isRemoteUrl(url);

	if (isRemote && !remoteAllowed) {
		throw new Error(
			`Refusing to open the remote database ${describeDbUrl(url)} with ` +
				`NODE_ENV=${process.env.NODE_ENV ?? "undefined"}. Development ` +
				`defaults to ${DEFAULT_LOCAL_URL}; set DB_FILE_NAME to a "file:" URL, ` +
				`or set USE_REMOTE_DB=1 to opt in to the remote database on purpose.`,
		);
	}

	const authToken = isRemote ? process.env.DB_AUTH_TOKEN : undefined;
	return authToken ? { url, authToken, isRemote } : { url, isRemote };
}
