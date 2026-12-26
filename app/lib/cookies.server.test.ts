import { afterEach, describe, expect, it, vi } from "vitest";
import {
	advanceEmailSeen,
	emailSeenCookie,
	parseEmailSeen,
	parseTheme,
	themeCookie,
} from "~/lib/cookies.server";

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

describe("parseEmailSeen / advanceEmailSeen", () => {
	const NOW = Date.parse("2026-10-23T12:00:00Z") / 1000;

	async function withSeen(seconds: unknown): Promise<Request> {
		const cookie = (await emailSeenCookie.serialize(seconds)).split(";")[0];
		return new Request("https://example.test/", {
			headers: { Cookie: cookie },
		});
	}

	it("ignores a time later than a Date can hold", async () => {
		const request = await withSeen(1e15);
		expect(await parseEmailSeen(request)).toBeNull();
		expect(await advanceEmailSeen(request, 5)).toBe(
			await emailSeenCookie.serialize(5),
		);
	});

	async function seenAfter(header: string): Promise<Date | null> {
		const cookie = header.split(";")[0];
		return parseEmailSeen(
			new Request("https://example.test/", { headers: { Cookie: cookie } }),
		);
	}

	afterEach(() => {
		vi.useRealTimers();
	});

	it("reads whole, non-negative seconds and nothing else", async () => {
		expect(await parseEmailSeen(await withSeen(NOW))).toEqual(
			new Date(NOW * 1000),
		);
		expect(await parseEmailSeen(new Request("https://example.test/"))).toBe(
			null,
		);
		for (const junk of [-1, 1.5, "123", null]) {
			expect(await parseEmailSeen(await withSeen(junk))).toBeNull();
		}
	});

	it("moves forward, but never past now", async () => {
		vi.useFakeTimers({ now: NOW * 1000 });
		expect(
			await seenAfter(
				await advanceEmailSeen(await withSeen(NOW - 60), NOW - 10),
			),
		).toEqual(new Date((NOW - 10) * 1000));
		expect(
			await seenAfter(
				await advanceEmailSeen(await withSeen(NOW - 60), NOW + 99),
			),
		).toEqual(new Date(NOW * 1000));
	});

	it("never moves backwards", async () => {
		vi.useFakeTimers({ now: NOW * 1000 });
		expect(
			await seenAfter(
				await advanceEmailSeen(await withSeen(NOW - 10), NOW - 60),
			),
		).toEqual(new Date((NOW - 10) * 1000));
	});
});
