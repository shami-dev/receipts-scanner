import { type RefObject, useEffect, useRef, useState } from "react";
import { ExpandLine } from "~/components/line-icons";
import {
	followPhoto,
	type PhotoFollower,
} from "~/components/review/photo-follower";
import { findPaper, findPrint, type PaperBounds } from "~/lib/paper-bounds";
import type { PrintedLines } from "~/lib/photo-follow";
import { readPaperBounds } from "~/lib/read-paper-bounds";

/** The long side of the copies the paper and the print are looked for on. They
 * are finer than for fitting a view: places are measured on one, and the other
 * has to show letters. */
const PAPER_SCAN = 320;
const PRINT_SCAN = 800;
/** Print this much narrower than the "paper" means that something light beside
 * the paper was taken for a part of it. */
const MUCH_NARROWER = 0.7;

const widthOf = ({ left, right }: PaperBounds): number => right - left;

/** The paper on the photo, or only its print where that is all there is to go by. */
function findReceipt(image: HTMLImageElement) {
	const paper = readPaperBounds(image, { find: findPaper, size: PAPER_SCAN });
	const print = readPaperBounds(image, { find: findPrint, size: PRINT_SCAN });
	return paper && !(print && widthOf(print) < MUCH_NARROWER * widthOf(paper))
		? { paper, print: null }
		: { paper: null, print };
}

/**
 * The photo of the receipt, as wide as its paper: over the items as a strip that
 * stays, or beside them where there is room. It keeps the lines being read in
 * view where it knows their place. It can be dragged and pinched, and a tap
 * opens the whole of it. On a phone the border under it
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
	const cornerRef = useRef<HTMLButtonElement>(null);
	const handleRef = useRef<HTMLHRElement>(null);
	const [status, setStatus] = useState<"loading" | "loaded" | "failed">(
		"loading",
	);
	const [found, setFound] = useState<{
		paper: PaperBounds | null;
		print: PaperBounds | null;
	}>({ paper: null, print: null });

	const onLoad = (image: HTMLImageElement) => {
		setFound(findReceipt(image));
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
		...found,
		openRow,
		onTap: onOpen,
	};
	const latest = useRef(settings);
	latest.current = settings;
	useEffect(() => {
		const [frame, film, image, light, corner, handle, rows] = [
			frameRef.current,
			filmRef.current,
			imageRef.current,
			lightRef.current,
			cornerRef.current,
			handleRef.current,
			rowsRef.current,
		];
		const bench = frame?.parentElement;
		if (!(frame && film && image && light && corner)) return;
		if (!(handle && rows && bench)) return;
		const follower = followPhoto(
			{ frame, film, image, light, corner, handle, rows, bench },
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
