import { isAPIError } from "better-auth/api";
import { data } from "react-router";
import { type AuthAnswer, EMAIL_ERROR } from "~/lib/auth-fields";

/**
 * What an account form answers when Better Auth refuses a request, or `null`
 * for an error that isn't a refusal. Use this rather than `instanceof
 * APIError`: a field that fails Better Auth's own checks throws a different
 * class.
 *
 * Refusals are told apart by their code, which stays the same when Better Auth
 * words a message differently. One without a known code says `fallback`.
 */
export function readAuthRefusal(
	error: unknown,
	fallback: string,
): { answer: AuthAnswer; status: number; code: string | undefined } | null {
	if (!isAPIError(error)) return null;
	const code = error.body?.code;
	return { answer: answerFor(code, fallback), status: error.statusCode, code };
}

function answerFor(code: string | undefined, fallback: string): AuthAnswer {
	switch (code) {
		case "INVALID_EMAIL_OR_PASSWORD":
			return { error: "Wrong email or password", isWrongPair: true };
		case "USER_ALREADY_EXISTS":
		case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
			return {
				fields: { email: "This email has an account." },
				hasAccount: true,
			};
		// The email is the only field Better Auth checks that the forms check
		// more loosely.
		case "INVALID_EMAIL":
		case "VALIDATION_ERROR":
			return { fields: { email: EMAIL_ERROR } };
		default:
			return { error: fallback };
	}
}

/** The action's response for an attempt that didn't go through. */
export const refuse = (answer: AuthAnswer, status: number) =>
	data(answer, { status });
