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
			message: "Enter a full email address, like you@example.com",
			status: 400,
		});
	});

	it("keeps the message of any other refusal", () => {
		const error = new APIError("UNAUTHORIZED", { message: "Wrong password" });
		expect(readAuthRefusal(error, "Couldn't sign you in")).toEqual({
			message: "Wrong password",
			status: 401,
		});
	});

	it("leaves an error that isn't a refusal alone", () => {
		expect(readAuthRefusal(new Error("no such table"), "x")).toBeNull();
	});
});
