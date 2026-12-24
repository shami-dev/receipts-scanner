import {
	demoAnchor,
	type PrintedReceipt,
	printedSample,
	SAMPLE_RECEIPTS,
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

/**
 * The picture of a saved receipt, or `null` when it isn't one of the samples.
 * The anchor is worked back from the row's own date, so the picture always
 * prints the date the page shows.
 */
export function demoPictureUrl(receipt: {
	id: string;
	transactionDate: Date;
}): string | null {
	const sample = SAMPLE_RECEIPTS.find(({ id }) => id === receipt.id);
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
	return receipt ? drawReceipt(receipt) : null;
}

/* ---------- Drawing ---------- */

const WIDTH = 600;
const MARGIN = 36;
const RIGHT = WIDTH - MARGIN;
const LINE = 34;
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

function drawReceipt(receipt: PrintedReceipt): string {
	const parts: string[] = [];
	let y = 64;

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
			`<line x1="${MARGIN}" y1="${y - 8}" x2="${RIGHT}" y2="${y - 8}" stroke="#77736a" stroke-width="2" stroke-dasharray="6 6"/>`,
		);
		y += LINE;
	};

	centred(receipt.store.name, { size: 32, bold: true });
	y += LINE;
	centred(receipt.store.address);
	y += LINE + 10;
	const iso = receipt.date.toISOString();
	row(iso.slice(0, 10).split("-").reverse().join("/"), iso.slice(11, 16));
	y += LINE;
	rule();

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

	rule();
	row("TOTAL EUR", money(receipt.totalPaidCents), { size: 30, bold: true });
	y += LINE + 6;
	row("Card", money(receipt.totalPaidCents));
	y += LINE;
	rule();
	centred("Sample receipt. Not a real purchase.", { size: 20 });

	const height = y + 44;
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">`,
		`<path d="${paperOutline(height)}" fill="#fbfaf6"/>`,
		`<g fill="#26241f" font-family="ui-monospace, Menlo, Consolas, 'DejaVu Sans Mono', monospace">`,
		...parts,
		"</g></svg>",
	].join("");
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
