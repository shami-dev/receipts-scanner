import { afterEach, describe, expect, it, vi } from "vitest";
import { keepPhotoSplit, readPhotoSplit } from "~/lib/photo-split";

function stubStorage() {
	const kept = new Map<string, string>();
	vi.stubGlobal("localStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => kept.set(key, value),
		removeItem: (key: string) => kept.delete(key),
	});
	return kept;
}

describe("photo split", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("is nothing until it was dragged, and again after a reset", () => {
		stubStorage();
		expect(readPhotoSplit()).toBeNull();
		keepPhotoSplit(240.4);
		expect(readPhotoSplit()).toBe(240);
		keepPhotoSplit(null);
		expect(readPhotoSplit()).toBeNull();
	});

	it("ignores what isn't a height", () => {
		const kept = stubStorage();
		for (const value of ["tall", "-20", "0", "Infinity"]) {
			kept.set("photo-split", value);
			expect(readPhotoSplit()).toBeNull();
		}
	});

	it("does without storage", () => {
		const refuse = () => {
			throw new Error("Storage is off");
		};
		vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
		expect(() => keepPhotoSplit(200)).not.toThrow();
		expect(readPhotoSplit()).toBeNull();
	});
});
