import { describe, expect, it } from "vitest";
import { countScanned } from "./scan-progress";

describe("countScanned", () => {
	const files = [{ hash: "a" }, { hash: "b", replacesToken: "old-b" }];

	it("counts each file that has a review", () => {
		expect(countScanned(files, [])).toBe(0);
		expect(countScanned(files, ["new-a"])).toBe(1);
		expect(countScanned(files, ["new-a", "new-b"])).toBe(2);
	});

	it("leaves out the review a start-over is about to replace", () => {
		expect(countScanned(files, ["old-b"])).toBe(0);
		expect(countScanned(files, ["new-a", "old-b"])).toBe(1);
	});
});
