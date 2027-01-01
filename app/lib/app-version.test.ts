import { beforeEach, describe, expect, it, vi } from "vitest";
import { APP_VERSION, reloadForVersion } from "~/lib/app-version";

const URL_ = "https://app.test/prices?q=egg";

function storage() {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => kept.set(key, value),
	};
}

describe("reloadForVersion", () => {
	beforeEach(() => {
		vi.stubGlobal("sessionStorage", storage());
		return () => vi.unstubAllGlobals();
	});

	it("opens the address anew once the server has another version", () => {
		const reload = reloadForVersion({ version: "newer" }, URL_);
		expect(reload?.headers.get("Location")).toBe("/prices?q=egg");
		expect(reload?.headers.get("X-Remix-Reload-Document")).toBe("true");
	});

	it("doesn't for its own version, or an answer that names none", () => {
		for (const served of [
			{ version: APP_VERSION },
			{ theme: null },
			new Error("Lost"),
			null,
			undefined,
		]) {
			expect(reloadForVersion(served, URL_)).toBeNull();
		}
	});

	it("tries once for each version, so it can't go on for ever", () => {
		expect(reloadForVersion({ version: "newer" }, URL_)).not.toBeNull();
		expect(reloadForVersion({ version: "newer" }, URL_)).toBeNull();
		expect(reloadForVersion({ version: "newest" }, URL_)).not.toBeNull();
	});

	it("stays when it couldn't tell a loop", () => {
		vi.stubGlobal("sessionStorage", undefined);
		expect(reloadForVersion({ version: "newer" }, URL_)).toBeNull();
	});
});
