import { useCallback, useState } from "react";
import {
	Link,
	redirect,
	useActionData,
	useNavigation,
	useSubmit,
} from "react-router";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import { uploadReceiptPdf } from "~/lib/cloudinary.server";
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

	const pending = getPendingReceipt(token);
	if (!pending) {
		return redirect("/upload?expired=1");
	}

	return {
		user: session.user,
		token,
		filename: pending.filename,
		extracted: pending.extracted,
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

	const pending = getPendingReceipt(token);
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

	try {
		const uploadResult = await uploadReceiptPdf(pending.pdfBuffer, userId);

		if (uploadResult.isDuplicate) {
			deletePendingReceipt(token);
			return redirect("/dashboard?duplicate=1");
		}

		await persistExtractedReceipts([edited], userId);
	} catch {
		return new Response(JSON.stringify({ error: ERROR_MESSAGE }), {
			status: 500,
			headers: { "Content-Type": "application/json" },
		});
	}

	deletePendingReceipt(token);
	return redirect("/dashboard");
}

function toDateInputValue(iso: string): string {
	return iso.slice(0, 10);
}

function fromDateInputValue(value: string): string {
	return value ? `${value}T12:00:00.000Z` : "";
}

export default function UploadReview({ loaderData }: Route.ComponentProps) {
	const { user, token, filename, extracted } =
		loaderData as unknown as ReviewLoaderData;
	const actionData = useActionData();
	const navigation = useNavigation();
	const [form, setForm] = useState<ExtractedReceipt>(extracted);
	const submit = useSubmit();
	const [clientError, setClientError] = useState<string | null>(null);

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
			return { ...prev, receipt: { ...prev.receipt, items } };
		});
	}, []);
	const addItem = useCallback(() => {
		setForm((prev: ExtractedReceipt) => ({
			...prev,
			receipt: {
				...prev.receipt,
				items: [
					...prev.receipt.items,
					{
						rawName: "",
						category: "OTHER",
						subcategory: "Uncategorized",
						productType: "",
						quantity: 1,
						unitPriceCents: 0,
						totalPriceCents: 0,
					},
				],
			},
		}));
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
										value={(form.receipt.totalPaidCents / 100).toFixed(2)}
										onChange={(e) =>
											updateReceipt(
												"totalPaidCents",
												Math.round(parseFloat(e.target.value || "0") * 100),
											)
										}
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
							<div className="overflow-x-auto">
								<table className="table table-zebra">
									<thead>
										<tr>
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
													key={`${index}-${item.rawName}-${item.unitPriceCents}-${item.totalPriceCents}`}
												>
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
															value={(item.unitPriceCents / 100).toFixed(2)}
															onChange={(e) =>
																updateItem(
																	index,
																	"unitPriceCents",
																	Math.round(
																		parseFloat(e.target.value || "0") * 100,
																	),
																)
															}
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
															value={(item.totalPriceCents / 100).toFixed(2)}
															onChange={(e) =>
																updateItem(
																	index,
																	"totalPriceCents",
																	Math.round(
																		parseFloat(e.target.value || "0") * 100,
																	),
																)
															}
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
