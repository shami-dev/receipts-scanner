import { type ChangeEvent, useEffect, useRef, useState } from "react";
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
import { listPendingReceipts } from "~/lib/pending-receipt.server";
import { consumeDailyQuota, dailyLimitMessage } from "~/lib/rate-limit.server";
import { ingestReceiptFile } from "~/lib/receipt-ingest.server";
import {
	ACCEPTED_EXTENSIONS,
	ACCEPTED_MIME_TYPES,
	DUPLICATE_MESSAGE,
	FILE_TOO_LARGE_MESSAGE,
	MAX_BATCH_FILES,
	MAX_FILE_SIZE_BYTES,
	type ReceiptUploadTicket,
	TOO_MANY_FILES_MESSAGE,
	type UploadedFileRef,
	UploadedFileRefSchema,
} from "~/lib/receipt-upload";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/upload";

/** A file that became a review, and the token that opens it. */
type ScannedFile = { filename: string; token: string };

/** A file that did not, and why. */
type FailedFile = { filename: string; message: string };

/**
 * The action's non-redirect outcomes, typed once so callers need no cast.
 *
 * `error` is a whole-request failure — nothing was uploaded. `results` is the
 * partial-success case a batch introduces: some files became reviews and some
 * did not, and the ones that did are extractions already paid for, so they are
 * reported rather than thrown away.
 */
function actionResult(
	body: { error?: string; ok?: ScannedFile[]; failed?: FailedFile[] },
	status: number,
) {
	return data(body, { status });
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const expired = url.searchParams.get("expired") === "1";

	// Five files become five independent reviews, and a user who confirms two
	// and closes the tab has no other way back to the other three.
	const pending = (await listPendingReceipts(user.id)).map((entry) => ({
		token: entry.id,
		filename: entry.filename,
	}));

	return { expired, pending };
}

export async function action({ request }: Route.ActionArgs) {
	const user = await requireUser(request);

	const formData = await request.formData();
	const entries = formData
		.getAll("files")
		.filter((entry): entry is string => typeof entry === "string");

	if (entries.length === 0) {
		return actionResult({ error: "Please upload a receipt file." }, 400);
	}

	// The browser caps the selection too, but its copy of the number is a
	// courtesy — this is the one that binds.
	//
	// Counted on the raw entries rather than the deduplicated set below, so
	// six entries that happen to contain a repeat are refused rather than
	// quietly accepted as five. The browser never sends that, which is the
	// point: a submission that does not look like one this app produced is
	// turned away before it decides anything.
	if (entries.length > MAX_BATCH_FILES) {
		return actionResult({ error: TOO_MANY_FILES_MESSAGE }, 400);
	}

	let refs: UploadedFileRef[];
	try {
		refs = entries.map((entry) =>
			UploadedFileRefSchema.parse(JSON.parse(entry)),
		);
	} catch {
		return actionResult({ error: "Please upload a receipt file." }, 400);
	}

	// Two copies of the same file in one selection are the same content hash,
	// so they are the same stored blob and the same review. Caught here as well
	// as in the browser because the count below is what gets charged.
	//
	// `Map` keeps the last entry for a repeated key, so a file submitted twice
	// under two names is reported under the second one. Either name describes
	// the same bytes and the same review, so which one survives does not
	// matter.
	const unique = [...new Map(refs.map((ref) => [ref.hash, ref])).values()];

	// Every slot is claimed in one atomic statement before any extraction
	// starts: a batch that does not fit is refused whole, rather than paying
	// for four files and failing on the fifth with nothing able to refund it.
	const quota = await consumeDailyQuota(user.id, "receipt_upload", {
		count: unique.length,
	});
	if (!quota.allowed) {
		return actionResult(
			{ error: dailyLimitMessage(quota, "receipt_upload") },
			429,
		);
	}

	// Concurrent, not sequential: at a 20s p50 five files in series would be
	// ~100s and could reach ~340s at p95, which no 300s ceiling survives.
	// Together they cost about what the slowest one does.
	const results = await Promise.all(
		unique.map(async (ref) => ({
			ref,
			result: await ingestReceiptFile({ ...ref, userId: user.id }),
		})),
	);

	const ok: ScannedFile[] = [];
	const failed: FailedFile[] = [];
	for (const { ref, result } of results) {
		if (result.ok) {
			ok.push({ filename: ref.filename, token: result.token });
		} else {
			failed.push({ filename: ref.filename, message: result.message });
		}
	}

	// Nothing worked and there is only one thing to say: say it as an error,
	// so a single failed upload reads exactly as it did before batching.
	if (ok.length === 0 && failed.length === 1) {
		return actionResult({ error: failed[0].message }, 400);
	}

	if (failed.length === 0) {
		// Straight into the first review, exactly as a single upload has always
		// done. The rest are reachable from there and from this page.
		//
		// "First" is the first file submitted, which is not necessarily the one
		// the review page will call "Receipt 1 of 5": that ordering is by row
		// creation, and the rows are created as concurrent extractions finish.
		// Only the label is affected — every review in the batch is reachable
		// either way.
		return redirect(`/upload/review?token=${encodeURIComponent(ok[0].token)}`);
	}

	return actionResult({ ok, failed }, 200);
}

/** One file the user has picked, and what the pre-flight said about it. */
type SelectedFile = {
	/** Stable across re-renders so React keys survive a removal. */
	key: string;
	file: File;
	/** A local `URL.createObjectURL`, or null for a format it cannot render. */
	objectUrl: string | null;
	status: "checking" | "ready" | "duplicate" | "resumable" | "error";
	hash?: string;
	fileType?: (typeof DETECTABLE_FILE_TYPES)[number];
	upload?: ReceiptUploadTicket;
	/** A picture of the stored copy, when the server had one to give. */
	thumbnailUrl?: string;
	resumable?: { token: string; filename: string };
	message?: string;
	/** Set by "Start over": drop the open review and extract again. */
	startOver?: boolean;
};

/** A row whose pre-flight came back: it knows what the file is. */
type CheckedFile = SelectedFile & {
	hash: string;
	fileType: (typeof DETECTABLE_FILE_TYPES)[number];
};

/**
 * Only these two render from a local `File`. A HEIC will not decode outside
 * Safari and a PDF will not decode at all, so those get a typed tile instead
 * of a broken image — replaced by the server's thumbnail if the file turns out
 * to be one Cloudinary already holds.
 */
const LOCALLY_RENDERABLE = ["image/jpeg", "image/png"];

function formatFileSize(bytes: number) {
	if (bytes >= 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}
	if (bytes >= 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${bytes} B`;
}

/** The short label on the tile that stands in for an unrenderable format. */
function fileLabel(file: File): string {
	const dot = file.name.lastIndexOf(".");
	const ext = dot > 0 ? file.name.slice(dot + 1).toUpperCase() : "FILE";
	return ext.slice(0, 4);
}

export default function Upload({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { expired, pending } = loaderData;
	const [isDragging, setIsDragging] = useState(false);
	const [selected, setSelected] = useState<SelectedFile[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
	// Checking is per row, so it is a row's status rather than a page phase.
	// "uploading" is the browser sending files to Cloudinary; "submitted" is
	// between that and the action's redirect, where `navigation.state` has not
	// caught up yet.
	const [phase, setPhase] = useState<"idle" | "uploading" | "submitted">(
		"idle",
	);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const navigation = useNavigation();
	const submit = useSubmit();
	const isSubmitting = navigation.state === "submitting";

	const serverError = actionData?.error;
	const okResults = actionData?.ok ?? [];
	const failedResults = actionData?.failed ?? [];

	// An object URL is a document-lifetime reference to the file's bytes, so
	// the rows that own one have to give it back. Removing a row revokes its
	// own; this covers the rest when the page goes away.
	//
	// The rows are read through a ref rather than the effect's dependencies:
	// depending on `selected` would run the cleanup on every list change and
	// revoke URLs that are still on screen.
	const selectedRef = useRef<SelectedFile[]>(selected);
	selectedRef.current = selected;
	useEffect(() => {
		return () => {
			for (const row of selectedRef.current) {
				if (row.objectUrl) URL.revokeObjectURL(row.objectUrl);
			}
		};
	}, []);

	function updateRow(key: string, patch: Partial<SelectedFile>) {
		setSelected((rows) =>
			rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
		);
	}

	function removeRow(key: string) {
		setSelected((rows) => {
			const row = rows.find((candidate) => candidate.key === key);
			if (row?.objectUrl) URL.revokeObjectURL(row.objectUrl);
			return rows.filter((candidate) => candidate.key !== key);
		});
		setClientError(null);
	}

	/**
	 * Reads a file, asks the server about it, and badges its row.
	 *
	 * Run per file and concurrently: the pre-flight is a hash-only JSON round
	 * trip, so checking five costs about what checking one does, and the user
	 * learns a receipt is a duplicate while picking rather than after paying.
	 */
	async function checkRow(row: SelectedFile) {
		try {
			const read = await readReceiptFile(row.file);
			if (!read.fileType) {
				updateRow(row.key, {
					status: "error",
					message: NOT_SUPPORTED_MESSAGE,
				});
				return;
			}

			const preflight = await preflightReceipt(read.hash, read.fileType);
			const common = {
				hash: read.hash,
				fileType: read.fileType,
				thumbnailUrl: preflight.thumbnailUrl,
			};

			if (preflight.duplicate) {
				updateRow(row.key, {
					...common,
					status: "duplicate",
					message: DUPLICATE_MESSAGE,
				});
				return;
			}
			if (preflight.resumable) {
				// An unfinished review already exists for this exact file. The
				// user chooses; neither choice re-uploads, since the bytes are
				// already stored.
				updateRow(row.key, {
					...common,
					status: "resumable",
					resumable: preflight.resumable,
				});
				return;
			}
			if (!preflight.upload) {
				updateRow(row.key, {
					...common,
					status: "error",
					message: "Could not check receipt. Please try again.",
				});
				return;
			}

			updateRow(row.key, {
				...common,
				status: "ready",
				upload: preflight.upload,
			});
		} catch (err) {
			updateRow(row.key, {
				status: "error",
				message:
					err instanceof Error
						? err.message
						: "Could not check receipt. Please try again.",
			});
		}
	}

	function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
		const picked = Array.from(e.currentTarget.files ?? []);
		// The input is cleared either way: it is a picker, not the source of
		// truth, and leaving a value there would stop the same file being
		// picked again after it was removed from the list.
		e.currentTarget.value = "";
		if (picked.length === 0) return;

		setClientError(null);

		const accepted: SelectedFile[] = [];
		let rejection: string | null = null;

		for (const file of picked) {
			if (selected.length + accepted.length >= MAX_BATCH_FILES) {
				rejection = TOO_MANY_FILES_MESSAGE;
				break;
			}

			// A hint, not a check: the format is decided on the file's bytes,
			// here and again on the server. The size is a real check — the
			// browser is what uploads now, so this is the last point before it
			// spends one.
			const looksSupported =
				ACCEPTED_MIME_TYPES.includes(file.type) ||
				ACCEPTED_EXTENSIONS.some((ext) =>
					file.name.toLowerCase().endsWith(ext),
				);
			if (!looksSupported) {
				rejection = "Only PDF, JPEG, PNG, or HEIC files are allowed.";
				continue;
			}
			if (file.size > MAX_FILE_SIZE_BYTES) {
				rejection = FILE_TOO_LARGE_MESSAGE;
				continue;
			}
			// The same file picked twice, caught before it costs a round trip.
			// The content hash catches the rest, once it is known.
			const alreadyListed = [...selected, ...accepted].some(
				(row) =>
					row.file.name === file.name &&
					row.file.size === file.size &&
					row.file.lastModified === file.lastModified,
			);
			if (alreadyListed) continue;

			accepted.push({
				key: `${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
				file,
				objectUrl: LOCALLY_RENDERABLE.includes(file.type)
					? URL.createObjectURL(file)
					: null,
				status: "checking",
			});
		}

		if (rejection) setClientError(rejection);
		if (accepted.length === 0) return;

		setSelected((rows) => [...rows, ...accepted]);
		for (const row of accepted) void checkRow(row);
	}

	/**
	 * Hands the action a content hash and a name per file. The files are
	 * already in Cloudinary — this POST is a few hundred bytes each whatever
	 * the receipts weigh. Left in the "submitted" phase rather than "idle": the
	 * button must stay disabled through the gap between this call returning and
	 * `navigation.state` becoming "submitting", or a fast double-click could
	 * fire the action twice.
	 */
	function submitUpload(refs: UploadedFileRef[]) {
		const submitFormData = new FormData();
		for (const ref of refs) {
			submitFormData.append(
				"files",
				JSON.stringify({ ...ref, filename: ref.filename.slice(0, 255) }),
			);
		}
		submit(submitFormData, {
			method: "post",
			encType: "application/x-www-form-urlencoded",
		});
		setPhase("submitted");
	}

	/**
	 * The rows that will actually be sent: ready, plus any told to start over.
	 *
	 * The predicate narrows rather than just filtering, because a row only has
	 * a hash and a file type once its pre-flight came back — and those two are
	 * the whole payload. Nothing without them can be submitted, and the type
	 * says so instead of an assertion at the call site.
	 */
	function submittableRows(rows: SelectedFile[]): CheckedFile[] {
		return rows.filter(
			(row): row is CheckedFile =>
				row.hash !== undefined &&
				row.fileType !== undefined &&
				(row.status === "ready" ||
					(row.status === "resumable" && row.startOver === true)),
		);
	}

	async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setClientError(null);

		const rows = submittableRows(selected);
		if (rows.length === 0) {
			setClientError(
				selected.length === 0
					? "Please upload a receipt file."
					: "None of the selected files are ready to scan.",
			);
			return;
		}

		setPhase("uploading");
		let refs: UploadedFileRef[];
		try {
			// Uploaded concurrently for the same reason they are extracted
			// concurrently: five small files should not take five times as long
			// as one. Collected from the results rather than pushed from inside
			// the callbacks, so the submitted order is the order on screen.
			refs = await Promise.all(
				rows.map(async (row) => {
					// A start-over row has no ticket — its bytes are already in
					// Cloudinary, so there is nothing to send.
					if (row.upload) {
						await uploadToCloudinary(row.file, row.upload);
					}
					return {
						hash: row.hash,
						fileType: row.fileType,
						filename: row.file.name,
						...(row.startOver ? { discardPending: true } : {}),
					};
				}),
			);
		} catch (err) {
			setClientError(
				err instanceof Error
					? err.message
					: "Could not upload your receipts. Please try again.",
			);
			setPhase("idle");
			return;
		}

		submitUpload(refs);
	}

	const readyCount = submittableRows(selected).length;
	const isBusy = phase !== "idle" || isSubmitting;
	const isChecking = selected.some((row) => row.status === "checking");

	return (
		<main className="container mx-auto">
			<h1 className="text-2xl font-bold mb-4">Upload receipts</h1>
			<p className="mb-6 text-base-content/70">
				Upload up to {MAX_BATCH_FILES} receipts (PDF or photo) at once to have
				their contents automatically extracted and categorized.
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

			{pending.length > 0 && (
				<section className="rounded-lg border border-base-300 bg-base-200 p-4 mb-6">
					<h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-base-content/70">
						Unfinished reviews ({pending.length})
					</h2>
					<ul className="space-y-2">
						{pending.map((entry) => (
							<li
								key={entry.token}
								className="flex items-center justify-between gap-3 text-sm"
							>
								<span className="truncate">{entry.filename}</span>
								<Link
									to={`/upload/review?token=${encodeURIComponent(entry.token)}`}
									className="btn btn-xs btn-primary shrink-0"
								>
									Review
								</Link>
							</li>
						))}
					</ul>
				</section>
			)}

			{(okResults.length > 0 || failedResults.length > 0) && (
				<section className="rounded-lg border border-base-300 bg-base-100 p-4 mb-6">
					<h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-base-content/70">
						Upload results
					</h2>
					<ul className="space-y-2">
						{okResults.map((entry) => (
							<li
								key={entry.token}
								className="flex items-center justify-between gap-3 text-sm"
							>
								<span className="truncate">
									<span className="badge badge-success badge-sm mr-2">
										Scanned
									</span>
									{entry.filename}
								</span>
								<Link
									to={`/upload/review?token=${encodeURIComponent(entry.token)}`}
									className="btn btn-xs btn-primary shrink-0"
								>
									Review
								</Link>
							</li>
						))}
						{failedResults.map((entry) => (
							<li
								key={`${entry.filename}-${entry.message}`}
								className="text-sm"
							>
								<span className="badge badge-error badge-sm mr-2">Failed</span>
								<span className="font-medium">{entry.filename}</span>
								<span className="text-base-content/70"> — {entry.message}</span>
							</li>
						))}
					</ul>
				</section>
			)}

			<form className="space-y-6" onSubmit={handleSubmit}>
				{(clientError || serverError) && (
					<div className="alert alert-error">
						<span>{clientError ?? serverError}</span>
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
						multiple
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
								Drag and drop your receipts
							</p>
							<p className="text-sm text-base-content/70">
								Or click to browse and select up to {MAX_BATCH_FILES} files
							</p>
						</div>
						<p className="text-xs text-base-content/60">
							PDF, JPEG, PNG, or HEIC photos are supported.
						</p>
					</div>
				</label>

				<div className="rounded-lg bg-base-200 p-4">
					<h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-base-content/70">
						Selected files ({selected.length}/{MAX_BATCH_FILES})
					</h2>
					{selected.length > 0 ? (
						<ul className="space-y-2">
							{selected.map((row) => (
								<li
									key={row.key}
									className="flex items-center gap-3 rounded-lg bg-base-100 p-2"
								>
									<div className="h-14 w-14 shrink-0 overflow-hidden rounded bg-base-200">
										{row.thumbnailUrl || row.objectUrl ? (
											<img
												src={row.thumbnailUrl ?? row.objectUrl ?? ""}
												alt=""
												className="h-full w-full object-cover"
											/>
										) : (
											<div className="flex h-full w-full items-center justify-center text-xs font-semibold text-base-content/60">
												{fileLabel(row.file)}
											</div>
										)}
									</div>

									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-medium">
											{row.file.name}
										</p>
										<p className="text-xs text-base-content/70">
											{formatFileSize(row.file.size)}
										</p>
										<div className="mt-1 flex flex-wrap items-center gap-2">
											{row.status === "checking" && (
												<span className="badge badge-ghost badge-sm gap-1">
													<span className="loading loading-spinner loading-xs" />
													Checking
												</span>
											)}
											{row.status === "ready" && (
												<span className="badge badge-success badge-sm">
													Ready
												</span>
											)}
											{row.status === "duplicate" && (
												<span className="badge badge-warning badge-sm">
													Already scanned
												</span>
											)}
											{row.status === "error" && (
												<span className="badge badge-error badge-sm">
													Can&apos;t scan
												</span>
											)}
											{row.status === "resumable" &&
												(row.startOver ? (
													<span className="badge badge-success badge-sm">
														Will scan again
													</span>
												) : (
													<>
														<span className="badge badge-warning badge-sm">
															Unfinished review
														</span>
														<Link
															to={`/upload/review?token=${encodeURIComponent(row.resumable?.token ?? "")}`}
															className="btn btn-xs btn-primary"
														>
															Resume
														</Link>
														<button
															type="button"
															className="btn btn-xs btn-outline"
															disabled={isBusy}
															onClick={() =>
																updateRow(row.key, { startOver: true })
															}
														>
															Start over
														</button>
													</>
												))}
											{row.message && row.status !== "resumable" && (
												<span className="text-xs text-base-content/70">
													{row.message}
												</span>
											)}
										</div>
									</div>

									<button
										type="button"
										className="btn btn-ghost btn-sm btn-circle shrink-0"
										aria-label={`Remove ${row.file.name}`}
										disabled={isBusy}
										onClick={() => removeRow(row.key)}
									>
										✕
									</button>
								</li>
							))}
						</ul>
					) : (
						<p className="text-sm text-base-content/60">
							No files selected yet.
						</p>
					)}
				</div>

				<div className="flex flex-col gap-2">
					<button
						id="scan-receipt"
						type="submit"
						className="btn btn-primary w-full sm:w-auto"
						disabled={isBusy || isChecking || readyCount === 0}
					>
						{phase === "uploading" ? (
							<>
								<span className="loading loading-spinner loading-sm" />
								<span>Uploading receipts...</span>
							</>
						) : isSubmitting || phase === "submitted" ? (
							<>
								<span className="loading loading-spinner loading-sm" />
								<span>Scanning receipts...</span>
							</>
						) : readyCount > 1 ? (
							`Scan ${readyCount} receipts`
						) : (
							"Scan receipt"
						)}
					</button>
					<p className="text-xs text-base-content/60">
						Your files go straight to our secure storage, and the server reads
						them from there. This may take a moment.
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
