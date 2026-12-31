import { useRef } from "react";
import { PrefetchPageLinks, useNavigate } from "react-router";
import cameraPicture from "~/assets/pictures/camera.svg";
import envelopePicture from "~/assets/pictures/envelope.svg";
import photosPicture from "~/assets/pictures/photos.svg";
import {
	PAPER_ROW,
	PaperHeading,
	PaperRowContent,
} from "~/components/shell/paper";
import type { MenuView } from "~/lib/app-menu";
import { leavePickedFiles } from "~/lib/picked-files";
import { ACCEPTED_MIME_TYPES } from "~/lib/receipt-upload";

/**
 * The Add menu's first view. On a phone the camera and the files are two rows,
 * because Safari's own chooser hides the camera one tap deeper; a computer has
 * one. What is picked goes to `/upload` through `picked-files.ts`.
 */
export function AddMenu({
	emailIntake,
	onShow,
	onClose,
}: {
	emailIntake: boolean;
	onShow: (view: MenuView) => void;
	onClose: () => void;
}) {
	const cameraRef = useRef<HTMLInputElement>(null);
	const filesRef = useRef<HTMLInputElement>(null);
	const navigate = useNavigate();

	function take(input: HTMLInputElement) {
		const files = Array.from(input.files ?? []);
		// Emptied, so picking the same file again still counts as a change.
		input.value = "";
		if (files.length === 0) return;
		leavePickedFiles(files);
		onClose();
		void navigate("/upload");
	}

	return (
		<>
			<PrefetchPageLinks page="/upload" />
			<PaperHeading>Add receipts</PaperHeading>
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
			<div className="pt-2">
				<button
					type="button"
					className={`cursor-pointer ${PAPER_ROW} wide:hidden`}
					onClick={() => cameraRef.current?.click()}
				>
					<PaperRowContent picture={cameraPicture}>
						Take a photo
					</PaperRowContent>
				</button>
				<button
					type="button"
					className={`cursor-pointer ${PAPER_ROW}`}
					onClick={() => filesRef.current?.click()}
				>
					<PaperRowContent picture={photosPicture}>
						Choose photos or PDFs
					</PaperRowContent>
				</button>
				{emailIntake && (
					<button
						type="button"
						className={`cursor-pointer ${PAPER_ROW}`}
						onClick={() => onShow("mail")}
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
