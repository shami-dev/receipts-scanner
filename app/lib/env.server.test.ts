import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	assertNotProductionCloud,
	env,
	parseEnv,
	readInboundEmailEnv,
} from "./env.server";

const globalSchema = z.object({
	BETTER_AUTH_SECRET: z.string().min(1, "required to sign sessions"),
	BETTER_AUTH_URL: z.string().min(1).optional(),
	RESEND_API_KEY: z.string().min(1).optional(),
	RESEND_FROM_EMAIL: z.string().min(1).default("onboarding@resend.dev"),
});

function source(overrides: Record<string, string | undefined>) {
	return overrides as NodeJS.ProcessEnv;
}

describe("parseEnv", () => {
	it("accepts an environment with only the globally required key", () => {
		const result = parseEnv(globalSchema, source({ BETTER_AUTH_SECRET: "s" }));
		expect(result.BETTER_AUTH_SECRET).toBe("s");
		expect(result.RESEND_FROM_EMAIL).toBe("onboarding@resend.dev");
	});

	// The outage this change exists for: BETTER_AUTH_URL was required at import
	// time, so a deployment that had never set it — Better Auth infers the base
	// URL from the request — returned 500 on every route, homepage included.
	it("does not require BETTER_AUTH_URL", () => {
		expect(() =>
			parseEnv(globalSchema, source({ BETTER_AUTH_SECRET: "s" })),
		).not.toThrow();
	});

	it("keeps BETTER_AUTH_URL when it is supplied", () => {
		const result = parseEnv(
			globalSchema,
			source({ BETTER_AUTH_SECRET: "s", BETTER_AUTH_URL: "https://app.test" }),
		);
		expect(result.BETTER_AUTH_URL).toBe("https://app.test");
	});

	it("still fails on a genuinely global missing key", () => {
		expect(() => parseEnv(globalSchema, source({}))).toThrowError(
			/BETTER_AUTH_SECRET/,
		);
	});

	it("rejects an empty string as if the key were missing", () => {
		expect(() =>
			parseEnv(globalSchema, source({ BETTER_AUTH_SECRET: "" })),
		).toThrowError(/BETTER_AUTH_SECRET/);
	});

	it("lists every failing key at once", () => {
		const schema = z.object({
			A: z.string().min(1),
			B: z.string().min(1),
		});
		expect(() => parseEnv(schema, source({}))).toThrowError(/A[\s\S]*B/);
	});

	it("names the feature a scoped failure belongs to", () => {
		const schema = z.object({ OPENAI_API_KEY: z.string().min(1) });
		expect(() =>
			parseEnv(schema, source({}), "receipt extraction"),
		).toThrowError(/configuration for receipt extraction/);
	});

	it("points at .env.example so the message is actionable", () => {
		expect(() => parseEnv(globalSchema, source({}))).toThrowError(
			/Check \.env against \.env\.example/,
		);
	});
});

describe("env", () => {
	it("parses at import without any feature key present", () => {
		// vitest.config.ts supplies only BETTER_AUTH_SECRET; that this module
		// imported at all is the assertion — a feature key must not be able to
		// break module initialisation.
		expect(env.BETTER_AUTH_SECRET).toBeTruthy();
	});
});

describe("readInboundEmailEnv", () => {
	const configured = {
		RESEND_API_KEY: "re_key",
		RESEND_WEBHOOK_SECRET: "whsec_secret",
		INBOUND_EMAIL_DOMAIN: " In.Example.Test ",
	};

	it("reads a complete config, with the domain normalised", () => {
		expect(readInboundEmailEnv(source(configured))).toMatchObject({
			INBOUND_EMAIL_DOMAIN: "in.example.test",
		});
	});

	// Off, not broken: a deployment without a receiving domain is valid.
	it.each([
		"RESEND_API_KEY",
		"RESEND_WEBHOOK_SECRET",
		"INBOUND_EMAIL_DOMAIN",
	])("is null rather than throwing when %s is missing", (key) => {
		expect(
			readInboundEmailEnv(source({ ...configured, [key]: undefined })),
		).toBeNull();
	});
});

describe("assertNotProductionCloud", () => {
	const cloudinary = {
		CLOUDINARY_CLOUD_NAME: "prod-cloud",
		CLOUDINARY_API_KEY: "key",
		CLOUDINARY_API_SECRET: "secret",
	};

	it("refuses the production cloud outside production", () => {
		expect(() =>
			assertNotProductionCloud(
				cloudinary,
				source({ PROD_CLOUDINARY_CLOUD_NAME: "prod-cloud" }),
			),
		).toThrow(/production cloud/);
	});

	it("allows the production cloud in production", () => {
		expect(() =>
			assertNotProductionCloud(
				cloudinary,
				source({
					PROD_CLOUDINARY_CLOUD_NAME: "prod-cloud",
					VERCEL_ENV: "production",
				}),
			),
		).not.toThrow();
	});

	it("allows a different cloud outside production", () => {
		expect(() =>
			assertNotProductionCloud(
				{ ...cloudinary, CLOUDINARY_CLOUD_NAME: "dev-cloud" },
				source({ PROD_CLOUDINARY_CLOUD_NAME: "prod-cloud" }),
			),
		).not.toThrow();
	});

	it("refuses it in a preview deployment", () => {
		expect(() =>
			assertNotProductionCloud(
				cloudinary,
				source({
					PROD_CLOUDINARY_CLOUD_NAME: "prod-cloud",
					VERCEL_ENV: "preview",
				}),
			),
		).toThrow(/production cloud/);
	});

	it("ignores case and stray spaces when comparing names", () => {
		expect(() =>
			assertNotProductionCloud(
				{ ...cloudinary, CLOUDINARY_CLOUD_NAME: " Prod-Cloud " },
				source({ PROD_CLOUDINARY_CLOUD_NAME: "prod-cloud" }),
			),
		).toThrow(/production cloud/);
	});

	it("is off when PROD_CLOUDINARY_CLOUD_NAME is unset", () => {
		expect(() =>
			assertNotProductionCloud(cloudinary, source({})),
		).not.toThrow();
	});
});

describe("env", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	// `.env.example` ships `RESEND_API_KEY=""`, so a fresh copy of it is this.
	it("starts with a blank RESEND_API_KEY, read as unset", async () => {
		vi.stubEnv("RESEND_API_KEY", "");
		vi.resetModules();
		const { env: started } = await import("./env.server");
		expect(started.RESEND_API_KEY).toBeUndefined();
	});
});
