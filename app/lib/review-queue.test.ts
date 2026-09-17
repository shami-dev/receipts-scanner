import { describe, expect, it } from "vitest";
import { nextInQueue } from "~/lib/review-queue";

describe("nextInQueue", () => {
	it("moves to the review after this one", () => {
		expect(nextInQueue(["a", "b", "c"], "b")).toBe("c");
	});

	it("wraps to the earliest review when none follow", () => {
		expect(nextInQueue(["a", "b", "c"], "c")).toBe("a");
	});

	it("is null when this is the only review", () => {
		expect(nextInQueue(["a"], "a")).toBeNull();
	});

	it("is null for an empty queue", () => {
		expect(nextInQueue([], "a")).toBeNull();
	});

	it("starts from the head when the current review is not in the queue", () => {
		expect(nextInQueue(["a", "b"], "gone")).toBe("a");
	});

	it("never returns the current review", () => {
		for (const token of ["a", "b"]) {
			expect(nextInQueue(["a", "b"], token)).not.toBe(token);
		}
	});
});
