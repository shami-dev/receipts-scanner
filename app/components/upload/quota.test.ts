import { describe, expect, it } from "vitest";
import { scansLeftLabel, scansLeftShortLabel } from "~/components/upload/quota";

/**
 * The navbar chip renders both labels at once — the full sentence for screen
 * readers at every width, the short form for sighted users on a narrow nav. A
 * sighted user and a screen-reader user are therefore reading two different
 * strings about the same allowance, and nothing but these tests stops an edit
 * to one from silently disagreeing with the other.
 */
describe("quota labels", () => {
	it("spells out the allowance in full", () => {
		expect(scansLeftLabel(47, 50)).toBe("47 of 50 scans left today");
	});

	it("keeps the unit in the short form, so it is not a bare ratio", () => {
		// "47/50" alone in the corner of a navbar names nothing and reads as
		// decoration; the word is what makes it discoverable.
		expect(scansLeftShortLabel(47, 50)).toContain("scans");
		expect(scansLeftShortLabel(47, 50)).toBe("47/50 scans");
	});

	it("is shorter than the full label — the whole reason it exists", () => {
		expect(scansLeftShortLabel(47, 50).length).toBeLessThan(
			scansLeftLabel(47, 50).length,
		);
	});

	it.each([
		[50, 50],
		[47, 50],
		[1, 50],
		[0, 50],
		[0, 0],
	])("reports the same figures both ways (%i of %i)", (remaining, limit) => {
		const full = scansLeftLabel(remaining, limit);
		const short = scansLeftShortLabel(remaining, limit);
		const numbers = (s: string) => s.match(/\d+/g) ?? [];
		expect(numbers(short)).toEqual([String(remaining), String(limit)]);
		expect(numbers(full)).toEqual(numbers(short));
	});
});
