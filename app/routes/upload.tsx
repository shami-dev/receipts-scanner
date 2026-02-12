import { Buffer } from "node:buffer";
import { type ChangeEvent, useRef, useState } from "react";
import {
	Form,
	Link,
	redirect,
	useActionData,
	useNavigation,
} from "react-router";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import { uploadReceiptPdf } from "~/lib/cloudinary.server";
import {
	type ExtractedReceipt,
	extractReceiptFromPdf,
} from "~/lib/openai.server";
import { persistExtractedReceipts } from "~/lib/receipts.server";

import type { Route } from "./+types/upload";

const MAX_FILES = 10;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}
	return { user: session.user };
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
			JSON.stringify({ error: "Please upload at least one PDF file." }),
			{
				status: 400,
				headers: { "Content-Type": "application/json" },
			},
		);
	}

	if (files.length > MAX_FILES) {
		return new Response(
			JSON.stringify({
				error: `You can upload up to ${MAX_FILES} PDF files at a time.`,
			}),
			{
				status: 400,
				headers: { "Content-Type": "application/json" },
			},
		);
	}

	for (const file of files) {
		const isPdfMime = file.type === "application/pdf";
		const hasPdfExtension = file.name.toLowerCase().endsWith(".pdf");

		if (!isPdfMime && !hasPdfExtension) {
			return new Response(
				JSON.stringify({ error: "Only PDF files are allowed." }),
				{
					status: 400,
					headers: { "Content-Type": "application/json" },
				},
			);
		}

		if (file.size > MAX_FILE_SIZE_BYTES) {
			return new Response(
				JSON.stringify({
					error:
						"One or more files are too large. Please keep each file under 10 MB.",
				}),
				{
					status: 400,
					headers: { "Content-Type": "application/json" },
				},
			);
		}
	}

	const pdfPayloads = await Promise.all(
		files.map(async (file) => {
			const arrayBuffer = await file.arrayBuffer();
			const data = Buffer.from(arrayBuffer);

			return {
				filename: file.name,
				data,
			};
		}),
	);

	const userId = session.user.id;
	const uploadResults = await Promise.all(
		pdfPayloads.map((payload) =>
			uploadReceiptPdf(payload.data, userId).then((result) => ({
				payload,
				...result,
			})),
		),
	);

	const toProcess = uploadResults.filter((r) => !r.isDuplicate);
	const duplicates = uploadResults.filter((r) => r.isDuplicate);
	const duplicateCount = duplicates.length;

	if (toProcess.length === 0) {
		// All files were duplicates
		const duplicateNames = duplicates.map((d) => d.payload.filename).join(",");
		return redirect(
			`/dashboard?all_duplicates=1&files=${encodeURIComponent(duplicateNames)}`,
		);
	}

	const pdfPayloadsToScan = toProcess.map((r) => r.payload);

	let extractedReceipts: ExtractedReceipt[];
	try {
		extractedReceipts = await extractReceiptFromPdf(pdfPayloadsToScan, userId);
	} catch (err) {
		const message =
			err instanceof Error ? err.message : "Receipt extraction failed.";
		return new Response(JSON.stringify({ error: message }), {
			status: 500,
			headers: { "Content-Type": "application/json" },
		});
	}

	try {
		await persistExtractedReceipts(extractedReceipts, userId);
	} catch (err) {
		const message =
			err instanceof Error
				? err.message
				: "Saving extracted receipts to the database failed.";
		return new Response(JSON.stringify({ error: message }), {
			status: 500,
			headers: { "Content-Type": "application/json" },
		});
	}

	if (duplicateCount > 0) {
		const duplicateNames = duplicates.map((d) => d.payload.filename).join(",");
		return redirect(
			`/dashboard?duplicates_skipped=1&files=${encodeURIComponent(duplicateNames)}`,
		);
	}

	return redirect("/dashboard");
}

export default function Upload({ loaderData }: Route.ComponentProps) {
	const actionData = useActionData();
	const { user } = loaderData;
	const [isDragging, setIsDragging] = useState(false);
	const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
	const [clientError, setClientError] = useState<string | null>(null);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const navigation = useNavigation();
	const isSubmitting = navigation.state === "submitting";

	const serverError = (actionData as { error?: string } | undefined)?.error;

	function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
		const files = Array.from(e.currentTarget.files ?? []);
		if (files.length === 0) {
			setSelectedFiles([]);
			return;
		}

		const pdfFiles = files.filter((file) => file.type === "application/pdf");
		const hasNonPdf = files.length !== pdfFiles.length;

		if (hasNonPdf) {
			setClientError(
				"Only PDF files are allowed. Please remove non-PDF files.",
			);
			e.currentTarget.value = "";
			setSelectedFiles([]);
			return;
		}

		setClientError(null);
		setSelectedFiles(pdfFiles);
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
					Upload one or more receipt PDFs to have their contents automatically
					extracted and categorized.
				</p>

				<Form method="post" encType="multipart/form-data" className="space-y-6">
					{(clientError || serverError) && (
						<div className="alert alert-error">
							<span>{clientError ?? serverError}</span>
						</div>
					)}

					<label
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
							ref={fileInputRef}
							type="file"
							name="files"
							accept="application/pdf"
							multiple
							className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
							onChange={handleFilesSelected}
						/>

						<div className="pointer-events-none flex flex-col items-center gap-3">
							<div className="flex h-12 w-12 items-center justify-center rounded-full bg-base-100 shadow">
								<span className="text-2xl">📄</span>
							</div>
							<div>
								<p className="text-lg font-semibold">
									Drag and drop your receipt PDFs
								</p>
								<p className="text-sm text-base-content/70">
									Or click to browse files on your computer
								</p>
							</div>
							<p className="text-xs text-base-content/60">
								Only PDF files are supported. You can select multiple receipts
								at once.
							</p>
						</div>
					</label>

					<div className="rounded-lg bg-base-200 p-4">
						<h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-base-content/70">
							Selected files
						</h2>
						{selectedFiles.length > 0 ? (
							<ul className="space-y-1 text-sm">
								{selectedFiles.map((file) => (
									<li
										key={file.name + file.size + file.lastModified}
										className="flex items-center justify-between"
									>
										<span className="truncate">{file.name}</span>
										<span className="text-base-content/70">
											{formatFileSize(file.size)}
										</span>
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
							type="submit"
							className="btn btn-primary w-full sm:w-auto"
							disabled={isSubmitting || selectedFiles.length === 0}
						>
							{isSubmitting ? (
								<>
									<span className="loading loading-spinner loading-sm" />
									<span>Scanning receipts...</span>
								</>
							) : (
								"Scan receipts"
							)}
						</button>
						<p className="text-xs text-base-content/60">
							Your PDFs are processed securely on the server. This may take a
							few moments depending on file size.
						</p>
					</div>
				</Form>
			</main>
		</div>
	);
}
