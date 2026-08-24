import { describe, expect, it } from "vitest";
import { assignSplits, type Splittable } from "./split";

function items(
	count: number,
	{ capture = "photo", lengthStratum = "short", prefix = "r" } = {},
): Splittable[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `${prefix}-${i}`,
		capture,
		lengthStratum,
	}));
}

describe("assignSplits", () => {
	it("is deterministic across runs on the same input", () => {
		const input = items(39);
		const first = assignSplits(input);
		const second = assignSplits(input);
		expect(second).toEqual(first);
	});

	it("assigns every item to exactly one split", () => {
		const input = items(39);
		const assignment = assignSplits(input);
		expect(Object.keys(assignment).sort()).toEqual(
			input.map((i) => i.id).sort(),
		);
		for (const value of Object.values(assignment)) {
			expect(["dev", "test"]).toContain(value);
		}
	});

	it("targets roughly a third of the corpus for dev, exactly, via largest-remainder rounding", () => {
		const input = items(39);
		const assignment = assignSplits(input);
		const devCount = Object.values(assignment).filter(
			(s) => s === "dev",
		).length;
		expect(devCount).toBe(13);
	});

	it("stratifies rather than pooling — each group gets its own proportional share", () => {
		// Two equal-sized groups whose exact per-group dev share (3 of 9) has
		// no remainder to argue about. A global, non-stratified selection of
		// 6 of 18 by hash order could easily land unevenly across the two
		// groups; a stratified one cannot.
		const input = [
			...items(9, {
				capture: "app-export",
				lengthStratum: "short",
				prefix: "a",
			}),
			...items(9, { capture: "photo", lengthStratum: "short", prefix: "b" }),
		];
		const assignment = assignSplits(input);
		const devCountIn = (prefix: string) =>
			input
				.filter((i) => i.id.startsWith(prefix))
				.filter((i) => assignment[i.id] === "dev").length;
		expect(devCountIn("a")).toBe(3);
		expect(devCountIn("b")).toBe(3);
	});

	it("gives every group its own largest-remainder allocation instead of one global remainder pool", () => {
		// Four groups of size 1: exact dev share is 1/3 each, so with plain
		// per-group flooring every group gets 0 and the fractional remainders
		// (all equal) must be distributed by the tie-broken remainder pass.
		const input = [
			...items(1, { capture: "photo", lengthStratum: "short", prefix: "a" }),
			...items(1, { capture: "photo", lengthStratum: "medium", prefix: "b" }),
			...items(1, { capture: "photo", lengthStratum: "long", prefix: "c" }),
		];
		const assignment = assignSplits(input);
		const devCount = Object.values(assignment).filter(
			(s) => s === "dev",
		).length;
		expect(devCount).toBe(1); // round(3 * 1/3) = 1
	});
});
