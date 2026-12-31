import type { ReactNode } from "react";
import { Link } from "react-router";
import { SheetLink } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { GoLine } from "~/components/line-icons";
import { BottomSheet } from "~/components/ui/bottom-sheet";
import type { Sheet, SheetRow } from "~/lib/insights/types";

/** What is behind a card or a row of the receipt, down to the receipts. */
export function InsightSheet({
	id,
	sheet,
	onClose,
	onBack,
}: {
	id: string;
	sheet: Sheet;
	onClose: () => void;
	onBack?: () => void;
}) {
	return (
		<BottomSheet
			view={id}
			title={sheet.title}
			note={sheet.note}
			onClose={onClose}
			onBack={onBack}
		>
			{sheet.groups.map(({ title, value, rows }, group) => (
				<section key={title ?? group}>
					{title && (
						<h3 className="flex items-center justify-between gap-3 pt-4 pb-1 font-semibold text-ink text-sm">
							{title}
							<span className="printed">{value}</span>
						</h3>
					)}
					<ul className="divide-y divide-quiet">
						{rows.map((row, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: one day can have two rows that read the same, and the list never reorders
							<li key={index}>
								<Row row={row} />
							</li>
						))}
					</ul>
				</section>
			))}
			{id === "price" && (
				<Link
					to="/prices"
					className="btn btn-block focus-ring mt-5 h-12 rounded-key border-rule bg-transparent text-base text-ink"
				>
					See all prices
				</Link>
			)}
		</BottomSheet>
	);
}

const ROW = "flex min-h-14 w-full items-center gap-3 py-1 text-left";
const ROW_LINK = `press-ink rounded-field ${ROW}`;

function Row({ row }: { row: SheetRow }) {
	const { receiptId, period, sheet } = row;
	const content = <RowContent row={row} />;
	const more = <GoLine className="-ml-1 size-3 shrink-0 opacity-55" />;
	const inside: ReactNode = (
		<>
			{content}
			{more}
		</>
	);
	if (receiptId !== undefined) {
		return (
			<Link to={`/receipts/${receiptId}`} className={ROW_LINK}>
				{inside}
			</Link>
		);
	}
	if (period !== undefined) {
		return (
			<Link to={`?period=${period}`} replace className={ROW_LINK}>
				{inside}
			</Link>
		);
	}
	if (sheet !== undefined) {
		return (
			<SheetLink sheet={sheet} className={ROW_LINK}>
				{inside}
			</SheetLink>
		);
	}
	return <div className={ROW}>{content}</div>;
}

function RowContent({ row }: { row: SheetRow }) {
	return (
		<>
			{row.picture && (
				<FoodPicture name={row.picture} className="size-8 shrink-0" />
			)}
			{row.color && (
				<span
					className="mx-1 size-3 shrink-0 rounded-sm"
					style={{ background: row.color }}
				/>
			)}
			<span className="min-w-0 flex-1 font-medium text-ink">
				{row.name}
				{row.detail && (
					<span className="wrap-anywhere block font-normal text-base-content text-sm">
						{row.detail}
					</span>
				)}
			</span>
			<span className="printed text-ink">{row.value}</span>
		</>
	);
}
