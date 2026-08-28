import { type ChangeEvent, useRef, useState } from "react";
import { data, Link, redirect, useNavigation, useSubmit } from "react-router";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import {
	preflightReceipt,
	readReceiptFile,
	uploadToCloudinary,
} from "~/lib/cloudinary-upload.client";
import {
	type DETECTABLE_FILE_TYPES,
	NOT_SUPPORTED_MESSAGE,
} from "~/lib/file-type";
import { ingestReceiptFile } from "~/lib/receipt-ingest.server";
import {
	ACCEPTED_EXTENSIONS,
	ACCEPTED_MIME_TYPES,
	DUPLICATE_MESSAGE,
	FILE_TOO_LARGE_MESSAGE,
	MAX_FILE_SIZE_BYTES,
	type UploadedFileRef,
	UploadedFileRefSchema,
} from "~/lib/receipt-upload";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/upload";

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
	const entries = formData
		.getAll("files")
		.filter((entry): entry is string => typeof entry === "string");

	if (entries.length === 0) {
		return actionError("Please upload a receipt file.", 400);
	}

	if (entries.length > 1) {
		return actionError(
			"Only one file can be uploaded at a time. Please select a single file.",
			400,
		);
	}

	let ref: UploadedFileRef;
	try {
		ref = UploadedFileRefSchema.parse(JSON.parse(entries[0]));
	} catch {
		return actionError("Please upload a receipt file.", 400);
	}

	const result = await ingestReceiptFile({ ...ref, userId: user.id });
	if (!result.ok) {
		return actionError(result.message, result.status);
	}

	return redirect(`/upload/review?token=${encodeURIComponent(result.token)}`);
}

export default function Upload({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { expired } = loaderData;
	const [isDragging, setIsDragging] = useState(false);
	const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
	// "checking" is the hash plus the pre-flight; "uploading" is the browser
	// sending the file to Cloudinary; "submitted" is between that and the
	// action's redirect, where `navigation.state` has not caught up yet.
	const [phase, setPhase] = useState<
		"idle" | "checking" | "uploading" | "submitted"
	>("idle");
	const [resumable, setResumable] = useState<{
		token: string;
		filename: string;
		hash: string;
		fileType: (typeof DETECTABLE_FILE_TYPES)[number];
	} | null>(null);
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
		// A hint, not a check: the format is decided on the file's bytes, here
		// and again on the server. The size is a real check — the browser is
		// what uploads now, so this is the last point before it spends one.
		const looksSupported =
			ACCEPTED_MIME_TYPES.includes(file.type) ||
			ACCEPTED_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext));

		if (!looksSupported) {
			setClientError("Only PDF, JPEG, PNG, or HEIC files are allowed.");
			e.currentTarget.value = "";
			setSelectedFiles([]);
			return;
		}

		if (file.size > MAX_FILE_SIZE_BYTES) {
			setClientError(FILE_TOO_LARGE_MESSAGE);
			e.currentTarget.value = "";
			setSelectedFiles([]);
			return;
		}

		setClientError(null);
		setResumable(null);
		setSelectedFiles([file]);
	}

	/**
	 * Hands the action a content hash and a name. The file itself is already
	 * in Cloudinary — this POST is a few hundred bytes whatever the receipt
	 * weighs. Left in the "submitted" phase rather than "idle": the button
	 * must stay disabled through the gap between this call returning and
	 * `navigation.state` becoming "submitting", or a fast double-click could
	 * fire the action twice.
	 */
	function submitUpload(ref: UploadedFileRef) {
		const submitFormData = new FormData();
		submitFormData.append(
			"files",
			JSON.stringify({ ...ref, filename: ref.filename.slice(0, 255) }),
		);
		submit(submitFormData, {
			method: "post",
			encType: "application/x-www-form-urlencoded",
		});
		setPhase("submitted");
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

		let hash: string;
		let fileType: (typeof DETECTABLE_FILE_TYPES)[number];
		setPhase("checking");
		try {
			const read = await readReceiptFile(file);
			if (!read.fileType) {
				setClientError(NOT_SUPPORTED_MESSAGE);
				setPhase("idle");
				return;
			}
			hash = read.hash;
			fileType = read.fileType;

			const preflight = await preflightReceipt(hash, fileType);
			if (preflight.duplicate) {
				setClientError(DUPLICATE_MESSAGE);
				setPhase("idle");
				return;
			}
			if (preflight.resumable) {
				// An unfinished review already exists for this exact file. Let the
				// user choose rather than silently reopening a stale draft — and
				// neither choice re-uploads, since the file is already stored.
				setResumable({ ...preflight.resumable, hash, fileType });
				setPhase("idle");
				return;
			}
			if (!preflight.upload) {
				setClientError("Could not check receipt. Please try again.");
				setPhase("idle");
				return;
			}

			setPhase("uploading");
			await uploadToCloudinary(file, preflight.upload);
		} catch (err) {
			setClientError(
				err instanceof Error
					? err.message
					: "Could not upload your receipt. Please try again.",
			);
			setPhase("idle");
			return;
		}

		submitUpload({ hash, fileType, filename: file.name });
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

			<noscript>
				<div className="alert alert-warning mb-6">
					<span>
						Uploading a receipt needs JavaScript: your browser sends the file to
						our image host directly, which is what lets a full-size photo
						through.
					</span>
				</div>
			</noscript>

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
								disabled={phase !== "idle" || isSubmitting}
								onClick={() => {
									if (selectedFiles.length === 0) return;
									const { hash, fileType } = resumable;
									setResumable(null);
									submitUpload({
										hash,
										fileType,
										filename: selectedFiles[0].name,
										discardPending: true,
									});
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
						disabled={
							phase !== "idle" || isSubmitting || selectedFiles.length === 0
						}
					>
						{phase === "checking" ? (
							<>
								<span className="loading loading-spinner loading-sm" />
								<span>Checking receipt...</span>
							</>
						) : phase === "uploading" ? (
							<>
								<span className="loading loading-spinner loading-sm" />
								<span>Uploading receipt...</span>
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
						Your file goes straight to our secure storage, and the server reads
						it from there. This may take a moment.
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
