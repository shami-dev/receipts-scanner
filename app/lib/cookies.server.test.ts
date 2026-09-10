import { describe, expect, it } from "vitest";
import { parseTheme, themeCookie } from "~/lib/cookies.server";

async function requestWithCookie(value: string): Promise<Request> {
	const setCookie = await themeCookie.serialize(value);
	const cookie = setCookie.split(";")[0];
	return new Request("https://example.test/", { headers: { Cookie: cookie } });
}

describe("parseTheme", () => {
	it("round-trips a valid theme", async () => {
		expect(await parseTheme(await requestWithCookie("winter"))).toBe("winter");
		expect(await parseTheme(await requestWithCookie("night"))).toBe("night");
	});

	it("returns null when the header is missing", async () => {
		const request = new Request("https://example.test/");
		expect(await parseTheme(request)).toBeNull();
	});

	it("returns null for a tampered or unknown value", async () => {
		expect(await parseTheme(await requestWithCookie("system"))).toBeNull();
		expect(await parseTheme(await requestWithCookie("dark"))).toBeNull();
		const junk = new Request("https://example.test/", {
			headers: { Cookie: "theme=%2Fnot-base64%2F" },
		});
		expect(await parseTheme(junk)).toBeNull();
	});
});

describe("themeCookie", () => {
	it("serializes HttpOnly, Lax, a year-long Max-Age", async () => {
		const header = await themeCookie.serialize("night");
		expect(header).toMatch(/HttpOnly/);
		expect(header).toMatch(/SameSite=Lax/);
		expect(header).toMatch(/Max-Age=31536000/);
	});

	it("clears with Max-Age=0", async () => {
		const header = await themeCookie.serialize("", { maxAge: 0 });
		expect(header).toMatch(/Max-Age=0/);
	});
});
