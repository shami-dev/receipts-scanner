import { describe, expect, it } from "vitest";
import { describeError } from "./describe-error";

describe("describeError", () => {
	it("reads the Cloudinary SDK's rejection without its credentials", () => {
		const rejection = {
			request_options: { auth: "key:super-secret" },
			error: { message: "Invalid Signature", http_code: 401 },
		};

		const line = describeError(rejection);

		expect(line).toBe("HTTP 401: Invalid Signature");
		expect(line).not.toContain("super-secret");
	});

	it("reads a bare http_code and message", () => {
		expect(describeError({ http_code: 420, message: "Rate Limited" })).toBe(
			"HTTP 420: Rate Limited",
		);
	});

	it("reads an Error", () => {
		expect(describeError(new TypeError("fetch failed"))).toBe(
			"TypeError: fetch failed",
		);
	});

	it("falls back for anything else", () => {
		expect(describeError("boom")).toBe("boom");
		expect(describeError({ unrelated: true })).toBe("no message");
	});
});
