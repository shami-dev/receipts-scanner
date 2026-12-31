import type { RefObject } from "react";
import { PrefetchPageLinks, useLocation, useNavigate } from "react-router";
import cameraPicture from "~/assets/pictures/camera.svg";
import envelopePicture from "~/assets/pictures/envelope.svg";
import photosPicture from "~/assets/pictures/photos.svg";
import {
	PAPER_ROW,
	PaperHeading,
	PaperRowContent,
} from "~/components/shell/paper";
import { leavePickedFiles } from "~/lib/picked-files";
import { ACCEPTED_MIME_TYPES } from "~/lib/receipt-upload";

/**
 * The Add menu's first view. On a phone the camera and the files are two rows,
 * because Safari's own chooser hides the camera one tap deeper; a computer has
 * one.
 */
export function AddMenu({
	onTakePhoto,
	onChooseFiles,
	onForward,
}: {
	onTakePhoto: () => void;
	onChooseFiles: () => void;
	/** Unset where this deployment takes no email. */
	onForward?: () => void;
}) {
	return (
		<>
			<PrefetchPageLinks page="/upload" />
			<PaperHeading>Add receipts</PaperHeading>
			<div className="pt-2">
				<button
					type="button"
					className={`cursor-pointer ${PAPER_ROW} wide:hidden`}
					onClick={onTakePhoto}
				>
					<PaperRowContent picture={cameraPicture}>
						Take a photo
					</PaperRowContent>
				</button>
				<button
					type="button"
					className={`cursor-pointer ${PAPER_ROW}`}
					onClick={onChooseFiles}
				>
					<PaperRowContent picture={photosPicture}>
						Choose photos or PDFs
					</PaperRowContent>
				</button>
				{onForward && (
					<button
						type="button"
						className={`cursor-pointer ${PAPER_ROW}`}
						onClick={onForward}
					>
						<PaperRowContent picture={envelopePicture} more>
							Forward by email
						</PaperRowContent>
					</button>
				)}
			</div>
		</>
	);
}

/**
 * The two inputs behind those rows. Outside the menu, because turning the phone
 * while the camera is open closes the menu, and the photo would be lost with
 * its input. What is picked goes to `/upload` through `picked-files.ts`.
 */
export function FilePickers({
	cameraRef,
	filesRef,
	onPicked,
}: {
	cameraRef: RefObject<HTMLInputElement | null>;
	filesRef: RefObject<HTMLInputElement | null>;
	onPicked: () => void;
}) {
	const navigate = useNavigate();
	const { pathname } = useLocation();

	function take(input: HTMLInputElement) {
		const files = Array.from(input.files ?? []);
		// Emptied, so picking the same file again still counts as a change.
		input.value = "";
		if (files.length === 0) return;
		leavePickedFiles(files);
		onPicked();
		// Already there, the page hears of them by itself, and going there again
		// would cut off a scan that is running.
		if (pathname !== "/upload") void navigate("/upload");
	}

	return (
		<>
			<input
				ref={cameraRef}
				type="file"
				accept="image/*"
				capture="environment"
				hidden
				aria-label="Take a photo"
				onChange={(event) => take(event.currentTarget)}
			/>
			<input
				ref={filesRef}
				type="file"
				accept={ACCEPTED_MIME_TYPES.join(",")}
				multiple
				hidden
				aria-label="Choose photos or PDFs"
				onChange={(event) => take(event.currentTarget)}
			/>
		</>
	);
}
