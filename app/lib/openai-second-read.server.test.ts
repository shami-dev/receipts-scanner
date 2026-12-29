import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const parse = vi.hoisted(() => vi.fn());
vi.mock("openai", () => ({
	default: class {
		responses = { parse };
	},
}));

import { extractReceiptFromFile } from "./openai.server";
import { NonPurchaseError } from "./receipt-purchase-check";

const line = (rawName: string, cents: number, discountCents = 0) => ({
	rawName,
	quantity: 1,
	unit: "pieces",
	unitPriceCents: cents,
	grossPriceCents: cents,
	discountCents,
	totalPriceCents: cents - discountCents,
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
});

/** A made-up receipt with a discount under each item, read in full. */
const RIGHT = {
	store: { name: "LOJA SINTETICA", address: "Rua Ficticia 1" },
	transactionDate: "2026-12-01T10:00:00",
	currency: "EUR",
	receiptKind: "grocery",
	pantryRelevant: true,
	totalPaidCents: 500,
	totalSavingsCents: 100,
	loyaltySavingsCents: null,
	reportedSavingsCents: null,
	basketDiscountCents: null,
	cardBalanceUsedCents: null,
	items: [line("TAMARAS", 400, 60), line("SOPA", 200, 40)],
};
/** The same receipt with the second discount missed: 40 cents over. */
const MISSED = {
	...RIGHT,
	items: [line("TAMARAS", 400, 60), line("SOPA", 200)],
};
/** Another misreading, further off than the first. */
const WORSE = { ...RIGHT, items: [line("TAMARAS", 400), line("SOPA", 300)] };

const answer = (output_parsed: unknown) => ({ output: [], output_parsed });
const classified = (isPurchase = true) =>
	answer({
		isPurchase,
		items: RIGHT.items.map(() => ({
			category: "PANTRY",
			subcategory: "Cans & Jars",
			productType: "Food",
			pantryRelevant: true,
		})),
	});

async function scan() {
	const [result] = await extractReceiptFromFile(
		[{ filename: "a.png", data: Buffer.from(""), mimeType: "image/png" }],
		"user",
	);
	return {
		itemCents: result.extracted.receipt.items.map((i) => i.totalPriceCents),
		reconciles: result.extracted.receipt.reconciliation?.ok,
		output: result.record.extractionOutput,
	};
}

describe("reading a receipt a second time", () => {
	let warn: ReturnType<typeof vi.spyOn>;
	const warnings = () => warn.mock.calls.flat().join("\n");

	beforeEach(() => {
		vi.stubEnv("OPENAI_API_KEY", "test");
		parse.mockReset();
		warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it("reads once when the first read adds up", async () => {
		parse
			.mockResolvedValueOnce(answer(RIGHT))
			.mockResolvedValueOnce(classified());

		expect(await scan()).toEqual({
			itemCents: [340, 160],
			reconciles: true,
			output: RIGHT,
		});
		expect(parse).toHaveBeenCalledTimes(2);
		expect(warn).not.toHaveBeenCalled();
	});

	it("reads once when only the printed savings total is off", async () => {
		const savingsOff = { ...RIGHT, totalSavingsCents: 90 };
		parse
			.mockResolvedValueOnce(answer(savingsOff))
			.mockResolvedValueOnce(classified());

		expect((await scan()).output).toEqual(savingsOff);
		expect(parse).toHaveBeenCalledTimes(2);
	});

	it("keeps a second read that adds up, and records it as the answer", async () => {
		parse
			.mockResolvedValueOnce(answer(MISSED))
			.mockResolvedValueOnce(answer(RIGHT))
			.mockResolvedValueOnce(classified());

		expect(await scan()).toEqual({
			itemCents: [340, 160],
			reconciles: true,
			output: RIGHT,
		});
		expect(warnings()).toContain('Second read of "a.png" adds up, kept');
		expect(warnings()).not.toContain("does not reconcile");
	});

	it("keeps a second read that corrects the total", async () => {
		parse
			.mockResolvedValueOnce(answer({ ...RIGHT, totalPaidCents: 560 }))
			.mockResolvedValueOnce(answer(RIGHT))
			.mockResolvedValueOnce(classified());

		expect((await scan()).output).toEqual(RIGHT);
	});

	it("judges the second read on the total alone, like the first", async () => {
		const savingsOff = { ...RIGHT, totalSavingsCents: 90 };
		parse
			.mockResolvedValueOnce(answer(MISSED))
			.mockResolvedValueOnce(answer(savingsOff))
			.mockResolvedValueOnce(classified());

		expect((await scan()).output).toEqual(savingsOff);
	});

	it("asks the same question again, with a cut-off and no retries", async () => {
		parse
			.mockResolvedValueOnce(answer(MISSED))
			.mockResolvedValueOnce(answer(RIGHT))
			.mockResolvedValueOnce(classified());
		const timeout = vi.spyOn(AbortSignal, "timeout");

		await scan();

		const [first, second] = parse.mock.calls;
		expect(second[0]).toEqual(first[0]);
		expect(first[1]).toBeUndefined();
		expect(second[1]).toEqual({
			signal: timeout.mock.results[0].value,
			maxRetries: 0,
		});
		expect(timeout).toHaveBeenCalledExactlyOnceWith(45_000);
	});

	it("keeps the first read when the second doesn't add up either", async () => {
		parse
			.mockResolvedValueOnce(answer(MISSED))
			.mockResolvedValueOnce(answer(WORSE))
			.mockResolvedValueOnce(classified());

		expect(await scan()).toEqual({
			itemCents: [340, 200],
			reconciles: false,
			output: MISSED,
		});
		// Two reads and the classification: never a third read.
		expect(parse).toHaveBeenCalledTimes(3);
		expect(warnings()).toContain("doesn't add up either, first kept");
		expect(warnings()).toContain("does not reconcile");
	});

	it.each([
		["the call fails", () => Promise.reject(new Error("Request was aborted."))],
		["it comes back empty", () => Promise.resolve(answer(null))],
		[
			"it reads another currency",
			() => Promise.resolve(answer({ ...RIGHT, currency: "USD" })),
		],
	])("keeps the first read when %s", async (_, second) => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		parse
			.mockResolvedValueOnce(answer(MISSED))
			.mockImplementationOnce(second)
			.mockResolvedValueOnce(classified());

		expect((await scan()).output).toEqual(MISSED);
		expect(warnings()).toMatch(/Second read of "a\.png" failed after \d+s/);
	});

	it.each([
		[50_000, 3],
		[50_001, 2],
	])("after a first read of %i ms, makes %i calls", async (ms, calls) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		parse
			.mockImplementationOnce(async () => {
				vi.setSystemTime(Date.now() + ms);
				return answer(MISSED);
			})
			.mockResolvedValueOnce(calls === 3 ? answer(RIGHT) : classified())
			.mockResolvedValueOnce(classified());

		const { output } = await scan();

		expect(parse).toHaveBeenCalledTimes(calls);
		expect(output).toEqual(calls === 3 ? RIGHT : MISSED);
		expect(warnings().includes("skipped: the first took 50s")).toBe(
			calls === 2,
		);
	});

	it("doesn't give a slip with nothing paid a second try", async () => {
		parse
			.mockResolvedValueOnce(answer({ ...MISSED, totalPaidCents: 0 }))
			.mockResolvedValueOnce(classified(false));

		await expect(scan()).rejects.toThrow(NonPurchaseError);
		expect(parse).toHaveBeenCalledTimes(2);
	});
});
