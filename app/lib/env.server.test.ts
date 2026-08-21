import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.server";

const validEnv = {
	OPENAI_API_KEY: "sk-test",
	CLOUDINARY_CLOUD_NAME: "cloud",
	CLOUDINARY_API_KEY: "key",
	CLOUDINARY_API_SECRET: "secret",
	BETTER_AUTH_SECRET: "super-secret",
	BETTER_AUTH_URL: "http://localhost:5173",
} as NodeJS.ProcessEnv;

describe("parseEnv", () => {
	it("accepts a fully configured environment", () => {
		const env = parseEnv(validEnv);
		expect(env.OPENAI_API_KEY).toBe("sk-test");
		expect(env.RESEND_API_KEY).toBeUndefined();
		expect(env.RESEND_FROM_EMAIL).toBe("onboarding@resend.dev");
	});

	it("accepts an optional Resend key when present", () => {
		const env = parseEnv({
			...validEnv,
			RESEND_API_KEY: "re_test",
			RESEND_FROM_EMAIL: "noreply@example.com",
		} as NodeJS.ProcessEnv);
		expect(env.RESEND_API_KEY).toBe("re_test");
		expect(env.RESEND_FROM_EMAIL).toBe("noreply@example.com");
	});

	it("throws with every missing required key listed", () => {
		expect(() => parseEnv({} as NodeJS.ProcessEnv)).toThrowError(
			/OPENAI_API_KEY[\s\S]*CLOUDINARY_CLOUD_NAME[\s\S]*CLOUDINARY_API_KEY[\s\S]*CLOUDINARY_API_SECRET[\s\S]*BETTER_AUTH_SECRET[\s\S]*BETTER_AUTH_URL/,
		);
	});

	it("throws when a single required key is missing", () => {
		const { OPENAI_API_KEY, ...rest } = validEnv;
		expect(() => parseEnv(rest as NodeJS.ProcessEnv)).toThrowError(
			/OPENAI_API_KEY/,
		);
	});

	it("rejects an empty string as if the key were missing", () => {
		expect(() =>
			parseEnv({ ...validEnv, OPENAI_API_KEY: "" } as NodeJS.ProcessEnv),
		).toThrowError(/OPENAI_API_KEY/);
	});
});
