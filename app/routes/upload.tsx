import { Buffer } from "node:buffer";
import { type ChangeEvent, useRef, useState } from "react";
import {
	Link,
	redirect,
	useActionData,
	useNavigation,
	useSubmit,
} from "react-router";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import {
	deleteReceiptPdf,
	receiptPublicId,
	uploadReceiptPdf,
} from "~/lib/cloudinary.server";
import {
	type ExtractedReceipt,
	extractReceiptFromPdf,
} from "~/lib/openai.server";
import {
	findPendingReceiptByPublicId,
	setPendingReceipt,
} from "~/lib/pending-receipt.server";

import type { Route } from "./+types/upload";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}
	const url = new URL(request.url);
	const expired = url.searchParams.get("expired") === "1";
	return { user: session.user, expired };
}

export async function action({ request }: Route.ActionArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}

	const formData = await request.formData();
	const entries = formData.getAll("files");
	const files = entries.filter((entry): entry is File => entry instanceof File);

	if (files.length === 0) {
		return new Response(
			JSON.stringify({ error: "Please upload a PDF file." }),
			{ status: 400, headers: { "Content-Type": "application/json" } },
		);
	}

	if (files.length > 1) {
		return new Response(
			JSON.stringify({
				error:
					"Only one PDF can be uploaded at a time. Please select a single file.",
			}),
			{ status: 400, headers: { "Content-Type": "application/json" } },
		);
	}

	const file = files[0];
	const isPdfMime = file.type === "application/pdf";
	const hasPdfExtension = file.name.toLowerCase().endsWith(".pdf");

	if (!isPdfMime && !hasPdfExtension) {
		return new Response(
			JSON.stringify({ error: "Only PDF files are allowed." }),
			{ status: 400, headers: { "Content-Type": "application/json" } },
		);
	}

	if (file.size > MAX_FILE_SIZE_BYTES) {
		return new Response(
			JSON.stringify({
				error: "File is too large. Please keep it under 10 MB.",
			}),
			{ status: 400, headers: { "Content-Type": "application/json" } },
		);
	}

	const arrayBuffer = await file.arrayBuffer();
	const pdfPayload = {
		filename: file.name,
		data: Buffer.from(arrayBuffer),
	};

	const userId = session.user.id;

	// A review that was started for this exact file and abandoned is resumed
	// rather than extracted again: its PDF is already in Cloudinary, so the
	// second upload would otherwise be reported as a duplicate of itself.
	const publicId = receiptPublicId(pdfPayload.data, userId);
	const resumable = await findPendingReceiptByPublicId(userId, publicId);
	if (resumable) {
		return redirect(`/upload/review?token=${encodeURIComponent(resumable.id)}`);
	}

	let extractedReceipts: ExtractedReceipt[];
	try {
		extractedReceipts = await extractReceiptFromPdf([pdfPayload], userId);
	} catch (err) {
		const message =
			err instanceof Error ? err.message : "Receipt extraction failed.";
		return new Response(JSON.stringify({ error: message }), {
			status: 500,
			headers: { "Content-Type": "application/json" },
		});
	}

	// Store the PDF and the extraction before handing off to the review page.
	// The review used to read both from a module-level Map, which only works
	// when the same lambda serves both requests — it usually does not.
	let token: string;
	try {
		const uploadResult = await uploadReceiptPdf(pdfPayload.data, userId);
		if (uploadResult.isDuplicate) {
			return new Response(JSON.stringify({ error: DUPLICATE_MESSAGE }), {
				status: 409,
				headers: { "Content-Type": "application/json" },
			});
		}

		try {
			token = await setPendingReceipt({
				userId,
				filename: pdfPayload.filename,
				cloudinaryPublicId: uploadResult.publicId,
				extracted: extractedReceipts[0],
			});
		} catch (err) {
			// Without the row nothing will ever reference this blob, and leaving
			// it behind would make the next upload of the same file a duplicate
			// of a receipt that was never saved.
			await deleteReceiptPdf(uploadResult.publicId).catch(() => {});
			throw err;
		}
	} catch {
		return new Response(
			JSON.stringify({
				error: "Could not store your receipt. Please try again.",
			}),
			{ status: 500, headers: { "Content-Type": "application/json" } },
		);
	}

	return redirect(`/upload/review?token=${encodeURIComponent(token)}`);
}

const DUPLICATE_MESSAGE =
	"This receipt was already uploaded. Please upload a different file.";

export default function Upload({ loaderData }: Route.ComponentProps) {
	const actionData = useActionData();
	const { user, expired } = loaderData;
	const [isDragging, setIsDragging] = useState(false);
	const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
	const [isChecking, setIsChecking] = useState(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const navigation = useNavigation();
	const submit = useSubmit();
	const isSubmitting = navigation.state === "submitting";

	const serverError = (actionData as { error?: string } | undefined)?.error;

	function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
		const files = Array.from(e.currentTarget.files ?? []);
		if (files.length === 0) {
			setSelectedFiles([]);
			return;
		}

		// Only one file allowed; take the first if user selected multiple (e.g. via drag)
		const file = files[0];
		const isPdf =
			file.type === "application/pdf" ||
			file.name.toLowerCase().endsWith(".pdf");

		if (!isPdf) {
			setClientError("Only PDF files are allowed.");
			e.currentTarget.value = "";
			setSelectedFiles([]);
			return;
		}

		setClientError(null);
		setSelectedFiles([file]);
	}

	async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setClientError(null);
		if (selectedFiles.length === 0) {
			setClientError("Please upload a PDF file.");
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
			const data = (await res.json()) as {
				duplicate?: boolean;
				error?: string;
			};
			if (data.duplicate === true) {
				setClientError(DUPLICATE_MESSAGE);
				return;
			}
			if (data.error && !res.ok) {
				setClientError(data.error);
				return;
			}
		} catch {
			setClientError("Could not check receipt. Please try again.");
			return;
		} finally {
			setIsChecking(false);
		}
		const submitFormData = new FormData();
		submitFormData.append("files", file);
		submit(submitFormData, { method: "post", encType: "multipart/form-data" });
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

	async function handleSignOut() {
		await authClient.signOut({
			fetchOptions: {
				onSuccess: () => {
					window.location.href = "/";
				},
			},
		});
	}

	return (
		<div className="min-h-screen p-4">
			<nav className="navbar bg-base-200 rounded-lg mb-6">
				<div className="flex-1">
					<Link to="/" className="btn btn-ghost text-xl">
						Receipts Scanner
					</Link>
				</div>
				<div className="flex-none gap-2">
					<span className="text-sm text-base-content/70">
						{user?.name ?? user?.email}
					</span>
					<button
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={handleSignOut}
					>
						Sign out
					</button>
				</div>
			</nav>

			<main className="container mx-auto">
				<h1 className="text-2xl font-bold mb-4">Upload receipts</h1>
				<p className="mb-6 text-base-content/70">
					Upload one receipt PDF to have its contents automatically extracted
					and categorized.
				</p>

				{expired && (
					<div className="alert alert-warning mb-6">
						<span>
							Your review session expired. Please upload your receipt again.
						</span>
					</div>
				)}

				<div className="alert alert-info mb-6">
					<span>
						Only one PDF can be uploaded at a time. To process another receipt,
						upload it after this one is done.
					</span>
				</div>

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
							name="files"
							accept="application/pdf"
							className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
							onChange={handleFilesSelected}
						/>

						<div className="pointer-events-none flex flex-col items-center gap-3">
							<div className="flex h-12 w-12 items-center justify-center rounded-full bg-base-100 shadow">
								<span className="text-2xl">📄</span>
							</div>
							<div>
								<p className="text-lg font-semibold">
									Drag and drop one receipt PDF
								</p>
								<p className="text-sm text-base-content/70">
									Or click to browse and select a single file
								</p>
							</div>
							<p className="text-xs text-base-content/60">
								Only PDF files are supported. One file at a time.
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
								isChecking || isSubmitting || selectedFiles.length === 0
							}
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
							Your PDF is processed securely on the server. This may take a
							moment depending on file size.
						</p>
					</div>
				</form>
			</main>
		</div>
	);
}
