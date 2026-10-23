import { describe, expect, it } from "vitest";
import { describeEmailArrivals, emailArrivalsFrom } from "~/lib/email-arrivals";

const at = (iso: string) => new Date(iso);
const none = { count: 0, latestAt: null };

describe("emailArrivalsFrom", () => {
	it("is null when nothing new arrived", () => {
		expect(emailArrivalsFrom(none, [])).toBeNull();
	});

	it("counts both kinds and keeps the newest arrival, in seconds", () => {
		expect(
			emailArrivalsFrom({ count: 2, latestAt: at("2026-10-23T10:00:00Z") }, [
				at("2026-10-23T11:00:00Z"),
			]),
		).toEqual({
			ready: 2,
			attention: 1,
			latestAt: Date.parse("2026-10-23T11:00:00Z") / 1000,
		});
	});

	it("works with failed emails alone", () => {
		expect(emailArrivalsFrom(none, [at("2026-10-23T09:00:00Z")])).toEqual({
			ready: 0,
			attention: 1,
			latestAt: Date.parse("2026-10-23T09:00:00Z") / 1000,
		});
	});
});

describe("describeEmailArrivals", () => {
	const latestAt = 0;

	it("says how many receipts are ready", () => {
		expect(describeEmailArrivals({ ready: 1, attention: 0, latestAt })).toBe(
			"1 receipt from your email is ready to review.",
		);
		expect(describeEmailArrivals({ ready: 3, attention: 0, latestAt })).toBe(
			"3 receipts from your email are ready to review.",
		);
	});

	it("says how many emails need attention", () => {
		expect(describeEmailArrivals({ ready: 0, attention: 1, latestAt })).toBe(
			"1 email needs attention.",
		);
		expect(describeEmailArrivals({ ready: 0, attention: 2, latestAt })).toBe(
			"2 emails need attention.",
		);
	});

	it("joins both into one sentence", () => {
		expect(describeEmailArrivals({ ready: 2, attention: 1, latestAt })).toBe(
			"2 receipts from your email are ready to review, and 1 email needs attention.",
		);
	});
});
