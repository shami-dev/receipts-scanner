import { describe, expect, it } from "vitest";
import {
	hammingDistance,
	NEAR_DUPLICATE_MAX_DISTANCE,
	nearestPhashMatch,
} from "./perceptual-hash";

describe("hammingDistance", () => {
	it("is zero for identical hashes", () => {
		expect(hammingDistance("d09d0f6b3a1c8e42", "d09d0f6b3a1c8e42")).toBe(0);
	});

	it("counts a single differing bit", () => {
		// 0 = 0000, 1 = 0001 — one bit apart, everything else identical.
		expect(hammingDistance("0000000000000000", "1000000000000000")).toBe(1);
	});

	it("is 64 when every bit differs", () => {
		expect(hammingDistance("0000000000000000", "ffffffffffffffff")).toBe(64);
	});

	it("is case-insensitive", () => {
		expect(hammingDistance("D09D0F6B3A1C8E42", "d09d0f6b3a1c8e42")).toBe(0);
	});

	it("is infinite for hashes of different lengths", () => {
		expect(hammingDistance("00", "0000")).toBe(Number.POSITIVE_INFINITY);
	});

	it("is infinite for an empty hash", () => {
		expect(hammingDistance("", "")).toBe(Number.POSITIVE_INFINITY);
	});

	it("is infinite for a non-hex character rather than throwing", () => {
		expect(hammingDistance("000000000000000g", "0000000000000000")).toBe(
			Number.POSITIVE_INFINITY,
		);
	});
});

describe("nearestPhashMatch", () => {
	const candidate = (perceptualHash: string, id: string) => ({
		id,
		perceptualHash,
	});

	it("returns the candidate within range", () => {
		const candidates = [candidate("0000000000000000", "far")];
		// Distance 1 from "0...0" — well within a distance-6 budget.
		const match = nearestPhashMatch(
			"1000000000000000",
			candidates,
			NEAR_DUPLICATE_MAX_DISTANCE,
		);
		expect(match?.id).toBe("far");
	});

	it("returns undefined when nothing is close enough", () => {
		const candidates = [candidate("ffffffffffffffff", "far")];
		expect(
			nearestPhashMatch("0000000000000000", candidates, 6),
		).toBeUndefined();
	});

	it("matches exactly at the distance boundary", () => {
		// "1111000...0" differs from all-zero in exactly 4 bits.
		const candidates = [candidate("1111000000000000", "boundary")];
		expect(nearestPhashMatch("0000000000000000", candidates, 4)?.id).toBe(
			"boundary",
		);
		expect(
			nearestPhashMatch("0000000000000000", candidates, 3),
		).toBeUndefined();
	});

	it("picks the closest of several candidates", () => {
		const candidates = [
			candidate("1111000000000000", "far-ish"), // distance 4
			candidate("1000000000000000", "closest"), // distance 1
		];
		expect(nearestPhashMatch("0000000000000000", candidates, 6)?.id).toBe(
			"closest",
		);
	});

	it("returns undefined for an empty candidate list", () => {
		expect(nearestPhashMatch("0000000000000000", [], 6)).toBeUndefined();
	});
});
