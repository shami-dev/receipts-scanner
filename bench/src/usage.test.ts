import { describe, expect, it } from "vitest";
import type { AdapterUsage } from "./adapters/types";
import { sumUsage } from "./usage";

describe("sumUsage", () => {
	it("sums tokens and cost across calls", () => {
		const usages: AdapterUsage[] = [
			{ inputTokens: 100, outputTokens: 20, costUsd: 0.01 },
			{ inputTokens: 150, outputTokens: 30, costUsd: 0.015 },
		];
		expect(sumUsage(usages)).toEqual({
			inputTokens: 250,
			outputTokens: 50,
			pages: undefined,
			costUsd: 0.025,
		});
	});

	it("returns undefined when every call reported no usage", () => {
		expect(sumUsage([undefined, undefined])).toBeUndefined();
	});

	it("sums only the defined calls when some report no usage", () => {
		const usages: (AdapterUsage | undefined)[] = [
			{ inputTokens: 100, costUsd: 0.01 },
			undefined,
			{ inputTokens: 50, costUsd: 0.005 },
		];
		expect(sumUsage(usages)).toEqual({
			inputTokens: 150,
			outputTokens: undefined,
			pages: undefined,
			costUsd: 0.015,
		});
	});
});
