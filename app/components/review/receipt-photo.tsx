import { type RefObject, useEffect, useRef, useState } from "react";
import { ExpandLine, UpDownLine } from "~/components/line-icons";
import {
	followPhoto,
	type PhotoFollower,
} from "~/components/review/photo-follower";
import { findPaper, type PaperBounds } from "~/lib/paper-bounds";
import type { PrintedLines } from "~/lib/photo-follow";
import { readPaperBounds } from "~/lib/read-paper-bounds";

/** How long "In place for …" stays. */
const SAID_FOR_MS = 2400;

/**
 * The photo of the receipt, which keeps the lines being read in view: over the
 * items as a strip that stays, or beside them where there is room. Dragging it
 * puts it right, and a tap opens the whole of it. On a phone the border under it
 * can be dragged, to share the screen between photo and items (`photo-split.ts`).
 *
 * React only puts the parts on the page. `followPhoto` moves them, straight on
 * the page and on every frame, so nothing here may set their place or size.
 */
export function ReceiptPhoto({
	previewUrl,
	storeName,
	chainKey,
	lines,
	openRow,
	rowsRef,
	followerRef,
	onOpen,
}: {
	previewUrl: string;
	storeName: string;
	/** Whose receipts are printed alike (`chainKeyOf`). */
	chainKey: string;
	/** Where the items are on the paper, as scanned (`printedLines`). */
	lines: PrintedLines;
	/** The row that is open, by its `data-line`. */
	openRow: string | null;
	/** What the rows are in. */
	rowsRef: RefObject<HTMLElement | null>;
	/** For the page to scroll a row under the photo with. */
	followerRef: RefObject<PhotoFollower | null>;
	/** Opens the whole receipt. */
	onOpen: () => void;
}) {
	const frameRef = useRef<HTMLElement>(null);
	const filmRef = useRef<HTMLDivElement>(null);
	const imageRef = useRef<HTMLImageElement>(null);
	const lightRef = useRef<HTMLElement>(null);
	const hintRef = useRef<HTMLParagraphElement>(null);
	const cornerRef = useRef<HTMLButtonElement>(null);
	const handleRef = useRef<HTMLHRElement>(null);
	const [status, setStatus] = useState<"loading" | "loaded" | "failed">(
		"loading",
	);
	const [paper, setPaper] = useState<PaperBounds | null>(null);
	const [isLinedUp, setIsLinedUp] = useState(false);

	const onLoad = (image: HTMLImageElement) => {
		// On a finer copy than for fitting a view to it: places are measured on it.
		setPaper(readPaperBounds(image, { find: findPaper, size: 320 }));
		setStatus("loaded");
	};
	// The browser can be done with a photo that came with the page before
	// React listens to it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, for the photo that is there
	useEffect(() => {
		const image = imageRef.current;
		if (!image?.complete) return;
		if (image.naturalWidth > 0) onLoad(image);
		else setStatus("failed");
	}, []);

	const settings = {
		chainKey,
		lines,
		paper,
		openRow,
		onLinedUp: () => setIsLinedUp(true),
		onTap: onOpen,
	};
	const latest = useRef(settings);
	latest.current = settings;
	useEffect(() => {
		const [frame, film, image, light, hint, corner, handle, rows] = [
			frameRef.current,
			filmRef.current,
			imageRef.current,
			lightRef.current,
			hintRef.current,
			cornerRef.current,
			handleRef.current,
			rowsRef.current,
		];
		const bench = frame?.parentElement;
		if (!(frame && film && image && light && hint && corner)) return;
		if (!(handle && rows && bench)) return;
		const follower = followPhoto(
			{ frame, film, image, light, hint, corner, handle, rows, bench },
			latest.current,
		);
		followerRef.current = follower;
		return () => {
			follower.stop();
			followerRef.current = null;
		};
	}, [rowsRef, followerRef]);
	// Every render: what the rows show may have changed with it.
	useEffect(() => followerRef.current?.update(latest.current));

	useEffect(() => {
		if (!isLinedUp) return;
		const timer = window.setTimeout(() => setIsLinedUp(false), SAID_FOR_MS);
		return () => window.clearTimeout(timer);
	}, [isLinedUp]);

	return (
		<>
			<section
				ref={frameRef}
				aria-label="Photo of the receipt"
				className="shot"
				data-status={status}
			>
				<div ref={filmRef} className="film">
					<img
						ref={imageRef}
						src={previewUrl}
						alt={`Receipt from ${storeName}`}
						// Lets the paper be found on it (`readPaperBounds`).
						crossOrigin="anonymous"
						draggable={false}
						onLoad={(event) => onLoad(event.currentTarget)}
						onError={() => setStatus("failed")}
					/>
					<i ref={lightRef} aria-hidden className="reading-light" />
				</div>
				<p ref={hintRef} aria-hidden className="shot-hint">
					<UpDownLine className="size-4" />
					Drag into place
				</p>
				<output className="shot-hint" data-on={isLinedUp || undefined}>
					{isLinedUp && `In place for ${storeName}`}
				</output>
				{status !== "loaded" && (
					<p className="shot-wait">
						{status === "loading"
							? "Loading the photo…"
							: "Couldn't load the photo"}
					</p>
				)}
				<button
					ref={cornerRef}
					type="button"
					aria-label="See the whole receipt"
					aria-haspopup="dialog"
					disabled={status === "failed"}
					onClick={onOpen}
					className="shot-corner cursor-pointer disabled:hidden"
				>
					<ExpandLine className="size-5" />
				</button>
			</section>
			<hr
				ref={handleRef}
				aria-orientation="horizontal"
				aria-label="Height of the photo"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={50}
				tabIndex={0}
				className="split-handle"
			/>
		</>
	);
}
