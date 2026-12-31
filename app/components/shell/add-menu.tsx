import type { RefObject } from "react";
import { PrefetchPageLinks, useLocation, useNavigate } from "react-router";
import cameraPicture from "~/assets/pictures/camera.svg";
import envelopePicture from "~/assets/pictures/envelope.svg";
import pdfPicture from "~/assets/pictures/pdf.svg";
import photoLibraryPicture from "~/assets/pictures/photo-library.svg";
import photosPicture from "~/assets/pictures/photos.svg";
import {
	PAPER_ROW,
	PaperHeading,
	PaperRowContent,
} from "~/components/shell/paper";
import { leavePickedFiles } from "~/lib/picked-files";
import { ACCEPTED_MIME_TYPES } from "~/lib/receipt-upload";

/**
 * The ways to pick receipts. PDFs are apart from photos on a phone: an iPhone
 * opens its files straight away only if no picture is accepted. For pictures it
 * always asks first (library, camera or files), which a page can't skip.
 */
const PICKS = {
	camera: {
		label: "Take a photo",
		picture: cameraPicture,
		accept: "image/*",
		where: "wide:hidden",
	},
	photos: {
		label: "Choose photos",
		picture: photoLibraryPicture,
		accept: ACCEPTED_MIME_TYPES.filter((type) =>
			type.startsWith("image/"),
		).join(","),
		where: "wide:hidden",
	},
	pdfs: {
		label: "Choose PDFs",
		picture: pdfPicture,
		accept: "application/pdf",
		where: "wide:hidden",
	},
	files: {
		label: "Choose photos or PDFs",
		picture: photosPicture,
		accept: ACCEPTED_MIME_TYPES.join(","),
		where: "max-wide:hidden",
	},
} as const;

type PickKind = keyof typeof PICKS;

const PICK_KINDS: readonly PickKind[] = ["camera", "photos", "pdfs", "files"];

export type PickerInputs = Partial<Record<PickKind, HTMLInputElement | null>>;

/** The Add menu's first view. A computer has one row for all files. */
export function AddMenu({
	onPick,
	onForward,
}: {
	onPick: (kind: PickKind) => void;
	/** Unset where this deployment takes no email. */
	onForward?: () => void;
}) {
	return (
		<>
			<PrefetchPageLinks page="/upload" />
			<PaperHeading>Add receipts</PaperHeading>
			<div className="pt-2">
				{PICK_KINDS.map((kind) => (
					<button
						key={kind}
						type="button"
						className={`cursor-pointer ${PAPER_ROW} ${PICKS[kind].where}`}
						onClick={() => onPick(kind)}
					>
						<PaperRowContent picture={PICKS[kind].picture}>
							{PICKS[kind].label}
						</PaperRowContent>
					</button>
				))}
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
 * The inputs behind those rows. Outside the menu, because turning the phone
 * while the camera is open closes the menu, and the photo would be lost with
 * its input. What is picked goes to `/upload` through `picked-files.ts`.
 */
export function FilePickers({
	inputs,
	onPicked,
}: {
	inputs: RefObject<PickerInputs>;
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

	return PICK_KINDS.map((kind) => (
		<input
			key={kind}
			ref={(input) => {
				inputs.current[kind] = input;
			}}
			type="file"
			accept={PICKS[kind].accept}
			capture={kind === "camera" ? "environment" : undefined}
			multiple={kind !== "camera"}
			hidden
			aria-label={PICKS[kind].label}
			onChange={(event) => take(event.currentTarget)}
		/>
	));
}
