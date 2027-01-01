import { describe, expect, it } from "vitest";
import type { ReviewTicket } from "~/lib/to-review-rows";
import type { Photo, PhotoStage } from "~/lib/upload-queue";
import { mainAction, statusLine, tally } from "./upload-words";

const ready = (token: string): PhotoStage => ({
	kind: "ready",
	ticket: { token } as Partial<ReviewTicket> as ReviewTicket,
	wasWaiting: false,
});
const reading: PhotoStage = { kind: "reading" };
const sending: PhotoStage = { kind: "sending" };
const held: PhotoStage = { kind: "held" };
const late: PhotoStage = { kind: "late" };
const lost = (isOffline: boolean): PhotoStage => ({
	kind: "lost",
	message: "",
	isOffline,
});
const failed: PhotoStage = {
	kind: "failed",
	reason: "not-a-receipt",
	message: "",
	canRetry: false,
};

const page = (...stages: PhotoStage[]): Photo[] =>
	stages.map((stage, index) => ({
		key: `${index}`,
		id: `photo-${index}`,
		name: "a.jpg",
		isPdf: false,
		file: null,
		url: null,
		stage,
	}));

describe("tally", () => {
	it.each([
		["0 of 1 ready", [reading]],
		["1 of 3 ready", [ready("a"), sending, failed]],
		["Ready", [ready("a")]],
		["All ready", [ready("a"), ready("b")]],
	])("says %s", (text, stages) => {
		expect(tally(page(...stages))).toBe(text);
	});
});

describe("statusLine", () => {
	const say = (...stages: PhotoStage[]) =>
		statusLine(page(...stages), "in 3 hours");

	it("asks to keep the page open until the last photo is uploaded", () => {
		expect(say(reading, { kind: "line" })).toMatchObject({
			isLook: true,
			text: "Uploading. Keep this page open.",
		});
		expect(say(reading, ready("a"), failed)).toEqual({
			isLook: false,
			text: "Uploaded. You can close this page.",
		});
	});

	it("says why photos aren't uploaded", () => {
		expect(say(lost(true))?.text).toContain("connection");
		expect(say(held)?.text).toBe("Not uploaded. Kept for 7 days.");
		expect(say(late)?.text).toContain("in 3 hours");
	});

	it("has nothing to say once all is done", () => {
		expect(say(ready("a"), failed)).toBeNull();
	});
});

describe("mainAction", () => {
	const next = (...stages: PhotoStage[]) => mainAction(page(...stages));

	it("opens what is ready, also while others are read", () => {
		expect(next(ready("a b"), reading)).toEqual({
			kind: "open",
			label: "Check receipt",
			to: "/to-review/receipt?token=a%20b",
		});
		expect(next(ready("a"), ready("b"), sending)).toEqual({
			kind: "open",
			label: "Check 2 receipts",
			to: "/to-review",
		});
	});

	it("uploads what was left behind first", () => {
		expect(next(held, held, ready("a")).label).toBe("Upload all 2");
		expect(next(held).label).toBe("Upload photo");
	});

	it("waits, tries again or clears when nothing is ready", () => {
		expect(next(sending, reading)).toEqual({
			kind: "none",
			label: "Uploading",
		});
		expect(next(reading, lost(true)).label).toBe("Reading");
		expect(next(lost(false), failed).kind).toBe("send-lost");
		expect(next(failed).kind).toBe("clear");
	});

	it("offers to read again what may be nowhere else, before clearing", () => {
		const photos = page({ ...failed, canRetry: true }, failed);
		expect(mainAction(photos).kind).toBe("clear");
		photos[0].file = new File(["x"], "a.jpg");
		expect(mainAction(photos)).toEqual({
			kind: "send-failed",
			label: "Try again (1 scan)",
		});
	});

	it("never offers to clear photos that wait for tomorrow", () => {
		expect(next(late, failed)).toEqual({
			kind: "none",
			label: "No scans left",
		});
	});
});
