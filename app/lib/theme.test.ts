import { describe, expect, it } from "vitest";
import {
	isSetting,
	isTheme,
	SETTING_LABEL,
	SETTING_OPTIONS,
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

describe("SETTING_OPTIONS / SETTING_LABEL", () => {
	it("has a label for every option and only settings as options", () => {
		const settings: Setting[] = [...THEME_VALUES, "system"];
		expect([...SETTING_OPTIONS].sort()).toEqual([...settings].sort());
		for (const option of SETTING_OPTIONS) {
			expect(SETTING_LABEL[option]).toBeTruthy();
		}
	});
});
