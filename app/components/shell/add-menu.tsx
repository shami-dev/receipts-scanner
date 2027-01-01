import type { RefObject } from "react";
import { Link, PrefetchPageLinks } from "react-router";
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
import type { PickKind } from "~/components/shell/shell-actions";
import { useAddFiles } from "~/hooks/use-add-files";
import { describeCount } from "~/lib/format";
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
} as const satisfies Record<
	PickKind,
	{ label: string; picture: string; accept: string; where: string }
>;

const PICK_KINDS: readonly PickKind[] = ["camera", "photos", "pdfs", "files"];

export type PickerInputs = Partial<Record<PickKind, HTMLInputElement | null>>;

/** The Add menu's first view. A computer has one row for all files. */
export function AddMenu({
	unsent,
	onPick,
	onForward,
	onClose,
}: {
	/** Photos from an earlier visit that never got uploaded. */
	unsent: number;
	onPick: (kind: PickKind) => void;
	/** Unset where this deployment takes no email. */
	onForward?: () => void;
	onClose: () => void;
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
				{unsent > 0 && (
					<Link to="/upload" className={PAPER_ROW} onClick={onClose}>
						<PaperRowContent picture={photosPicture} more>
							{describeCount(unsent, "photo")} not uploaded
						</PaperRowContent>
					</Link>
				)}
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
			<p className="px-2 pt-3 max-wide:hidden">
				Or drop them anywhere on the page
			</p>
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
	const addFiles = useAddFiles();

	function take(input: HTMLInputElement) {
		const files = Array.from(input.files ?? []);
		// Emptied, so picking the same file again still counts as a change.
		input.value = "";
		if (files.length === 0) return;
		onPicked();
		addFiles(files);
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
