import { useCallback, useEffect, useRef, useState } from "react";
import {
	Link,
	redirect,
	useActionData,
	useNavigation,
	useSubmit,
} from "react-router";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	deletePendingReceipt,
	getPendingReceipt,
} from "~/lib/pending-receipt.server";
import {
	CATEGORY_IDS,
	type CategoryId,
	getSubcategoriesForCategory,
} from "~/lib/receipt-taxonomy";
import { persistExtractedReceipts } from "~/lib/receipts.server";

import type { Route } from "./+types/upload.review";

const ERROR_MESSAGE =
	"Something went wrong. Nothing was saved. Please try again.";

/** Loader data when the page is shown (loader did not redirect). */
type ReviewLoaderData = {
	user: { id: string; name: string | null; email: string };
	token: string;
	filename: string;
	extracted: ExtractedReceipt;
	/** Unix timestamp (ms) when the review session expires */
	expiresAt: number;
};

export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}

	const url = new URL(request.url);
	const token = url.searchParams.get("token");
	if (!token) {
		return redirect("/upload?expired=1");
	}

	const pending = await getPendingReceipt(token, session.user.id);
	if (!pending) {
		return redirect("/upload?expired=1");
	}

	return {
		user: session.user,
		token,
		filename: pending.filename,
		extracted: pending.extracted,
		expiresAt: pending.expiresAt.getTime(),
	};
}

export async function action({ request }: Route.ActionArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}

	if (request.method !== "POST") {
		return new Response(JSON.stringify({ error: ERROR_MESSAGE }), {
			status: 405,
			headers: { "Content-Type": "application/json" },
		});
	}

	const formData = await request.formData();
	const token = formData.get("token");
	const payloadStr = formData.get("payload");

	if (typeof token !== "string" || typeof payloadStr !== "string") {
		return new Response(JSON.stringify({ error: ERROR_MESSAGE }), {
			status: 400,
			headers: { "Content-Type": "application/json" },
		});
	}

	const pending = await getPendingReceipt(token, session.user.id);
	if (!pending) {
		return redirect("/upload?expired=1");
	}

	let edited: ExtractedReceipt;
	try {
		edited = JSON.parse(payloadStr) as ExtractedReceipt;
	} catch {
		return new Response(JSON.stringify({ error: ERROR_MESSAGE }), {
			status: 400,
			headers: { "Content-Type": "application/json" },
		});
	}

	if (
		!edited?.store?.name?.trim() ||
		!Array.isArray(edited?.receipt?.items) ||
		edited.receipt.items.length === 0
	) {
		return new Response(JSON.stringify({ error: ERROR_MESSAGE }), {
			status: 400,
			headers: { "Content-Type": "application/json" },
		});
	}

	const userId = session.user.id;

	// The PDF is already in Cloudinary — it was stored, and checked against the
	// user's existing receipts, before this review page was ever rendered. All
	// that is left is to persist the edited extraction.
	try {
		await persistExtractedReceipts([edited], userId);
	} catch {
		return new Response(JSON.stringify({ error: ERROR_MESSAGE }), {
			status: 500,
			headers: { "Content-Type": "application/json" },
		});
	}

	// Ends the review only: the stored PDF stays, and is what makes a later
	// upload of the same file a duplicate.
	await deletePendingReceipt(token, userId);
	return redirect("/dashboard");
}

function toDateInputValue(iso: string): string {
	return iso.slice(0, 10);
}

function fromDateInputValue(value: string): string {
	return value ? `${value}T12:00:00.000Z` : "";
}

function formatTimeRemaining(expiresAt: number): string {
	const remaining = Math.max(0, expiresAt - Date.now());
	const totalMinutes = Math.ceil(remaining / 60_000);
	if (totalMinutes <= 0) return "less than a minute";
	if (totalMinutes === 1) return "1 minute";
	return `${totalMinutes} minutes`;
}

export default function UploadReview({ loaderData }: Route.ComponentProps) {
	const { user, token, filename, extracted, expiresAt } =
		loaderData as unknown as ReviewLoaderData;
	const [timeRemaining, setTimeRemaining] = useState(() =>
		formatTimeRemaining(expiresAt),
	);
	const actionData = useActionData();

	useEffect(() => {
		const update = () => setTimeRemaining(formatTimeRemaining(expiresAt));
		update();
		const interval = setInterval(update, 60_000); // Update every minute
		return () => clearInterval(interval);
	}, [expiresAt]);
	const navigation = useNavigation();
	const [form, setForm] = useState<ExtractedReceipt>(extracted);
	const submit = useSubmit();
	const [clientError, setClientError] = useState<string | null>(null);
	// Local state for number inputs to allow partial input
	const [totalPaidInput, setTotalPaidInput] = useState<string>(
		(extracted.receipt.totalPaidCents / 100).toFixed(2),
	);
	const [itemInputs, setItemInputs] = useState<
		Map<number, { unit: string; total: string }>
	>(
		new Map(
			extracted.receipt.items.map((item, idx) => [
				idx,
				{
					unit: (item.unitPriceCents / 100).toFixed(2),
					total: (item.totalPriceCents / 100).toFixed(2),
				},
			]),
		),
	);
	// Track unique IDs for items to use as stable keys
	const itemIdCounter = useRef(extracted.receipt.items.length);
	const itemIdMap = useRef<Map<number, number>>(
		new Map(extracted.receipt.items.map((_, idx) => [idx, idx])),
	);
	// Drag and drop state
	const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
	const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

	const isSaving = navigation.state === "submitting";

	const serverError = (actionData as { error?: string } | undefined)?.error;

	type ReceiptItem = ExtractedReceipt["receipt"]["items"][number];

	const updateStore = useCallback(
		(field: "name" | "address", value: string) => {
			setForm((prev: ExtractedReceipt) => ({
				...prev,
				store: {
					...prev.store,
					[field]: field === "address" ? value || null : value,
				},
			}));
		},
		[],
	);
	const updateReceipt = useCallback(
		(field: "transactionDate" | "totalPaidCents", value: string | number) => {
			setForm((prev: ExtractedReceipt) => ({
				...prev,
				receipt: {
					...prev.receipt,
					[field]: field === "totalPaidCents" ? Number(value) : value,
				},
			}));
		},
		[],
	);
	const updateItem = useCallback(
		(index: number, field: keyof ReceiptItem, value: string | number) => {
			setForm((prev: ExtractedReceipt) => {
				const items = [...prev.receipt.items];
				items[index] = { ...items[index], [field]: value };
				return { ...prev, receipt: { ...prev.receipt, items } };
			});
		},
		[],
	);
	const removeItem = useCallback((index: number) => {
		setForm((prev: ExtractedReceipt) => {
			const items = prev.receipt.items.filter(
				(_: ReceiptItem, i: number) => i !== index,
			);
			// Update itemIdMap - remove the deleted item and reindex
			const oldIdMap = new Map(itemIdMap.current);
			oldIdMap.delete(index);
			// Rebuild map with new indices
			const newIdMap = new Map<number, number>();
			let newIdx = 0;
			for (let i = 0; i < prev.receipt.items.length; i++) {
				if (i !== index && oldIdMap.has(i)) {
					const id = oldIdMap.get(i);
					if (id !== undefined) {
						newIdMap.set(newIdx, id);
						newIdx++;
					}
				}
			}
			itemIdMap.current = newIdMap;
			// Rebuild itemInputs based on new items array
			setItemInputs(
				new Map(
					items.map((item, idx) => [
						idx,
						{
							unit: (item.unitPriceCents / 100).toFixed(2),
							total: (item.totalPriceCents / 100).toFixed(2),
						},
					]),
				),
			);
			return { ...prev, receipt: { ...prev.receipt, items } };
		});
	}, []);
	const addItem = useCallback(() => {
		const newId = itemIdCounter.current++;
		setForm((prev: ExtractedReceipt) => {
			const newIndex = prev.receipt.items.length;
			itemIdMap.current.set(newIndex, newId);
			const newItem: ReceiptItem = {
				rawName: "",
				category: "OTHER",
				subcategory: "Uncategorized",
				productType: "",
				quantity: 1,
				unitPriceCents: 0,
				totalPriceCents: 0,
			};
			const newItems = [...prev.receipt.items, newItem];
			// Rebuild itemInputs based on new items array
			setItemInputs(
				new Map(
					newItems.map((item, idx) => [
						idx,
						{
							unit: (item.unitPriceCents / 100).toFixed(2),
							total: (item.totalPriceCents / 100).toFixed(2),
						},
					]),
				),
			);
			return {
				...prev,
				receipt: {
					...prev.receipt,
					items: newItems,
				},
			};
		});
	}, []);

	const reorderItems = useCallback((fromIndex: number, toIndex: number) => {
		if (fromIndex === toIndex) return;

		setForm((prev: ExtractedReceipt) => {
			const items = [...prev.receipt.items];
			const [movedItem] = items.splice(fromIndex, 1);
			items.splice(toIndex, 0, movedItem);

			// Rebuild itemIdMap: get IDs in current order, reorder them the same way
			const oldIdMap = itemIdMap.current;
			const ids = Array.from(
				{ length: prev.receipt.items.length },
				(_, i) => oldIdMap.get(i) ?? i,
			);
			const [movedId] = ids.splice(fromIndex, 1);
			ids.splice(toIndex, 0, movedId);

			// Rebuild the map with new order
			const newIdMap = new Map<number, number>();
			ids.forEach((id, idx) => {
				newIdMap.set(idx, id);
			});
			itemIdMap.current = newIdMap;

			// Rebuild itemInputs based on new items array
			setItemInputs(
				new Map(
					items.map((item, idx) => [
						idx,
						{
							unit: (item.unitPriceCents / 100).toFixed(2),
							total: (item.totalPriceCents / 100).toFixed(2),
						},
					]),
				),
			);

			return { ...prev, receipt: { ...prev.receipt, items } };
		});
	}, []);

	const handleDragStart = useCallback((index: number) => {
		setDraggedIndex(index);
	}, []);

	const handleDragOver = useCallback(
		(e: React.DragEvent, index: number) => {
			e.preventDefault();
			e.dataTransfer.dropEffect = "move";
			if (draggedIndex !== null && draggedIndex !== index) {
				setDragOverIndex(index);
			}
		},
		[draggedIndex],
	);

	const handleDragLeave = useCallback(() => {
		setDragOverIndex(null);
	}, []);

	const handleDrop = useCallback(
		(e: React.DragEvent, dropIndex: number) => {
			e.preventDefault();
			if (draggedIndex !== null && draggedIndex !== dropIndex) {
				reorderItems(draggedIndex, dropIndex);
			}
			setDraggedIndex(null);
			setDragOverIndex(null);
		},
		[draggedIndex, reorderItems],
	);

	const handleDragEnd = useCallback(() => {
		setDraggedIndex(null);
		setDragOverIndex(null);
	}, []);

	function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setClientError(null);
		if (!form.store.name.trim()) {
			setClientError("Store name is required.");
			return;
		}
		if (form.receipt.items.length === 0) {
			setClientError("At least one item is required.");
			return;
		}
		if (form.receipt.totalPaidCents < 0) {
			setClientError("Total paid must be non-negative.");
			return;
		}
		const fd = new FormData();
		fd.set("token", token);
		fd.set("payload", JSON.stringify(form));
		submit(fd, { method: "post" });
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
						id="sign-out"
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={handleSignOut}
					>
						Sign out
					</button>
				</div>
			</nav>

			<main className="container mx-auto max-w-4xl">
				<h1 className="text-2xl font-bold mb-4">Review receipt</h1>
				<p className="mb-6 text-base-content/70">
					Receipt: <strong>{filename}</strong>
				</p>

				<div className="alert alert-info mb-6">
					<span>
						You have <strong>{timeRemaining}</strong> to complete your review.
						Save your receipt before the session expires.
					</span>
				</div>

				<form onSubmit={handleSubmit} className="space-y-8">
					{(clientError || serverError) && (
						<div className="alert alert-error">
							<span>{clientError ?? serverError}</span>
						</div>
					)}

					<section className="card bg-base-200 shadow">
						<div className="card-body">
							<h2 className="card-title text-lg">Store</h2>
							<div className="grid gap-4 sm:grid-cols-2">
								<div className="form-control">
									<label htmlFor="store-name" className="label">
										<span className="label-text">Store name</span>
									</label>
									<input
										id="store-name"
										type="text"
										className="input input-bordered w-full"
										value={form.store.name}
										onChange={(e) => updateStore("name", e.target.value)}
										required
										aria-required
									/>
								</div>
								<div className="form-control">
									<label htmlFor="store-address" className="label">
										<span className="label-text">Address (optional)</span>
									</label>
									<input
										id="store-address"
										type="text"
										className="input input-bordered w-full"
										value={form.store.address ?? ""}
										onChange={(e) => updateStore("address", e.target.value)}
									/>
								</div>
							</div>
						</div>
					</section>

					<section className="card bg-base-200 shadow">
						<div className="card-body">
							<h2 className="card-title text-lg">Receipt summary</h2>
							<div className="grid gap-4 sm:grid-cols-2">
								<div className="form-control">
									<label htmlFor="transaction-date" className="label">
										<span className="label-text">Transaction date</span>
									</label>
									<input
										id="transaction-date"
										type="date"
										className="input input-bordered w-full"
										value={toDateInputValue(form.receipt.transactionDate)}
										onChange={(e) =>
											updateReceipt(
												"transactionDate",
												fromDateInputValue(e.target.value),
											)
										}
										required
									/>
								</div>
								<div className="form-control">
									<label htmlFor="total-paid" className="label">
										<span className="label-text">Total paid (€)</span>
									</label>
									<input
										id="total-paid"
										type="number"
										min={0}
										step={0.01}
										className="input input-bordered w-full"
										value={totalPaidInput}
										onChange={(e) => {
											const value = e.target.value;
											setTotalPaidInput(value);
											const numValue = parseFloat(value || "0");
											if (!Number.isNaN(numValue)) {
												updateReceipt(
													"totalPaidCents",
													Math.round(numValue * 100),
												);
											}
										}}
										onBlur={(e) => {
											const value = parseFloat(e.target.value || "0");
											const formatted = Number.isNaN(value)
												? "0.00"
												: value.toFixed(2);
											setTotalPaidInput(formatted);
											updateReceipt("totalPaidCents", Math.round(value * 100));
										}}
										required
									/>
								</div>
								<div className="form-control sm:col-span-2">
									<span className="label-text text-base-content/70">
										Currency: {form.receipt.currency}
									</span>
								</div>
							</div>
						</div>
					</section>

					<section className="card bg-base-200 shadow">
						<div className="card-body">
							<div className="flex items-center justify-between mb-4">
								<h2 className="card-title text-lg">Items</h2>
								<button
									id="add-item"
									type="button"
									className="btn btn-sm btn-outline"
									onClick={addItem}
								>
									Add item
								</button>
							</div>
							<div className="overflow-x-auto md:overflow-x-visible">
								<table className="table table-zebra w-full">
									<thead>
										<tr>
											<th className="w-8" aria-label="Drag handle" />
											<th>Product / raw name</th>
											<th>Category</th>
											<th>Subcategory</th>
											<th>Product type</th>
											<th>Qty</th>
											<th>Unit (€)</th>
											<th>Total (€)</th>
											<th aria-label="Remove" />
										</tr>
									</thead>
									<tbody>
										{form.receipt.items.map(
											(item: ReceiptItem, index: number) => (
												<tr
													key={`item-${itemIdMap.current.get(index) ?? index}`}
													draggable
													onDragStart={(e) => {
														// Prevent dragging when clicking on inputs, selects, or buttons
														const target = e.target as HTMLElement;
														if (
															target.tagName === "INPUT" ||
															target.tagName === "SELECT" ||
															target.tagName === "BUTTON" ||
															target.closest("input, select, button")
														) {
															e.preventDefault();
															return;
														}
														handleDragStart(index);
														e.dataTransfer.effectAllowed = "move";
													}}
													onDragOver={(e) => handleDragOver(e, index)}
													onDragLeave={handleDragLeave}
													onDrop={(e) => handleDrop(e, index)}
													onDragEnd={handleDragEnd}
													className={`${
														draggedIndex === index ? "opacity-50" : ""
													} ${
														dragOverIndex === index
															? "border-t-2 border-primary"
															: ""
													}`}
												>
													<td className="w-8 drag-handle cursor-move">
														<svg
															xmlns="http://www.w3.org/2000/svg"
															fill="none"
															viewBox="0 0 24 24"
															strokeWidth={1.5}
															stroke="currentColor"
															className="w-5 h-5 text-base-content/40"
															aria-label="Drag to reorder"
														>
															<title>Drag to reorder</title>
															<path
																strokeLinecap="round"
																strokeLinejoin="round"
																d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
															/>
														</svg>
													</td>
													<td>
														<input
															id={`item-${index}-rawName`}
															type="text"
															className="input input-bordered input-sm w-full min-w-24"
															value={item.rawName}
															onChange={(e) =>
																updateItem(index, "rawName", e.target.value)
															}
															aria-label={`Item ${index + 1} raw name`}
														/>
													</td>
													<td>
														<select
															id={`item-${index}-category`}
															className="select select-bordered select-sm min-w-28"
															value={item.category}
															onChange={(e) =>
																updateItem(index, "category", e.target.value)
															}
															aria-label={`Item ${index + 1} category`}
														>
															{CATEGORY_IDS.map((id) => (
																<option key={id} value={id}>
																	{id}
																</option>
															))}
														</select>
													</td>
													<td>
														<input
															id={`item-${index}-subcategory`}
															type="text"
															className="input input-bordered input-sm w-full min-w-24"
															list={`subcategory-${index}`}
															value={item.subcategory}
															onChange={(e) =>
																updateItem(index, "subcategory", e.target.value)
															}
															aria-label={`Item ${index + 1} subcategory`}
														/>
														<datalist id={`subcategory-${index}`}>
															{getSubcategoriesForCategory(
																item.category as CategoryId,
															).map((s) => (
																<option key={s} value={s} />
															))}
														</datalist>
													</td>
													<td>
														<input
															id={`item-${index}-productType`}
															type="text"
															className="input input-bordered input-sm w-full min-w-20"
															value={item.productType}
															onChange={(e) =>
																updateItem(index, "productType", e.target.value)
															}
															aria-label={`Item ${index + 1} product type`}
														/>
													</td>
													<td>
														<input
															id={`item-${index}-quantity`}
															type="number"
															min={0}
															step={0.001}
															className="input input-bordered input-sm w-20"
															value={item.quantity}
															onChange={(e) =>
																updateItem(
																	index,
																	"quantity",
																	parseFloat(e.target.value || "0"),
																)
															}
															aria-label={`Item ${index + 1} quantity`}
														/>
													</td>
													<td>
														<input
															id={`item-${index}-unitPrice`}
															type="number"
															min={0}
															step={0.01}
															className="input input-bordered input-sm w-20"
															value={itemInputs.get(index)?.unit ?? "0.00"}
															onChange={(e) => {
																const value = e.target.value;
																setItemInputs((prev) => {
																	const next = new Map(prev);
																	const current = next.get(index) || {
																		unit: "0.00",
																		total: "0.00",
																	};
																	next.set(index, { ...current, unit: value });
																	return next;
																});
																const numValue = parseFloat(value || "0");
																if (!Number.isNaN(numValue)) {
																	updateItem(
																		index,
																		"unitPriceCents",
																		Math.round(numValue * 100),
																	);
																}
															}}
															onBlur={(e) => {
																const value = parseFloat(e.target.value || "0");
																const formatted = Number.isNaN(value)
																	? "0.00"
																	: value.toFixed(2);
																setItemInputs((prev) => {
																	const next = new Map(prev);
																	const current = next.get(index) || {
																		unit: "0.00",
																		total: "0.00",
																	};
																	next.set(index, {
																		...current,
																		unit: formatted,
																	});
																	return next;
																});
																updateItem(
																	index,
																	"unitPriceCents",
																	Math.round(value * 100),
																);
															}}
															aria-label={`Item ${index + 1} unit price`}
														/>
													</td>
													<td>
														<input
															id={`item-${index}-totalPrice`}
															type="number"
															min={0}
															step={0.01}
															className="input input-bordered input-sm w-20"
															value={itemInputs.get(index)?.total ?? "0.00"}
															onChange={(e) => {
																const value = e.target.value;
																setItemInputs((prev) => {
																	const next = new Map(prev);
																	const current = next.get(index) || {
																		unit: "0.00",
																		total: "0.00",
																	};
																	next.set(index, { ...current, total: value });
																	return next;
																});
																const numValue = parseFloat(value || "0");
																if (!Number.isNaN(numValue)) {
																	updateItem(
																		index,
																		"totalPriceCents",
																		Math.round(numValue * 100),
																	);
																}
															}}
															onBlur={(e) => {
																const value = parseFloat(e.target.value || "0");
																const formatted = Number.isNaN(value)
																	? "0.00"
																	: value.toFixed(2);
																setItemInputs((prev) => {
																	const next = new Map(prev);
																	const current = next.get(index) || {
																		unit: "0.00",
																		total: "0.00",
																	};
																	next.set(index, {
																		...current,
																		total: formatted,
																	});
																	return next;
																});
																updateItem(
																	index,
																	"totalPriceCents",
																	Math.round(value * 100),
																);
															}}
															aria-label={`Item ${index + 1} total price`}
														/>
													</td>
													<td>
														<button
															id={`item-${index}-remove`}
															type="button"
															className="btn btn-ghost btn-sm btn-square text-error"
															onClick={() => removeItem(index)}
															disabled={form.receipt.items.length <= 1}
															aria-label={`Remove item ${index + 1}`}
														>
															×
														</button>
													</td>
												</tr>
											),
										)}
									</tbody>
								</table>
							</div>
						</div>
					</section>

					<div className="flex flex-wrap gap-4">
						<button
							id="save-receipt"
							type="submit"
							className="btn btn-primary"
							disabled={isSaving}
						>
							{isSaving ? (
								<>
									<span className="loading loading-spinner loading-sm" />
									<span>Saving...</span>
								</>
							) : (
								"Save receipt"
							)}
						</button>
						<Link
							to="/upload"
							className="btn btn-ghost"
							aria-disabled={isSaving}
							onClick={(e) => isSaving && e.preventDefault()}
						>
							Back to upload
						</Link>
					</div>
				</form>
			</main>
		</div>
	);
}
