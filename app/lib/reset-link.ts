/** Where the reset link lands in the app, and so Better Auth's `redirectTo`. */
export const RESET_PASSWORD_PATH = "/reset-password";

type ResetOriginSource = {
	/** `BETTER_AUTH_URL`. */
	configured?: string;
	/** `VERCEL_ENV`. */
	vercelEnv?: string;
	/** `VERCEL_PROJECT_PRODUCTION_URL`: a host, no scheme. */
	vercelProductionHost?: string;
	requestUrl: string;
};

/**
 * The origin to put in a reset email, or `null` when none can be trusted.
 *
 * The link carries a live token, so its host must not be one the requester
 * chose: a forged `Host` header would otherwise get the victim an email that
 * sends the token to someone else's server. In production that leaves the
 * configured URL or Vercel's own production host; the request's origin is only
 * used where the host is not attacker-reachable (local dev, previews, which
 * send no email).
 */
export function resetLinkOrigin(source: ResetOriginSource): string | null {
	const { configured, vercelEnv, vercelProductionHost, requestUrl } = source;
	if (configured && URL.canParse(configured)) {
		return new URL(configured).origin;
	}
	if (vercelEnv === "production") {
		const host = vercelProductionHost?.trim();
		const url = host ? `https://${host}` : "";
		return URL.canParse(url) ? new URL(url).origin : null;
	}
	return URL.canParse(requestUrl) ? new URL(requestUrl).origin : null;
}

/**
 * The link in a password-reset email: Better Auth's token endpoint, which
 * checks the token and redirects to `/reset-password?token=…`.
 *
 * Built here rather than taken from Better Auth's own `url`, because that one
 * is made from a base URL which is empty when `auth.api.*` is called directly
 * with no `BETTER_AUTH_URL` — the link then had neither a host nor `/api/auth`.
 */
export function resetPasswordLink(origin: string, token: string): string {
	const callback = encodeURIComponent(RESET_PASSWORD_PATH);
	return `${origin}/api/auth/reset-password/${encodeURIComponent(token)}?callbackURL=${callback}`;
}
