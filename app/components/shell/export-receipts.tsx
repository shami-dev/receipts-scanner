import { useCallback, useEffect, useId, useState } from "react";
import csvPicture from "~/assets/pictures/file-csv.svg";
import excelPicture from "~/assets/pictures/file-excel.svg";
import jsonPicture from "~/assets/pictures/file-json.svg";
import { CheckLine, DownLine, ExportLine } from "~/components/line-icons";
import {
	PAPER_BUTTON_PRIMARY,
	PAPER_CHOICE,
	PAPER_CHOICES,
	PaperError,
	PaperHeading,
	PaperRule,
} from "~/components/shell/paper";
import type { MenuView } from "~/lib/app-menu";
import { FILE_KINDS, type FileKind, makeExportFile } from "~/lib/export/file";
import { handOver } from "~/lib/export/hand-over";
import {
	exportMonths,
	isInSpan,
	monthLabel,
	SPAN_NAMES,
	type Span,
	type SpanName,
	spanOf,
	withFrom,
	withTo,
} from "~/lib/export/months";
import { readExport } from "~/lib/export/read-export";
import type { ExportData } from "~/lib/export/types";
import { describeCount } from "~/lib/format";

const KINDS: Record<
	FileKind,
	{ name: string; use: string; picture: string; inFile: string }
> = {
	csv: {
		name: "CSV",
		use: "AI apps",
		picture: csvPicture,
		inFile: "One row per item, with store, date, size and price.",
	},
	xlsx: {
		name: "Excel",
		use: "Tables",
		picture: excelPicture,
		inFile: "One sheet with every item and one with every receipt.",
	},
	json: {
		name: "JSON",
		use: "AI, code",
		picture: jsonPicture,
		inFile: "One entry per receipt, with its items, sizes and prices.",
	},
};

/** How long "Exported" stays before the button offers it again. */
const DONE_MS = 2000;

/** The receipts of whole months as a file. All of them come at once, when it opens. */
export function ExportReceipts({
	onShow,
}: {
	onShow: (view: MenuView) => void;
}) {
	const [data, setData] = useState<ExportData | null>(null);
	const [hasFailed, setHasFailed] = useState(false);

	const load = useCallback(async () => {
		setHasFailed(false);
		const read = await readExport();
		setData(read);
		setHasFailed(read === null);
	}, []);
	useEffect(() => {
		void load();
	}, [load]);

	return (
		<>
			<PaperHeading onBack={() => onShow("me")}>Export receipts</PaperHeading>
			{hasFailed ? (
				<div className="flex flex-col gap-3 px-2">
					<PaperError>Couldn&apos;t load your receipts</PaperError>
					<button
						type="button"
						className={`btn ${PAPER_BUTTON_PRIMARY}`}
						onClick={load}
					>
						Try again
					</button>
				</div>
			) : data?.receipts.length === 0 ? (
				<div className="flex flex-col gap-3 px-2">
					<p className="text-pretty">
						Nothing to export yet. Once you&apos;ve saved a receipt, you can
						take it with you from here.
					</p>
					<button
						type="button"
						className={`btn ${PAPER_BUTTON_PRIMARY}`}
						onClick={() => onShow("add")}
					>
						Add receipts
					</button>
				</div>
			) : (
				<ExportForm key={data ? "loaded" : "loading"} data={data} />
			)}
		</>
	);
}

/** While the receipts load it is there already, for the paper to keep its length. */
export function ExportForm({ data }: { data: ExportData | null }) {
	const id = useId();
	const months = data ? exportMonths(data) : [];
	const thisMonth = data?.thisMonth ?? "";
	const [spanName, setSpanName] = useState<SpanName | null>("All");
	const [span, setSpan] = useState<Span>(() =>
		spanOf("All", months, thisMonth),
	);
	const [kind, setKind] = useState<FileKind>("csv");
	const [isDone, setIsDone] = useState(false);

	useEffect(() => {
		if (!isDone) return;
		const timer = window.setTimeout(() => setIsDone(false), DONE_MS);
		return () => window.clearTimeout(timer);
	}, [isDone]);

	const inSpan = (month: string) => isInSpan(month, span);
	const count = months
		.filter(({ key }) => inSpan(key))
		.reduce((total, month) => total + month.count, 0);
	const most = Math.max(...months.map((month) => month.count));

	function change(next: Span, name: SpanName | null = null) {
		setSpan(next);
		setSpanName(name);
		setIsDone(false);
	}

	async function exportIt() {
		if (!data) return;
		const isOut = await handOver(makeExportFile(data.receipts, span, kind));
		if (isOut) setIsDone(true);
	}

	return (
		<>
			<div className="px-2">
				<p id={`${id}-span`} className="mb-2">
					Which months
				</p>
				<fieldset aria-labelledby={`${id}-span`} className={PAPER_CHOICES}>
					{SPAN_NAMES.map((name) => (
						<button
							key={name}
							type="button"
							aria-pressed={name === spanName}
							disabled={!data}
							className={`h-12 cursor-pointer ${PAPER_CHOICE}`}
							onClick={() => change(spanOf(name, months, thisMonth), name)}
						>
							{name}
						</button>
					))}
				</fieldset>
				{/* One bar per month, as tall as it has receipts; the chosen ones dark. */}
				<div
					aria-hidden
					className={`mt-3 flex h-10 items-end border-ink border-b-2 ${months.length > 24 ? "gap-px" : "gap-[3px]"}`}
				>
					{months.map((month) => (
						<span
							key={month.key}
							className={`min-w-0 flex-1 rounded-t-[2px] transition-colors motion-reduce:transition-none ${inSpan(month.key) ? "bg-ink" : "bg-quiet"}`}
							style={{
								height: month.count
									? `${Math.max(10, (month.count / most) * 100)}%`
									: "2px",
							}}
						/>
					))}
				</div>
				<div className="mt-2 grid grid-cols-2 gap-2">
					<MonthField
						id={`${id}-from`}
						label="From"
						value={span.from}
						months={months}
						onChange={(from) => change(withFrom(span, from))}
					/>
					<MonthField
						id={`${id}-to`}
						label="To"
						value={span.to}
						months={months}
						onChange={(to) => change(withTo(span, to))}
					/>
				</div>
			</div>
			<PaperRule />
			<div className="px-2">
				<p id={`${id}-kind`} className="mb-2">
					File
				</p>
				<fieldset aria-labelledby={`${id}-kind`} className={PAPER_CHOICES}>
					{FILE_KINDS.map((each) => (
						<button
							key={each}
							type="button"
							aria-pressed={each === kind}
							disabled={!data}
							className={`h-26 cursor-pointer ${PAPER_CHOICE}`}
							onClick={() => {
								setKind(each);
								setIsDone(false);
							}}
						>
							<img src={KINDS[each].picture} alt="" className="mb-1 size-12" />
							{KINDS[each].name}
							<small className="font-normal text-sm leading-4">
								{KINDS[each].use}
							</small>
						</button>
					))}
				</fieldset>
				<button
					type="button"
					className={`btn mt-3 ${PAPER_BUTTON_PRIMARY}`}
					disabled={count === 0}
					onClick={exportIt}
				>
					{isDone ? (
						<CheckLine className="size-6" />
					) : (
						count > 0 && <ExportLine className="size-6" strokeWidth={2.1} />
					)}
					<span aria-live="polite">
						{!data
							? "Loading your receipts…"
							: isDone
								? "Exported"
								: count > 0
									? `Export ${describeCount(count, "receipt")}`
									: `No receipts in ${span.from === span.to ? "this month" : "these months"}`}
					</span>
				</button>
				<p className="mt-2 text-pretty">
					{KINDS[kind].inFile}{" "}
					{leftOut(data?.waiting ?? 0, data?.copies.filter(inSpan).length ?? 0)}
				</p>
			</div>
		</>
	);
}

/** "Photos, your name and 4 receipts in To review stay out." */
function leftOut(waiting: number, copies: number): string {
	const parts = ["Photos", "your name"];
	if (waiting > 0) {
		parts.push(`${describeCount(waiting, "receipt")} in To review`);
	}
	if (copies === 1) parts.push("1 copy of a receipt");
	if (copies > 1) parts.push(`${copies} copies of receipts`);
	return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)} stay out.`;
}

function MonthField({
	id,
	label,
	value,
	months,
	onChange,
}: {
	id: string;
	label: string;
	value: string;
	months: readonly { key: string }[];
	onChange: (month: string) => void;
}) {
	return (
		<div className="relative">
			<label
				htmlFor={id}
				className="pointer-events-none absolute top-1 left-3 text-sm"
			>
				{label}
			</label>
			<select
				id={id}
				value={value}
				disabled={months.length === 0}
				onChange={(event) => onChange(event.target.value)}
				className="focus-ring h-14 w-full cursor-pointer appearance-none rounded-key border border-rule bg-transparent pt-5 pr-7 pl-3 font-mono font-semibold text-base text-ink tracking-tight"
			>
				{months.map(({ key }) => (
					<option key={key} value={key} className="bg-paper text-ink">
						{monthLabel(key)}
					</option>
				))}
			</select>
			<DownLine className="pointer-events-none absolute top-5 right-2 size-4 opacity-70" />
		</div>
	);
}
