import { describeCount } from "~/lib/format";
import type { IngestFailureReason } from "~/lib/receipt-ingest.server";
import { reviewUrl } from "~/lib/review-url";
import type { Photo, PhotoStage } from "~/lib/upload-queue";

/** What `/upload` says about its photos, and what its main button does. */

const FAILED: Record<IngestFailureReason, string> = {
	"not-a-receipt": "Not a receipt",
	duplicate: "Saved before",
	"too-large": "Too large",
	unsupported: "Not a photo or PDF",
	transient: "Couldn't read it",
};

/** Where a photo stands, in a word or two. */
export function stageLabel(stage: PhotoStage): string {
	switch (stage.kind) {
		case "line":
			return "Waiting";
		case "sending":
			return "Uploading";
		case "reading":
			return "Reading";
		case "ready":
			return stage.wasWaiting ? "In To review" : stage.ticket.status.label;
		case "twin":
			return "Saved before";
		case "failed":
			return FAILED[stage.reason];
		default:
			return "Not uploaded";
	}
}

const countKinds = (
	photos: readonly Photo[],
	...kinds: PhotoStage["kind"][]
): number => photos.filter(({ stage }) => kinds.includes(stage.kind)).length;

/** "1 of 8 ready", for as long as there is something to wait for. */
export function tally(photos: readonly Photo[]): string {
	const ready = countKinds(photos, "ready");
	if (ready < photos.length) return `${ready} of ${photos.length} ready`;
	return ready === 1 ? "Ready" : "All ready";
}

export interface StatusLine {
	/** Amber: the page has to stay open, or something waits for the user. */
	isLook: boolean;
	text: string;
}

/** Whether the page can be closed. Null once there is nothing left to say. */
export function statusLine(
	photos: readonly Photo[],
	resetLabel: string,
): StatusLine | null {
	const look = (text: string): StatusLine => ({ isLook: true, text });
	if (countKinds(photos, "line", "sending") > 0) {
		return look("Uploading. Keep this page open.");
	}
	if (photos.some(({ stage }) => stage.kind === "lost" && stage.isOffline)) {
		return look("Not uploaded. Check your connection.");
	}
	if (countKinds(photos, "late") > 0) {
		return look(
			`No scans left today. Photos are kept for 7 days, and you can scan again ${resetLabel}.`,
		);
	}
	if (countKinds(photos, "held") > 0) {
		return look("Not uploaded. Kept for 7 days.");
	}
	return countKinds(photos, "reading") > 0
		? { isLook: false, text: "Uploaded. You can close this page." }
		: null;
}

export type MainAction =
	| { kind: "open"; label: string; to: string }
	| { kind: "send-held" | "send-lost" | "send-failed" | "clear"; label: string }
	/** Nothing to do but wait. */
	| { kind: "none"; label: string };

const LIST = "/to-review";

/** The one button that is always in reach: whatever comes next. */
export function mainAction(photos: readonly Photo[]): MainAction {
	const held = countKinds(photos, "held");
	if (held > 0) {
		return {
			kind: "send-held",
			label: held === 1 ? "Upload photo" : `Upload all ${held}`,
		};
	}
	const ready = photos.flatMap(({ stage }) =>
		stage.kind === "ready" ? stage.ticket.token : [],
	);
	if (ready.length === 1) {
		return { kind: "open", label: "Check receipt", to: reviewUrl(ready[0]) };
	}
	if (ready.length > 1) {
		return {
			kind: "open",
			label: `Check ${ready.length} receipts`,
			to: LIST,
		};
	}
	if (countKinds(photos, "line", "sending") > 0) {
		return { kind: "none", label: "Uploading" };
	}
	if (countKinds(photos, "reading") > 0) {
		return { kind: "none", label: "Reading" };
	}
	if (countKinds(photos, "lost") > 0) {
		return { kind: "send-lost", label: "Try again" };
	}
	if (countKinds(photos, "late") > 0) {
		return { kind: "none", label: "No scans left" };
	}
	// A photo just taken may be nowhere else, so these are never cleared away.
	const again = photos.filter(
		({ file, stage }) => file && stage.kind === "failed" && stage.canRetry,
	).length;
	return again > 0
		? {
				kind: "send-failed",
				label: `Try again (${describeCount(again, "scan")})`,
			}
		: { kind: "clear", label: "Clear all" };
}
