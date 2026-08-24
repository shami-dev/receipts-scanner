import { describe, expect, it } from "vitest";
import { isFloatingAlias } from "./floating-alias";

describe("isFloatingAlias", () => {
	it("flags a bare model name with no snapshot date", () => {
		expect(isFloatingAlias("gpt-4o")).toBe(true);
		expect(isFloatingAlias("gpt-4o-mini")).toBe(true);
	});

	it("flags a *-latest alias", () => {
		expect(isFloatingAlias("gpt-4o-latest")).toBe(true);
	});

	it("flags a dateless variant like o4-mini", () => {
		expect(isFloatingAlias("o4-mini")).toBe(true);
	});

	it("accepts a dated snapshot as pinned", () => {
		expect(isFloatingAlias("gpt-4o-2024-11-20")).toBe(false);
		expect(isFloatingAlias("gpt-4o-mini-2024-07-18")).toBe(false);
	});

	it("does not mistake a date-shaped substring in the middle of a name for a trailing snapshot", () => {
		expect(isFloatingAlias("gpt-4o-2024-11-20-preview")).toBe(true);
	});
});
