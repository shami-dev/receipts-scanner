import { Buffer } from "node:buffer";
import { type ChangeEvent, useRef, useState } from "react";
import { data, Link, redirect, useNavigation, useSubmit } from "react-router";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import {
	deleteReceiptFile,
	receiptPublicId,
	uploadReceiptFile,
} from "~/lib/cloudinary.server";
import {
	detectFileType,
	MIME_TYPE_BY_TYPE,
	NOT_SUPPORTED_MESSAGE,
} from "~/lib/file-type";
import {
	type ExtractedReceipt,
	extractReceiptFromFile,
} from "~/lib/openai.server";
import {
	discardPendingReceipt,
	findPendingReceiptByPublicId,
	setPendingReceipt,
} from "~/lib/pending-receipt.server";
import { consumeDailyQuota, dailyLimitMessage } from "~/lib/rate-limit.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/upload";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

// A hint for the file picker/client-side check only — the server decides on
// the file's bytes via `detectFileType`. Includes both HEIC MIME spellings
// and the `image/heif` browsers sometimes report for the same files.
const ACCEPTED_MIME_TYPES = [
	"application/pdf",
	"image/jpeg",
	"image/png",
	"image/heic",
	"image/heif",
];
const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".heic", ".heif"];

/** The action's only non-redirect outcome, typed once so callers need no cast. */
function actionError(error: string, status: number) {
	return data({ error }, { status });
}

export async function loader({ request }: Route.LoaderArgs) {
	const url = new URL(request.url);
	const expired = url.searchParams.get("expired") === "1";
	return { expired };
}

export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);

	const formData = await request.formData();
	const entries = formData.getAll("files");
	const files = entries.filter((entry): entry is File => entry instanceof File);

	if (files.length === 0) {
		return actionError("Please upload a receipt file.", 400);
	}

	if (files.length > 1) {
		return actionError(
			"Only one file can be uploaded at a time. Please select a single file.",
			400,
		);
	}

	const file = files[0];

	if (file.size > MAX_FILE_SIZE_BYTES) {
		return actionError("File is too large. Please keep it under 10 MB.", 400);
	}

	const arrayBuffer = await file.arrayBuffer();
	const filePayload = {
		filename: file.name,
		data: Buffer.from(arrayBuffer),
	};

	// `file.type` and the extension are both set by the client. The bytes are
	// not, and this is the last point before the file costs money.
	const fileType = detectFileType(filePayload.data);
	if (!fileType) {
		return actionError(NOT_SUPPORTED_MESSAGE, 400);
	}

	const userId = user.id;

	// A review that was started for this exact file and not yet saved: its file
	// is already in Cloudinary, so re-extracting would report a duplicate of
	// itself. The client presents an explicit choice; `startOver` is set when
	// the user picks it, and the stale draft plus its blob are discarded so the
	// fresh upload goes through. Absent that flag (e.g. a non-JS submit) the
	// safe default is to reopen the existing review rather than error.
	const publicId = receiptPublicId(filePayload.data, userId, fileType);
	const resumable = await findPendingReceiptByPublicId(userId, publicId);
	if (resumable) {
		if (formData.get("discardPending") !== "1") {
			return redirect(
				`/upload/review?token=${encodeURIComponent(resumable.id)}`,
			);
		}
		await discardPendingReceipt(resumable.id, userId);
	}

	// Counted here rather than at the top of the action: everything above is
	// free, and resuming a review the user already paid for should not cost a
	// second slot. Everything below spends OpenAI and Cloudinary quota.
	//
	// A failed extraction still consumes its slot. Refunding one would make
	// "cause an error" the way around the cap, and the request that fails
	// validation *after* the model answered has already been paid for.
	const quota = await consumeDailyQuota(userId, "receipt_upload");
	if (!quota.allowed) {
		return actionError(dailyLimitMessage(quota, "receipt_upload"), 429);
	}

	let extractedReceipts: ExtractedReceipt[];
	let uploadResult: Awaited<ReturnType<typeof uploadReceiptFile>>;

	if (fileType === "heic") {
		// OpenAI's vision API doesn't read HEIC, so the file has to reach
		// Cloudinary first: its eager JPEG transform is what produces a copy
		// to extract from, without adding a HEIC-decode dependency here.
		uploadResult = await uploadReceiptFile(filePayload.data, userId, fileType);
		if (uploadResult.isDuplicate) {
			return actionError(DUPLICATE_MESSAGE, 409);
		}
		if (!uploadResult.convertedJpegUrl) {
			await deleteReceiptFile(uploadResult.publicId).catch(() => {});
			return actionError(
				"Could not convert your photo. Please try again.",
				500,
			);
		}

		try {
			const converted = await fetch(uploadResult.convertedJpegUrl);
			if (!converted.ok) {
				throw new Error("Could not fetch the converted photo.");
			}
			extractedReceipts = await extractReceiptFromFile(
				[
					{
						filename: filePayload.filename,
						data: Buffer.from(await converted.arrayBuffer()),
						mimeType: MIME_TYPE_BY_TYPE.jpeg,
					},
				],
				userId,
			);
		} catch (err) {
			await deleteReceiptFile(uploadResult.publicId).catch(() => {});
			const message =
				err instanceof Error ? err.message : "Receipt extraction failed.";
			return actionError(message, 500);
		}
	} else {
		try {
			extractedReceipts = await extractReceiptFromFile(
				[
					{
						filename: filePayload.filename,
						data: filePayload.data,
						mimeType: MIME_TYPE_BY_TYPE[fileType],
					},
				],
				userId,
			);
		} catch (err) {
			const message =
				err instanceof Error ? err.message : "Receipt extraction failed.";
			return actionError(message, 500);
		}

		uploadResult = await uploadReceiptFile(filePayload.data, userId, fileType);
		if (uploadResult.isDuplicate) {
			return actionError(DUPLICATE_MESSAGE, 409);
		}
	}

	// Store the file and the extraction before handing off to the review page.
	// The review used to read both from a module-level Map, which only works
	// when the same lambda serves both requests — it usually does not.
	let token: string;
	try {
		token = await setPendingReceipt({
			userId,
			filename: filePayload.filename,
			cloudinaryPublicId: uploadResult.publicId,
			contentType: MIME_TYPE_BY_TYPE[fileType],
			previewUrl: uploadResult.previewUrl,
			extracted: extractedReceipts[0],
		});
	} catch {
		// Without the row nothing will ever reference this blob, and leaving
		// it behind would make the next upload of the same file a duplicate
		// of a receipt that was never saved.
		await deleteReceiptFile(uploadResult.publicId).catch(() => {});
		return actionError("Could not store your receipt. Please try again.", 500);
	}

	return redirect(`/upload/review?token=${encodeURIComponent(token)}`);
}

const DUPLICATE_MESSAGE =
	"This receipt was already uploaded. Please upload a different file.";

export default function Upload({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { expired } = loaderData;
	const [isDragging, setIsDragging] = useState(false);
	const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
	const [isChecking, setIsChecking] = useState(false);
	const [resumable, setResumable] = useState<{
		token: string;
		filename: string;
	} | null>(null);
	const [isStartingOver, setIsStartingOver] = useState(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const navigation = useNavigation();
	const submit = useSubmit();
	const isSubmitting = navigation.state === "submitting";

	const serverError = actionData?.error;

	function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
		const files = Array.from(e.currentTarget.files ?? []);
		if (files.length === 0) {
			setSelectedFiles([]);
			return;
		}

		// Only one file allowed; take the first if user selected multiple (e.g. via drag)
		const file = files[0];
		// A hint, not a check: the server decides on the file's bytes.
		const looksSupported =
			ACCEPTED_MIME_TYPES.includes(file.type) ||
			ACCEPTED_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext));

		if (!looksSupported) {
			setClientError("Only PDF, JPEG, PNG, or HEIC files are allowed.");
			e.currentTarget.value = "";
			setSelectedFiles([]);
			return;
		}

		setClientError(null);
		setResumable(null);
		setIsStartingOver(false);
		setSelectedFiles([file]);
	}

	function submitUpload(file: File, discardPending: boolean) {
		const submitFormData = new FormData();
		submitFormData.append("files", file);
		if (discardPending) {
			submitFormData.append("discardPending", "1");
		}
		submit(submitFormData, { method: "post", encType: "multipart/form-data" });
	}

	async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setClientError(null);
		setResumable(null);
		if (selectedFiles.length === 0) {
			setClientError("Please upload a receipt file.");
			return;
		}
		const file = selectedFiles[0];
		const checkForm = new FormData();
		checkForm.append("file", file);
		setIsChecking(true);
		try {
			const res = await fetch("/api/check-duplicate", {
				method: "POST",
				body: checkForm,
				credentials: "same-origin",
			});
			const result = (await res.json()) as {
				duplicate?: boolean;
				error?: string;
				resumable?: { token: string; filename: string };
			};
			if (result.duplicate === true) {
				setClientError(DUPLICATE_MESSAGE);
				return;
			}
			if (result.error && !res.ok) {
				setClientError(result.error);
				return;
			}
			if (result.resumable) {
				// An unfinished review already exists for this exact file. Let the
				// user choose rather than silently reopening a stale draft.
				setResumable(result.resumable);
				return;
			}
		} catch {
			setClientError("Could not check receipt. Please try again.");
			return;
		} finally {
			setIsChecking(false);
		}
		submitUpload(file, false);
	}

	function formatFileSize(bytes: number) {
		if (bytes >= 1024 * 1024) {
			return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
		}
		if (bytes >= 1024) {
			return `${(bytes / 1024).toFixed(1)} KB`;
		}
		return `${bytes} B`;
	}

	return (
		<main className="container mx-auto">
			<h1 className="text-2xl font-bold mb-4">Upload receipts</h1>
			<p className="mb-6 text-base-content/70">
				Upload one receipt (PDF or photo) to have its contents automatically
				extracted and categorized.
			</p>

			{expired && (
				<div className="alert alert-warning mb-6">
					<span>
						We couldn&apos;t find that review — it may have been completed or
						replaced. Please upload your receipt again.
					</span>
				</div>
			)}

			<div className="alert alert-info mb-6">
				<span>
					Only one file can be uploaded at a time. To process another receipt,
					upload it after this one is done.
				</span>
			</div>

			<form className="space-y-6" onSubmit={handleSubmit}>
				{(clientError || serverError) && (
					<div className="alert alert-error">
						<span>{clientError ?? serverError}</span>
					</div>
				)}

				{resumable && (
					<div className="alert alert-warning flex-col items-start gap-3">
						<span>
							You already have an unfinished review for{" "}
							<strong>{resumable.filename}</strong>. Any edits you made then
							were not saved.
						</span>
						<div className="flex flex-wrap gap-2">
							<Link
								to={`/upload/review?token=${encodeURIComponent(resumable.token)}`}
								className="btn btn-sm btn-primary"
							>
								Resume review
							</Link>
							<button
								type="button"
								className="btn btn-sm btn-outline"
								disabled={isSubmitting || isStartingOver}
								onClick={() => {
									if (isStartingOver || selectedFiles.length === 0) return;
									setIsStartingOver(true);
									setResumable(null);
									submitUpload(selectedFiles[0], true);
								}}
							>
								Start over
							</button>
						</div>
					</div>
				)}

				<label
					htmlFor="receipt-files"
					className={`relative flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition ${
						isDragging
							? "border-primary bg-base-200"
							: "border-base-300 bg-base-200/60"
					}`}
					onDragOver={(e) => {
						e.preventDefault();
						setIsDragging(true);
					}}
					onDragLeave={() => setIsDragging(false)}
					onDrop={() => {
						setIsDragging(false);
					}}
				>
					<input
						id="receipt-files"
						ref={fileInputRef}
						type="file"
						name="files"
						accept={ACCEPTED_MIME_TYPES.join(",")}
						className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
						onChange={handleFilesSelected}
					/>

					<div className="pointer-events-none flex flex-col items-center gap-3">
						<div className="flex h-12 w-12 items-center justify-center rounded-full bg-base-100 shadow">
							<span className="text-2xl">📄</span>
						</div>
						<div>
							<p className="text-lg font-semibold">
								Drag and drop one receipt file
							</p>
							<p className="text-sm text-base-content/70">
								Or click to browse and select a single file
							</p>
						</div>
						<p className="text-xs text-base-content/60">
							PDF, JPEG, PNG, or HEIC photos are supported. One file at a time.
						</p>
					</div>
				</label>

				<div className="rounded-lg bg-base-200 p-4">
					<h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-base-content/70">
						Selected file
					</h2>
					{selectedFiles.length > 0 ? (
						<div className="flex items-center justify-between text-sm">
							<span className="truncate">{selectedFiles[0].name}</span>
							<span className="text-base-content/70 shrink-0 ml-2">
								{formatFileSize(selectedFiles[0].size)}
							</span>
						</div>
					) : (
						<p className="text-sm text-base-content/60">
							No file selected yet.
						</p>
					)}
				</div>

				<div className="flex flex-col gap-2">
					<button
						id="scan-receipt"
						type="submit"
						className="btn btn-primary w-full sm:w-auto"
						disabled={isChecking || isSubmitting || selectedFiles.length === 0}
					>
						{isChecking ? (
							<>
								<span className="loading loading-spinner loading-sm" />
								<span>Checking receipt...</span>
							</>
						) : isSubmitting ? (
							<>
								<span className="loading loading-spinner loading-sm" />
								<span>Scanning receipt...</span>
							</>
						) : (
							"Scan receipt"
						)}
					</button>
					<p className="text-xs text-base-content/60">
						Your file is processed securely on the server. This may take a
						moment depending on file size.
					</p>
				</div>
			</form>
		</main>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Upload failed"
			description="Your receipt was not processed and nothing was saved. Please try uploading it again."
			to="/upload"
			label="Back to upload"
		/>
	);
}
