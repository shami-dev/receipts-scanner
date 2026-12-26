import { isAPIError } from "better-auth/api";

/**
 * What to answer when Better Auth refuses a request, or `null` for an error
 * that isn't a refusal. Use this rather than `instanceof APIError`: a field
 * that fails Better Auth's own checks throws a different class.
 *
 * That happens to `me@gmail`, which a browser's email field accepts. Its
 * message names the field in code (`[body.email] Invalid email address`), and
 * the email is the only field the forms don't check themselves.
 */
export function readAuthRefusal(
	error: unknown,
	fallback: string,
): { message: string; status: number } | null {
	if (!isAPIError(error)) return null;
	const message =
		error.body?.code === "VALIDATION_ERROR"
			? "Enter a full email address, like you@example.com"
			: (error.body?.message ?? fallback);
	return { message, status: error.statusCode };
}
