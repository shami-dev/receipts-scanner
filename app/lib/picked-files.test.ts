import { describe, expect, it, vi } from "vitest";
import {
	countPickedFiles,
	leavePickedFiles,
	onPickedFiles,
	takePickedFiles,
} from "~/lib/picked-files";

const file = (name: string) => new File(["x"], name);

describe("picked files", () => {
	it("hands them over once, in the order they were picked", () => {
		leavePickedFiles([file("a.jpg")]);
		leavePickedFiles([file("b.jpg"), file("c.pdf")]);
		expect(countPickedFiles()).toBe(3);
		expect(takePickedFiles().map(({ name }) => name)).toEqual([
			"a.jpg",
			"b.jpg",
			"c.pdf",
		]);
		expect(takePickedFiles()).toEqual([]);
	});

	it("tells a listener about new files, and not about an empty pick", () => {
		const listener = vi.fn();
		const stop = onPickedFiles(listener);
		leavePickedFiles([]);
		expect(listener).not.toHaveBeenCalled();
		leavePickedFiles([file("a.jpg")]);
		expect(listener).toHaveBeenCalledTimes(1);
		takePickedFiles();
		stop();
		leavePickedFiles([file("b.jpg")]);
		expect(listener).toHaveBeenCalledTimes(2);
		takePickedFiles();
	});
});
