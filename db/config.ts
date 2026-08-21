import { existsSync } from "node:fs";
import { dirname } from "node:path";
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

/** The directory a `file:` URL would be created in, or `null` for `:memory:`. */
export function localDirectoryFor(url: string): string | null {
	if (url === ":memory:") return null;
	const path = url.replace(/^file:/, "").split("?")[0];
	return dirname(path) || ".";
}

export type DbConfigDeps = {
	/** Injected so the resolver stays testable without touching the filesystem. */
	directoryExists?: (path: string) => boolean;
};

/**
 * Resolves the database target from an explicit environment.
 *
 * Both directions are guarded, because both are silent failures:
 *
 * - a *development* process must never reach a remote database — that is a
 *   data-loss bug;
 * - a *deployed* process must never fall back to a local file — `db/data/`
 *   does not exist in a serverless bundle and the filesystem is read-only, so
 *   the fallback surfaces as an unreadable libSQL connection error on every
 *   route rather than as a configuration problem.
 *
 * The second case is the one that took production down: a missing `DB_URL`
 * and an undetected deployment both used to collapse into the same quiet
 * `|| localUrl`. Neither is guessable from the resulting error, so each now
 * throws while it still knows which one happened.
 */
export function resolveDbConfigFrom(
	env: NodeJS.ProcessEnv,
	deps: DbConfigDeps = {},
): DbConfig {
	// `VERCEL` is checked alongside NODE_ENV deliberately: the guard failing
	// open would be a dev-machine data bug, but failing *closed* on a deploy
	// would be an outage, so the deployed environment gets two ways to say so.
	const isDeployed = env.NODE_ENV === "production" || env.VERCEL === "1";
	const optIn = isTruthy(env.USE_REMOTE_DB);
	const remoteAllowed = isDeployed || optIn;

	const localUrl = env.DB_FILE_NAME || DEFAULT_LOCAL_URL;

	if (remoteAllowed) {
		const remoteUrl = env.DB_URL?.trim();

		if (!remoteUrl) {
			const cause = isDeployed
				? `This process is deployed (NODE_ENV=${env.NODE_ENV ?? "undefined"}, ` +
					`VERCEL=${env.VERCEL ?? "undefined"}), so DB_URL must be set — ` +
					`check that it is scoped to this environment.`
				: `USE_REMOTE_DB is set, so DB_URL must be set — ${REMOTE_ENV_FILE} ` +
					`is missing or does not define it.`;
			throw new Error(
				`DB_URL is empty and there is no safe fallback. ${cause} Refusing to ` +
					`open the local database ${localUrl} instead.`,
			);
		}

		if (!isRemoteUrl(remoteUrl)) {
			throw new Error(
				`DB_URL is set to ${describeDbUrl(remoteUrl)}, which is a local ` +
					`file, but this process expects a remote database. Point DB_URL ` +
					`at the remote database, or unset it to use DB_FILE_NAME.`,
			);
		}

		const authToken = env.DB_AUTH_TOKEN;
		return authToken
			? { url: remoteUrl, authToken, isRemote: true }
			: { url: remoteUrl, isRemote: true };
	}

	// Development: local only. A remote `DB_URL` is ignored rather than
	// refused — that is the point of the opt-in — but a remote DB_FILE_NAME is
	// a mistake worth naming.
	if (isRemoteUrl(localUrl)) {
		throw new Error(
			`Refusing to open the remote database ${describeDbUrl(localUrl)} with ` +
				`NODE_ENV=${env.NODE_ENV ?? "undefined"}. Development ` +
				`defaults to ${DEFAULT_LOCAL_URL}; set DB_FILE_NAME to a "file:" URL, ` +
				`or set USE_REMOTE_DB=1 to opt in to the remote database on purpose.`,
		);
	}

	// Last line of defence for the case the guard above cannot see: a deployment
	// whose environment exposes neither NODE_ENV=production nor VERCEL=1 is
	// indistinguishable from development, so it lands here and would try to open
	// a local file that a serverless bundle does not ship. libSQL reports that as
	// `ConnectionFailed(... 14)` on every route, which names neither the file nor
	// the reason — so check the directory ourselves while there is still context
	// to report.
	const directoryExists = deps.directoryExists ?? existsSync;
	const directory = localDirectoryFor(localUrl);
	if (directory !== null && !directoryExists(directory)) {
		throw new Error(
			`Cannot open the local database ${localUrl}: the directory ` +
				`${directory}/ does not exist, and libSQL will not create it. ` +
				`If this is a deployment, neither NODE_ENV=production nor VERCEL=1 ` +
				`reached the runtime (both are unset), so it resolved a local ` +
				`database instead of DB_URL — expose those, or set DB_URL for this ` +
				`environment. If this is a development machine, run npm run db:migrate.`,
		);
	}

	return { url: localUrl, isRemote: false };
}

/** Resolves the database target for this process. */
export function resolveDbConfig(): DbConfig {
	return resolveDbConfigFrom(process.env);
}
