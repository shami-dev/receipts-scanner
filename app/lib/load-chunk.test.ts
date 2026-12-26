import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadChunk } from "./load-chunk";

const gone = () => Promise.reject(new Error("404"));

describe("loadChunk", () => {
	const reload = vi.fn();
	const stored = new Map<string, string>();

	beforeEach(() => {
		vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z") });
		// Vitest runs as the server unless told otherwise.
		vi.stubEnv("SSR", false);
		vi.stubGlobal("window", { location: { reload } });
		vi.stubGlobal("navigator", { onLine: true });
		vi.stubGlobal("sessionStorage", {
			getItem: (key: string) => stored.get(key) ?? null,
			setItem: (key: string, value: string) => stored.set(key, value),
		});
		vi.spyOn(console, "error").mockImplementation(() => undefined);
	});

	afterEach(() => {
		stored.clear();
		reload.mockClear();
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("hands over what was loaded", async () => {
		await expect(loadChunk(async () => "calendar")).resolves.toBe("calendar");
		expect(reload).not.toHaveBeenCalled();
	});

	it("reloads the page when the file is gone, and settles nothing", async () => {
		const settled = vi.fn();
		loadChunk(gone).then(settled, settled);
		await vi.advanceTimersByTimeAsync(1_000);
		expect(reload).toHaveBeenCalledTimes(1);
		expect(settled).not.toHaveBeenCalled();
	});

	it("doesn't reload twice in a row, but does for a later deploy", async () => {
		void loadChunk(gone);
		await vi.advanceTimersByTimeAsync(5_000);
		await expect(loadChunk(gone)).rejects.toThrow("404");
		expect(reload).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(60_000);
		void loadChunk(gone);
		await vi.advanceTimersByTimeAsync(0);
		expect(reload).toHaveBeenCalledTimes(2);
	});

	it("doesn't reload offline", async () => {
		vi.stubGlobal("navigator", { onLine: false });
		await expect(loadChunk(gone)).rejects.toThrow("404");
		expect(reload).not.toHaveBeenCalled();
	});

	it("doesn't reload without storage to notice a loop with", async () => {
		vi.stubGlobal("sessionStorage", {
			getItem: () => {
				throw new Error("denied");
			},
		});
		await expect(loadChunk(gone)).rejects.toThrow("404");
		expect(reload).not.toHaveBeenCalled();
	});
});
