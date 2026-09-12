import { describe, expect, it } from "vitest";
import { resolveUploadPanels, type UploadPanelInput } from "./upload-panels";

/** The bare landing screen: nothing scanned, nothing pending, nothing picked. */
const LANDING: UploadPanelInput = {
	expired: false,
	openOkCount: 0,
	undismissedFailedCount: 0,
	dismissing: false,
	pendingCount: 0,
	selectedCount: 0,
	scanning: false,
};

function panels(overrides: Partial<UploadPanelInput> = {}) {
	return resolveUploadPanels({ ...LANDING, ...overrides });
}

describe("resolveUploadPanels", () => {
	it("gives the landing screen the hero dropzone and nothing else", () => {
		expect(panels()).toEqual({
			batch: false,
			pending: false,
			dropzone: "hero",
		});
	});

	it("shows the batch panel while a review in it is open", () => {
		expect(panels({ openOkCount: 1, pendingCount: 1 }).batch).toBe(true);
	});

	it("shows the batch panel while a failure in it is undismissed", () => {
		expect(panels({ undismissedFailedCount: 1 }).batch).toBe(true);
	});

	it("drops a batch panel whose every row has been handled", () => {
		// Three files scanned, all three reviews since saved or discarded, and
		// both failures dismissed row by row — the loader still has the batch,
		// but there is nothing left in it to act on.
		expect(panels({ openOkCount: 0, undismissedFailedCount: 0 }).batch).toBe(
			false,
		);
	});

	it("hides the batch panel the moment Dismiss is pressed", () => {
		expect(
			panels({ openOkCount: 2, undismissedFailedCount: 1, dismissing: true })
				.batch,
		).toBe(false);
	});

	it("hides unfinished reviews behind the batch panel", () => {
		const shown = panels({ openOkCount: 1, pendingCount: 3 });
		expect(shown.batch).toBe(true);
		expect(shown.pending).toBe(false);
	});

	it("brings unfinished reviews back once the batch panel is gone", () => {
		// The same page one Dismiss later: the batch is optimistically hidden and
		// the queue it was covering is on screen again.
		const dismissed = panels({
			openOkCount: 1,
			pendingCount: 3,
			dismissing: true,
		});
		expect(dismissed.batch).toBe(false);
		expect(dismissed.pending).toBe(true);
	});

	it("keeps the dropzone compact under every panel that can sit above it", () => {
		for (const above of [
			{ expired: true },
			{ openOkCount: 1 },
			{ undismissedFailedCount: 1 },
			{ pendingCount: 1 },
			{ selectedCount: 1 },
			{ scanning: true },
		] satisfies Partial<UploadPanelInput>[]) {
			expect(panels(above).dropzone).toBe("compact");
		}
	});

	it("keeps the dropzone compact while a dismissed batch's queue shows", () => {
		// `dismissing` takes one panel away, but the unfinished-reviews panel it
		// was covering takes its place — the dropzone must not jump back to hero
		// in between.
		expect(
			panels({ openOkCount: 1, pendingCount: 1, dismissing: true }).dropzone,
		).toBe("compact");
	});

	it("returns to the hero dropzone once the page is bare again", () => {
		// A batch dismissed with no queue behind it and no files picked: this is
		// the landing screen again, and it gets the landing screen's dropzone.
		expect(panels({ openOkCount: 1, dismissing: true }).dropzone).toBe("hero");
	});
});
