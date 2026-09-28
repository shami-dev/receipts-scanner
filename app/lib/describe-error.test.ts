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

	it("follows an Error's cause, where Drizzle keeps the driver's reason", () => {
		const driverError = Object.assign(
			new Error("SQLITE_ERROR: no such column: extraction_record"),
			{ name: "LibsqlError" },
		);
		const queryError = new Error("Failed query: select 1", {
			cause: driverError,
		});

		expect(describeError(queryError)).toBe(
			"Error: Failed query: select 1 (caused by LibsqlError: SQLITE_ERROR: no such column: extraction_record)",
		);
	});

	it("stops on a cause that refers back to itself", () => {
		const loop = new Error("loop");
		loop.cause = loop;

		expect(describeError(loop).match(/loop/g)).toHaveLength(4);
	});

	it("falls back for anything else", () => {
		expect(describeError("boom")).toBe("boom");
		expect(describeError({ unrelated: true })).toBe("no message");
	});
});
