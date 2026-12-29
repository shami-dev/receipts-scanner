import OpenAI from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const parse = vi.hoisted(() => vi.fn());
vi.mock("openai", async (importOriginal) => {
	const { default: Real } = await importOriginal<typeof import("openai")>();
	return {
		// The SDK's own error classes, since telling them apart is the point.
		default: Object.assign(
			class {
				responses = { parse };
			},
			{
				APIError: Real.APIError,
				APIConnectionError: Real.APIConnectionError,
				APIConnectionTimeoutError: Real.APIConnectionTimeoutError,
			},
		),
	};
});

import { extractReceiptFromFile } from "./openai.server";

const MAIN = "gpt-4o-mini-2024-07-18";
const FALLBACK = "gpt-5.4-mini-2026-03-17";

const answer = (output_parsed: unknown) => ({ output: [], output_parsed });

/** A made-up receipt that adds up, so it is read once. */
const READ = answer({
	store: { name: "LOJA SINTETICA", address: "Rua Ficticia 1" },
	transactionDate: "2026-12-01T10:00:00",
	currency: "EUR",
	receiptKind: "grocery",
	pantryRelevant: true,
	totalPaidCents: 200,
	totalSavingsCents: null,
	loyaltySavingsCents: null,
	reportedSavingsCents: null,
	basketDiscountCents: null,
	cardBalanceUsedCents: null,
	items: [
		{
			rawName: "SOPA",
			quantity: 1,
			unit: "pieces",
			unitPriceCents: 200,
			grossPriceCents: 200,
			discountCents: 0,
			totalPriceCents: 200,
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
		},
	],
});
const classified = (productType: string) =>
	answer({
		isPurchase: true,
		items: [
			{
				category: "PANTRY",
				subcategory: "Soups & Stock",
				productType,
				pantryRelevant: true,
			},
		],
	});

/** An error OpenAI answered with, built the way the SDK builds it. */
const refused = (status: number, code: string | null = null) =>
	OpenAI.APIError.generate(
		status,
		{ error: { message: `made-up ${status}`, code } },
		undefined,
		new Headers(),
	);

async function scan() {
	const [{ extracted, record }] = await extractReceiptFromFile(
		[{ filename: "a.png", data: Buffer.from(""), mimeType: "image/png" }],
		"user",
	);
	return {
		productType: extracted.receipt.items[0].productType,
		model: record.classificationModel,
	};
}

describe("classifying when the main model can't", () => {
	let warn: ReturnType<typeof vi.spyOn>;
	/** What each classification call asked for, the read left out. */
	const asked = () => parse.mock.calls.slice(1).map(([request]) => request);

	beforeEach(() => {
		vi.stubEnv("OPENAI_API_KEY", "test");
		parse.mockReset();
		parse.mockResolvedValueOnce(READ);
		warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it("asks only the main model when it answers", async () => {
		parse.mockResolvedValueOnce(classified("Soup"));

		expect(await scan()).toEqual({ productType: "Soup", model: MAIN });
		expect(asked()).toEqual([expect.objectContaining({ model: MAIN })]);
		// An older model refuses the parameter outright.
		expect(asked()[0]).not.toHaveProperty("reasoning");
		expect(warn).not.toHaveBeenCalled();
	});

	it("asks the fallback the same question once the main model is gone", async () => {
		parse
			.mockRejectedValueOnce(refused(404, "model_not_found"))
			.mockResolvedValueOnce(classified("Vegetable Soup"));

		// The record names the model that answered, not the one asked first.
		expect(await scan()).toEqual({
			productType: "Vegetable Soup",
			model: FALLBACK,
		});
		const [first, second] = asked();
		expect(second).toEqual({
			...first,
			model: FALLBACK,
			reasoning: { effort: "low" },
		});
		expect(warn).toHaveBeenCalledExactlyOnceWith(
			`Classifying with ${FALLBACK} instead: Error: 404 made-up 404`,
		);
	});

	it.each([
		400, 403, 410, 429, 500, 503,
	])("moves on after a %i too", async (status) => {
		parse
			.mockRejectedValueOnce(refused(status))
			.mockResolvedValueOnce(classified("Soup"));

		expect((await scan()).model).toBe(FALLBACK);
	});

	it.each([
		["a timeout", () => new OpenAI.APIConnectionTimeoutError()],
		[
			"a lost connection",
			() => new OpenAI.APIConnectionError({ message: "Connection error." }),
		],
	])("doesn't ask again after %s", async (_, error) => {
		const failure = error();
		parse.mockRejectedValueOnce(failure);

		await expect(scan()).rejects.toBe(failure);
		expect(asked()).toHaveLength(1);
	});

	it.each([
		[
			"breaks the schema",
			() => parse.mockRejectedValueOnce(new z.ZodError([])),
		],
		["is empty", () => parse.mockResolvedValueOnce(answer(null))],
	])("doesn't ask again when the answer %s", async (_, reply) => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		reply();

		await expect(scan()).rejects.toThrow(
			"Couldn't read this receipt. Try again.",
		);
		expect(asked()).toHaveLength(1);
	});

	it("asks the fallback only once", async () => {
		const last = refused(503);
		parse
			.mockRejectedValueOnce(refused(404, "model_not_found"))
			.mockRejectedValueOnce(last);

		await expect(scan()).rejects.toBe(last);
		expect(asked()).toHaveLength(2);
	});

	it("has no fallback for the read itself", async () => {
		const failure = refused(404, "model_not_found");
		parse.mockReset();
		parse.mockRejectedValueOnce(failure);

		await expect(scan()).rejects.toBe(failure);
		expect(parse).toHaveBeenCalledTimes(1);
	});
});
