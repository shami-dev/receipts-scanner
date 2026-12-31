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
	it("says how many receipts came", () => {
		expect(describeEmailArrivals({ ready: 1, attention: 0 })).toEqual({
			title: "1 receipt came by email",
		});
		expect(describeEmailArrivals({ ready: 3, attention: 0 })).toEqual({
			title: "3 receipts came by email",
		});
	});

	it("says how many emails need a look", () => {
		expect(describeEmailArrivals({ ready: 0, attention: 1 })).toEqual({
			title: "1 email needs a look",
		});
		expect(describeEmailArrivals({ ready: 0, attention: 2 })).toEqual({
			title: "2 emails need a look",
		});
	});

	it("puts the emails that need a look under the receipts", () => {
		expect(describeEmailArrivals({ ready: 2, attention: 1 })).toEqual({
			title: "2 receipts came by email",
			text: "1 more email needs a look.",
		});
	});
});
