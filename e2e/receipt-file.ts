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
	return {
		store: { name: receipt.store, address: "1 Made-up Street, Lisbon" },
		transactionDate: `${receipt.date}T12:30:00`,
		currency: receipt.currency ?? "EUR",
		receiptKind: "purchase",
		pantryRelevant: true,
		totalPaidCents: receipt.totalCents ?? sum,
		totalSavingsCents: null,
		loyaltySavingsCents: null,
		reportedSavingsCents: null,
		basketDiscountCents: null,
		cardBalanceUsedCents: null,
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
	const rows = receipt.items
		.map(
			({ name, cents }) => `<p><span>${name}</span><b>${euros(cents)}</b></p>`,
		)
		.join("");
	const page = await browser.newPage({
		viewport: { width: 700, height: 1000 },
	});
	await page.setContent(`<style>
		body { margin: 0; padding: 40px; background: #5d4630; font: 22px monospace }
		main { background: #fdfcf8; padding: 40px 36px; min-height: 840px }
		h1, h2 { font-size: 30px; text-align: center }
		p { display: flex; justify-content: space-between; margin: 12px 0 }
	</style><main><h1>${store.name}</h1><h2>${receipt.date}</h2>${rows}
	<hr><p><span>TOTAL</span><b>${euros(totalPaidCents)}</b></p></main>`);
	const buffer = await page.screenshot({ type: "jpeg", quality: 80 });
	await page.close();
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
