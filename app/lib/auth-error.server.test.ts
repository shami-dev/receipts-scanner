import { APIError, createAuthEndpoint } from "better-auth/api";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readAuthRefusal } from "~/lib/auth-error.server";

/** An endpoint that checks its email the way Better Auth's own do. */
const endpoint = createAuthEndpoint(
	"/test",
	{ method: "POST", body: z.object({ email: z.email() }) },
	async () => null,
);

describe("readAuthRefusal", () => {
	// A browser's email field accepts `me@gmail`; this used to be a 500.
	it("reads an email Better Auth's own check turned down", async () => {
		const error: unknown = await endpoint({
			body: { email: "me@gmail" },
		}).catch((caught: unknown) => caught);

		expect(error).not.toBeInstanceOf(APIError);
		expect(readAuthRefusal(error, "Couldn't send the reset link")).toEqual({
			answer: {
				fields: { email: "Enter a full email address, like you@example.com" },
			},
			status: 400,
			code: "VALIDATION_ERROR",
		});
	});

	it("says what the page says for the refusals it knows", () => {
		const refusal = (code: string) =>
			readAuthRefusal(
				new APIError("UNAUTHORIZED", { code, message: "Not our words" }),
				"Couldn't sign you in",
			)?.answer;

		expect(refusal("INVALID_EMAIL_OR_PASSWORD")).toEqual({
			error: "Wrong email or password",
			isWrongPair: true,
		});
		expect(refusal("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")).toEqual({
			fields: { email: "This email has an account." },
			hasAccount: true,
		});
	});

	it("falls back for any other refusal, and passes its code on", () => {
		const error = new APIError("UNAUTHORIZED", {
			code: "INVALID_TOKEN",
			message: "Invalid token",
		});
		expect(readAuthRefusal(error, "Couldn't sign you in")).toEqual({
			answer: { error: "Couldn't sign you in" },
			status: 401,
			code: "INVALID_TOKEN",
		});
	});

	it("leaves an error that isn't a refusal alone", () => {
		expect(readAuthRefusal(new Error("no such table"), "x")).toBeNull();
	});
});
