import type { ExtractedReceipt } from "~/lib/openai.server";
import { fromDateInputValue, toDateInputValue } from "~/lib/receipt-draft";

interface ReceiptHeaderFieldsProps {
	store: ExtractedReceipt["store"];
	/** ISO 8601 string; the date input sees only its `YYYY-MM-DD` prefix. */
	transactionDate: string;
	currency: string;
	/** Raw text of the total field, which may not parse mid-typing. */
	totalPaidInput: string;
	onStoreChange: (field: "name" | "address", value: string) => void;
	onTransactionDateChange: (isoDate: string) => void;
	onTotalPaidChange: (value: string) => void;
	onTotalPaidBlur: () => void;
}

/** The store and receipt-summary cards above the item table. */
export function ReceiptHeaderFields({
	store,
	transactionDate,
	currency,
	totalPaidInput,
	onStoreChange,
	onTransactionDateChange,
	onTotalPaidChange,
	onTotalPaidBlur,
}: ReceiptHeaderFieldsProps) {
	return (
		<>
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
								value={store.name}
								onChange={(e) => onStoreChange("name", e.target.value)}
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
								value={store.address ?? ""}
								onChange={(e) => onStoreChange("address", e.target.value)}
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
								value={toDateInputValue(transactionDate)}
								onChange={(e) =>
									onTransactionDateChange(fromDateInputValue(e.target.value))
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
								onChange={(e) => onTotalPaidChange(e.target.value)}
								onBlur={onTotalPaidBlur}
								required
							/>
						</div>
						<div className="form-control sm:col-span-2">
							<span className="label-text text-base-content/70">
								Currency: {currency}
							</span>
						</div>
					</div>
				</div>
			</section>
		</>
	);
}
