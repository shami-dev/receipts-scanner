import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handOver } from "./hand-over";

const FILE = new File(["a"], "receipts.csv", { type: "text/csv" });

const share = vi.fn();
const canShare = vi.fn();
const link = { href: "", download: "", click: vi.fn(), remove: vi.fn() };

function onA(device: "phone" | "computer") {
	vi.stubGlobal("window", {
		matchMedia: () => ({ matches: device === "phone" }),
		setTimeout: vi.fn(),
	});
	vi.stubGlobal("navigator", { share, canShare });
	vi.stubGlobal("document", {
		createElement: () => link,
		body: { append: vi.fn() },
	});
}

beforeEach(() => {
	canShare.mockReturnValue(true);
	share.mockResolvedValue(undefined);
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("handOver", () => {
	it("opens the share sheet on a phone", async () => {
		onA("phone");
		await expect(handOver(FILE)).resolves.toBe(true);
		expect(share).toHaveBeenCalledWith({ files: [FILE] });
		expect(link.click).not.toHaveBeenCalled();
	});

	it.each([
		["is closed again", "AbortError"],
		["was open already", "InvalidStateError"],
	])("does nothing more when the sheet %s", async (_, name) => {
		onA("phone");
		share.mockRejectedValue(new DOMException("", name));
		await expect(handOver(FILE)).resolves.toBe(false);
		expect(link.click).not.toHaveBeenCalled();
	});

	it("downloads what a phone doesn't share, or refuses to", async () => {
		onA("phone");
		canShare.mockReturnValueOnce(false);
		await expect(handOver(FILE)).resolves.toBe(true);
		expect(share).not.toHaveBeenCalled();
		share.mockRejectedValue(new DOMException("no", "NotAllowedError"));
		await expect(handOver(FILE)).resolves.toBe(true);
		expect(link.click).toHaveBeenCalledTimes(2);
	});

	it("downloads on a computer, under the file's name", async () => {
		onA("computer");
		await expect(handOver(FILE)).resolves.toBe(true);
		expect(share).not.toHaveBeenCalled();
		expect(link.download).toBe("receipts.csv");
		expect(link.click).toHaveBeenCalledOnce();
	});
});
