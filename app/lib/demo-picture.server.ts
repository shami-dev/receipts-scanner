import { randomUUID } from "node:crypto";
import {
	demoAnchor,
	type PrintedReceipt,
	printedSample,
	SAMPLE_RECEIPTS,
	SAMPLE_REVIEWS,
} from "~/lib/demo-receipts.server";

/**
 * Pictures of the sample receipts, drawn as SVG from the same code that fills
 * the demo's rows.
 *
 * The address names the anchor day the receipt is dated from, so a picture
 * depends on nothing but its own address: no database, no account's data, and
 * no way for a cached one to show another week's date.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** `2026-12-21`, in UTC. */
function toDay(date: Date): string {
	return date.toISOString().slice(0, 10);
}

/** The picture of a sample receipt in data anchored on `anchor`. */
export function demoPicturePath(id: string, anchor: Date): string {
	return `/resources/demo-receipt/${toDay(anchor)}/${id}`;
}

/** The id of a sample's copy in someone's own account, which names the sample. */
export const copyIdOf = (sampleId: string): string =>
	`${sampleId}.${randomUUID()}`;

/**
 * The picture of a saved receipt, or `null` when it isn't one of the samples.
 * The anchor is worked back from the row's own date, so the picture always
 * prints the date the page shows.
 */
export function demoPictureUrl(receipt: {
	id: string;
	transactionDate: Date;
}): string | null {
	const [sampleId] = receipt.id.split(".");
	const sample = SAMPLE_RECEIPTS.find(({ id }) => id === sampleId);
	if (!sample) return null;
	const day = Date.parse(toDay(receipt.transactionDate));
	return demoPicturePath(sample.id, new Date(day + sample.daysAgo * DAY_MS));
}

/**
 * The SVG at `/resources/demo-receipt/:anchor/:id`, or `null` for an address
 * the demo never links to: an unknown receipt, or a day that isn't an anchor
 * the demo has had.
 */
export function demoPictureAt(
	day: string,
	id: string,
	now: Date = new Date(),
): string | null {
	if (!/^20\d{2}-\d{2}-\d{2}$/.test(day)) return null;
	const anchor = new Date(day);
	if (
		Number.isNaN(anchor.getTime()) ||
		toDay(anchor) !== day ||
		demoAnchor(anchor).getTime() !== anchor.getTime() ||
		anchor > now
	) {
		return null;
	}
	const receipt = printedSample(id, anchor);
	if (!receipt) return null;
	const isWaiting = SAMPLE_REVIEWS.some((review) => review.id === id);
	return drawReceipt(receipt, isWaiting);
}

/* ---------- Drawing ---------- */

const WIDTH = 600;
const MARGIN = 36;
const RIGHT = WIDTH - MARGIN;
/** A line is about this much of the paper's width on most receipts. */
const LINE = 33;
/** The first item is about as far down as the paper is wide. */
const HEAD = 600;
/** What shows of the table round a photographed one. */
const TABLE = 34;
/** How deep the torn edge at the top and bottom cuts in, and how wide a tooth is. */
const TEAR = 8;
const TOOTH = 20;

function escapeXml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

/** `1234` → `12.34`, from the integer cents alone. */
function money(cents: number): string {
	const digits = String(Math.abs(cents)).padStart(3, "0");
	return `${cents < 0 ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

type TextOptions = {
	x?: number;
	anchor?: "start" | "middle" | "end";
	size?: number;
	bold?: boolean;
};

/**
 * A receipt as printed. The ones waiting in To review are drawn as a photo: the
 * paper not quite straight, on a table.
 */
function drawReceipt(receipt: PrintedReceipt, isPhoto: boolean): string {
	const parts: string[] = [];
	let y = 96;

	const text = (
		value: string,
		{ x = MARGIN, anchor = "start", size = 22, bold = false }: TextOptions = {},
	) => {
		parts.push(
			`<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}"${bold ? ' font-weight="700"' : ""}>${escapeXml(value)}</text>`,
		);
	};
	const centred = (value: string, options: TextOptions = {}) =>
		text(value, { ...options, x: WIDTH / 2, anchor: "middle" });
	const row = (left: string, right: string, options: TextOptions = {}) => {
		text(left, options);
		text(right, { ...options, x: RIGHT, anchor: "end" });
	};
	const rule = () => {
		parts.push(
			`<line x1="${MARGIN}" y1="${y}" x2="${RIGHT}" y2="${y}" stroke="#77736a" stroke-width="2" stroke-dasharray="6 6"/>`,
		);
	};

	centred(receipt.store.name, { size: 34, bold: true });
	y += LINE + 10;
	centred(receipt.store.address);
	y += LINE;
	centred("Tel. 000 000 000");
	y += LINE;
	centred("Tax no. 000 000 000");
	y += LINE;
	parts.push(barcode(receipt.id, y));
	y += 128;
	centred("0000 000 000000 0000000", { size: 18 });
	y = HEAD - LINE * 3.4;
	const iso = receipt.date.toISOString();
	row(iso.slice(0, 10).split("-").reverse().join("/"), iso.slice(11, 16));
	y += LINE * 1.2;
	row("Item", "EUR");
	y += 14;
	rule();
	// The middle of a line of text is a little above where it stands.
	y = HEAD + 7;

	for (const item of receipt.items) {
		row(item.rawName, `${money(item.grossPriceCents)} ${item.taxClass}`);
		y += LINE;
		const quantity = item.quantity ?? 1;
		const unitPrice = money(item.unitPriceCents ?? item.grossPriceCents);
		if (item.unit === "kg") {
			text(`  ${quantity.toFixed(3)} kg x ${unitPrice}`, { x: MARGIN + 24 });
			y += LINE;
		} else if (quantity !== 1) {
			text(`${quantity} x ${unitPrice}`, { x: MARGIN + 24 });
			y += LINE;
		}
		if (item.discountCents > 0) {
			text(item.loyaltyDiscountCents ? "Card discount" : "Offer", {
				x: MARGIN + 24,
			});
			// Lined up with the prices above, clear of their tax letter.
			text(`${money(-item.discountCents)}  `, { x: RIGHT - 26, anchor: "end" });
			y += LINE;
		}
	}

	y -= LINE / 2;
	rule();
	y += LINE;
	row("TOTAL EUR", money(receipt.totalPaidCents), { size: 30, bold: true });
	y += LINE + 6;
	row("Card", money(receipt.totalPaidCents));
	y += LINE;
	rule();
	y += LINE;
	centred("Sample receipt. Not a real purchase.", { size: 20 });

	const height = Math.round(y + 44);
	const paper = [
		`<path d="${paperOutline(height)}" fill="#fbfaf6"/>`,
		`<g fill="#26241f" font-family="ui-monospace, Menlo, Consolas, 'DejaVu Sans Mono', monospace">`,
		...parts,
		"</g>",
	];
	if (!isPhoto) return svg(0, height, paper);
	return svg(TABLE, height, [
		`<rect x="${-TABLE}" y="${-TABLE}" width="${WIDTH + 2 * TABLE}" height="${height + 2 * TABLE}" fill="#3b4456"/>`,
		`<g transform="rotate(0.7 ${WIDTH / 2} ${height / 2})">`,
		...paper,
		"</g>",
	]);
}

function svg(
	margin: number,
	paperHeight: number,
	parts: readonly string[],
): string {
	const width = WIDTH + 2 * margin;
	const height = paperHeight + 2 * margin;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${-margin} ${-margin} ${width} ${height}">${parts.join("")}</svg>`;
}

/** Bars that mean nothing, and differ from one receipt to the next. */
function barcode(id: string, top: number): string {
	const bars: string[] = [];
	let x = 130;
	for (let i = 0; x < WIDTH - 130; i++) {
		const wide = 2 + ((id.charCodeAt(i % id.length) + i * 7) % 4) * 2;
		if (i % 2 === 0) bars.push(`M${x} ${top}h${wide}v96h${-wide}z`);
		x += wide;
	}
	return `<path d="${bars.join("")}"/>`;
}

/** The paper's shape: straight sides, torn along the top and the bottom. */
function paperOutline(height: number): string {
	const teeth = Array.from({ length: WIDTH / TOOTH }, (_, i) => i * TOOTH);
	const top = teeth.map((x) => `L${x + TOOTH / 2} 0L${x + TOOTH} ${TEAR}`);
	const bottom = teeth.map(
		(x) =>
			`L${WIDTH - x - TOOTH / 2} ${height}L${WIDTH - x - TOOTH} ${height - TEAR}`,
	);
	return `M0 ${TEAR}${top.join("")}L${WIDTH} ${height - TEAR}${bottom.join("")}Z`;
}
