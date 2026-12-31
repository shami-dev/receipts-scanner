import { describe, expect, it } from "vitest";
import { badgeCount, menuBack, menuOf, scanBars } from "~/lib/app-menu";

describe("menu views", () => {
	it("goes back within the same menu, up to its first view", () => {
		expect(menuBack("strange")).toBe("mail");
		expect(menuBack("mail")).toBe("add");
		expect(menuBack("add")).toBeNull();
		expect(menuBack("leave")).toBe("me");
		expect(menuBack("account")).toBeNull();
		expect(menuOf("strange")).toBe("add");
		expect(menuOf("leave")).toBe("account");
	});
});

describe("scanBars", () => {
	const left = (remaining: number, limit: number) =>
		scanBars(remaining, limit).filter(({ used }) => !used).length;

	it("draws one bar per scan, the used ones last", () => {
		const bars = scanBars(43, 50);
		expect(bars).toHaveLength(50);
		expect(bars[42]?.used).toBe(false);
		expect(bars[43]?.used).toBe(true);
	});

	it("keeps the share when the limit is large, and never hides a last scan", () => {
		expect(scanBars(100, 200)).toHaveLength(60);
		expect(left(100, 200)).toBe(30);
		expect(left(1, 200)).toBe(1);
		expect(left(0, 200)).toBe(0);
		expect(left(0, 0)).toBe(0);
	});
});

describe("badgeCount", () => {
	it("stops at 99+", () => {
		expect(badgeCount(4)).toBe("4");
		expect(badgeCount(99)).toBe("99");
		expect(badgeCount(100)).toBe("99+");
	});
});
