import type { Browser } from "@playwright/test";
import type {
	OpenAiLine,
	OpenAiReceipt,
} from "../app/lib/extraction-openai-schema";

/** One line of a made-up receipt, and the listed product it is. */
export type MadeUpItem = {
	name: string;
	product: string;
	cents: number;
	quantity?: number;
	unit?: OpenAiLine["unit"];
	discountCents?: number;
};

export type MadeUpReceipt = {
	store: string;
	/** `2026-12-28` */
	date: string;
	items: MadeUpItem[];
	/** What is printed as paid, when that isn't what the items come to. */
	totalCents?: number;
	/** Paid with money the store gave back on its card. */
	cardBalanceCents?: number;
	/** Paid with money loaded onto the card, which a scan can take for the other. */
	paidWithCard?: boolean;
	currency?: string;
	/** How long the scan takes. */
	takesMs?: number;
	/** The scan ends in an error. */
	fails?: boolean;
};

const euros = (cents: number) => (cents / 100).toFixed(2);

function asRead(receipt: MadeUpReceipt): OpenAiReceipt {
	const items = receipt.items.map((item): OpenAiLine => {
		const quantity = item.quantity ?? 1;
		const discountCents = item.discountCents ?? 0;
		return {
			rawName: item.name,
			quantity,
			unit: item.unit ?? "pieces",
			unitPriceCents: Math.round(item.cents / quantity),
			grossPriceCents: item.cents,
			discountCents,
			totalPriceCents: item.cents - discountCents,
			taxClass: "A",
			taxRatePercent: 6,
			storeSection: null,
			storeProductCode: null,
			ean: null,
			originalUnitPriceCents: null,
			loyaltyDiscountCents: null,
			discountPercent: null,
			lineKind: null,
			isDeposit: false,
		};
	});
	const sum = items.reduce((total, item) => total + item.totalPriceCents, 0);
	const totalPaidCents = receipt.totalCents ?? sum;
	const givenBack = receipt.cardBalanceCents ?? 0;
	return {
		store: { name: receipt.store, address: "1 Made-up Street, Lisbon" },
		transactionDate: `${receipt.date}T12:30:00`,
		currency: receipt.currency ?? "EUR",
		receiptKind: "purchase",
		pantryRelevant: true,
		totalPaidCents,
		totalSavingsCents: null,
		loyaltySavingsCents: null,
		reportedSavingsCents: null,
		basketDiscountCents: null,
		cardBalanceUsedCents: receipt.paidWithCard
			? totalPaidCents
			: (receipt.cardBalanceCents ?? null),
		amountDueCents: totalPaidCents - givenBack,
		items,
	};
}

/** What a scan finds, written behind the file's own end, where `stand-in.ts` looks. */
function writeBehind(file: Buffer, receipt: MadeUpReceipt): Buffer {
	const { takesMs, fails } = receipt;
	const products = Object.fromEntries(
		receipt.items.map(({ name, product }) => [name, product]),
	);
	return Buffer.concat([
		file,
		Buffer.from("\n%%MADE-UP-RECEIPT%%"),
		Buffer.from(
			JSON.stringify({ receipt: asRead(receipt), products, takesMs, fails }),
		),
	]);
}

export type PickedFile = { name: string; mimeType: string; buffer: Buffer };

/** A photo of a receipt, paper on a table, as a phone would send it. */
export async function photoOf(
	browser: Browser,
	receipt: MadeUpReceipt,
	name = `${receipt.store}-${receipt.date}.jpg`,
): Promise<PickedFile> {
	const { store, totalPaidCents } = asRead(receipt);
	const rows = receipt.items.map(({ name, cents }) => [name, euros(cents)]);
	const page = await browser.newPage();
	// Drawn, as a screenshot of a second page fails now and then in CI.
	const image = await page.evaluate(
		({ title, date, lines }) => {
			const canvas = document.createElement("canvas");
			canvas.width = 700;
			canvas.height = 1000;
			const pen = canvas.getContext("2d");
			if (!pen) throw new Error("No canvas to draw the photo on");
			pen.fillStyle = "#5d4630";
			pen.fillRect(0, 0, 700, 1000);
			pen.fillStyle = "#fdfcf8";
			pen.fillRect(40, 40, 620, 920);
			pen.fillStyle = "#000";
			pen.font = "bold 30px monospace";
			pen.textAlign = "center";
			pen.fillText(title, 350, 110);
			pen.fillText(date, 350, 165);
			pen.font = "22px monospace";
			for (const [index, [label, amount]] of lines.entries()) {
				const y = 230 + index * 38;
				pen.textAlign = "left";
				pen.fillText(label, 76, y);
				pen.textAlign = "right";
				pen.fillText(amount, 624, y);
			}
			return canvas.toDataURL("image/jpeg", 0.8);
		},
		{
			title: store.name,
			date: receipt.date,
			lines: [...rows, ["TOTAL", euros(totalPaidCents)]],
		},
	);
	await page.close();
	const buffer = Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
	return { name, mimeType: "image/jpeg", buffer: writeBehind(buffer, receipt) };
}

export function pdfOf(
	receipt: MadeUpReceipt,
	name = `${receipt.store}-${receipt.date}.pdf`,
): PickedFile {
	const pdf = Buffer.from(
		"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 450]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF",
	);
	return {
		name,
		mimeType: "application/pdf",
		buffer: writeBehind(pdf, receipt),
	};
}
