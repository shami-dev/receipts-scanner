import { type ReactNode, useState } from "react";
import type { Photo } from "~/lib/upload-queue";

/** A picked photo, or a drawing of one where the browser can't show it. */
export function PhotoSnap({ photo: { url, isPdf } }: { photo: Photo }) {
	// A HEIC photo opens in Safari only, and a PDF nowhere.
	const [isBroken, setIsBroken] = useState(false);
	if (!url || isBroken) return <BlankSnap isPdf={isPdf} />;
	return (
		<span className="snap">
			<img
				src={url}
				alt=""
				decoding="async"
				onError={() => setIsBroken(true)}
			/>
		</span>
	);
}

function BlankSnap({ isPdf }: { isPdf: boolean }) {
	return (
		<Paper isPdf={isPdf}>
			{WIDTHS.map((width, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: lines of a drawing
				<i key={index} style={{ width }} />
			))}
		</Paper>
	);
}

const WIDTHS = ["64%", "44%", "100%", "88%", "96%", "78%", "92%", "60%"];

/** Printed on a made-up receipt: what, and for how much. */
type Print = { store: string; date: string; items: [string, string][] };

/** The made-up receipts of the page before anything is picked. */
export function DrawnSnap({ print }: { print: keyof typeof PRINTS }) {
	const { store, date, items, total } = PRINTS[print];
	return (
		<Paper isPdf={print === "pdf"}>
			<b>{store}</b>
			<span className="snap-date">{date}</span>
			<hr />
			{items.map(([name, price]) => (
				<span key={name} className="snap-item">
					<span>{name}</span>
					<span>{price}</span>
				</span>
			))}
			<hr />
			<span className="snap-item snap-total">
				<span>TOTAL</span>
				<span>{total}</span>
			</span>
		</Paper>
	);
}

function Paper({ isPdf, children }: { isPdf: boolean; children: ReactNode }) {
	return (
		<span className="snap" data-pdf={isPdf || undefined}>
			<span className="snap-paper">{children}</span>
			{isPdf && <span className="snap-badge">PDF</span>}
		</span>
	);
}

const PRINTS = {
	long: {
		store: "LARKMOOR MARKET",
		date: "20/12/2026",
		items: [
			["1 BANANAS KG", "0,74"],
			["1 APPLES RED", "1,82"],
			["1 CHERRY TOMATO", "1,45"],
			["1 CUCUMBER", "0,88"],
			["1 CARROTS 500G", "0,90"],
			["2 AVOCADO", "2,10"],
			["1 EGGS 12 L", "3,20"],
			["1 FETA 200G", "2,45"],
			["1 GOUDA SLICES", "2,15"],
		],
		total: "15,69",
	},
	bakery: {
		store: "QUILLMERE BAKERY",
		date: "27/12/2026",
		items: [
			["1 RYE BREAD", "3,20"],
			["2 CROISSANT", "2,80"],
			["1 ORANGE JUICE", "2,50"],
		],
		total: "8,50",
	},
	pdf: {
		store: "LARKMOOR MARKET",
		date: "23/12/2026",
		items: [
			["1 TURKEY BREAST", "6,21"],
			["1 CARROTS KG", "0,54"],
			["1 PEPPERS 3 PACK", "1,99"],
			["1 CHOCOLATES 200G", "5,24"],
		],
		total: "13,98",
	},
} satisfies Record<string, Print & { total: string }>;
