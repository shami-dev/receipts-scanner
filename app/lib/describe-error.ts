/**
 * A one-line account of a caught error that is safe to log.
 *
 * Never serialize the raw value instead: the Cloudinary SDK rejects with an
 * object whose `request_options.auth` is `"<api_key>:<api_secret>"`, so a
 * `console.error(err)` would copy the account secret into the deployment's
 * logs. This reads only an HTTP code and a message, from the SDK's
 * `{ error: { http_code, message } }` shape, a bare `{ http_code, message }`,
 * or an `Error`.
 */
export function describeError(err: unknown): string {
	if (err instanceof Error) return `${err.name}: ${err.message}`;
	if (!err || typeof err !== "object") return String(err);

	const inner: unknown = "error" in err ? err.error : err;
	if (!inner || typeof inner !== "object") return "Unknown error";

	const code = "http_code" in inner ? String(inner.http_code) : undefined;
	const message =
		"message" in inner && typeof inner.message === "string"
			? inner.message
			: "no message";
	return code ? `HTTP ${code}: ${message}` : message;
}
