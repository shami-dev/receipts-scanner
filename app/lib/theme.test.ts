import { describe, expect, it } from "vitest";
import {
	isSetting,
	isTheme,
	NEXT_SETTING,
	type Setting,
	THEME_VALUES,
} from "~/lib/theme";

describe("isTheme", () => {
	it("accepts the pinned themes", () => {
		expect(isTheme("winter")).toBe(true);
		expect(isTheme("night")).toBe(true);
	});

	it("rejects anything else", () => {
		for (const value of [
			"system",
			"",
			"Winter",
			"dark",
			null,
			undefined,
			1,
			{},
		]) {
			expect(isTheme(value)).toBe(false);
		}
	});
});

describe("isSetting", () => {
	it("accepts the themes and system", () => {
		expect(isSetting("winter")).toBe(true);
		expect(isSetting("night")).toBe(true);
		expect(isSetting("system")).toBe(true);
	});

	it("rejects anything else", () => {
		for (const value of ["", "System", null, undefined, 0]) {
			expect(isSetting(value)).toBe(false);
		}
	});
});

describe("NEXT_SETTING", () => {
	it("cycles winter → night → system → winter", () => {
		let setting: Setting = "winter";
		const seen: Setting[] = [setting];
		for (let i = 0; i < 3; i++) {
			setting = NEXT_SETTING[setting];
			seen.push(setting);
		}
		expect(seen).toEqual(["winter", "night", "system", "winter"]);
	});

	it("has an entry for every setting and only settings as targets", () => {
		const settings: Setting[] = [...THEME_VALUES, "system"];
		expect(Object.keys(NEXT_SETTING).sort()).toEqual([...settings].sort());
		for (const target of Object.values(NEXT_SETTING)) {
			expect(settings).toContain(target);
		}
	});
});
