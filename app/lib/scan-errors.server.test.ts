import { createHash } from "node:crypto";
import OpenAI from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NON_RECEIPT_MESSAGE } from "./receipt-purchase-check";

/**
 * What a person reads when a scan fails, from OpenAI's answer to the result
 * both an upload and an emailed receipt get. Only the SDK's one call and the
 * storage around it are stand-ins: `receipt-ingest.server.ts` recognises the
 * sentences `openai.server.ts` writes by their text, so the two are only
 * known to agree when they run together.
 */

const parse = vi.hoisted(() => vi.fn());
vi.mock("openai", async (importOriginal) => {
	const { default: Real } = await importOriginal<typeof import("openai")>();
	return {
		// The SDK's own error classes, so the errors here are what it throws.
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

const FILE = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
const HASH = createHash("sha256").update(FILE).digest("hex");
const PUBLIC_ID = `receipts/user/${HASH}`;

vi.mock("~/lib/cloudinary.server", () => ({
	deleteReceiptFile: vi.fn(async () => undefined),
	fetchReceiptOriginal: vi.fn(async () => FILE),
	receiptFileExists: vi.fn(async () => true),
	receiptPublicId: () => PUBLIC_ID,
	receiptStoredPublicId: () => PUBLIC_ID,
}));
vi.mock("~/lib/pending-receipt.server", () => ({
	findPendingReceiptByPublicId: vi.fn(async () => undefined),
	forgetEndedReceipt: vi.fn(async () => undefined),
}));
vi.mock("~/lib/receipts.server", () => ({
	findReceiptBySourcePublicId: vi.fn(async () => undefined),
}));
vi.mock("~/lib/rate-limit.server", () => ({}));

import { ingestReceiptFile } from "./receipt-ingest.server";

const PLAIN = "Couldn't read this receipt. Try again.";

const answer = (output_parsed: unknown) => ({ output: [], output_parsed });

/** A made-up receipt that adds up, so it is read once. */
const readOf = (totalPaidCents: number, currency = "EUR") =>
	answer({
		store: { name: "LOJA SINTETICA", address: "Rua Ficticia 1" },
		transactionDate: "2026-12-01T10:00:00",
		currency,
		receiptKind: "grocery",
		pantryRelevant: true,
		totalPaidCents,
		totalSavingsCents: null,
		loyaltySavingsCents: null,
		reportedSavingsCents: null,
		basketDiscountCents: null,
		cardBalanceUsedCents: null,
		amountDueCents: null,
		items: [
			{
				rawName: "SOPA",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: totalPaidCents,
				grossPriceCents: totalPaidCents,
				discountCents: 0,
				totalPriceCents: totalPaidCents,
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

/** An error OpenAI answered with, built the way the SDK builds it. */
const refused = (status: number, message: string) =>
	OpenAI.APIError.generate(
		status,
		{ error: { message } },
		undefined,
		new Headers(),
	);

const scan = () =>
	ingestReceiptFile({
		hash: HASH,
		fileType: "jpeg",
		filename: "a.jpg",
		userId: "user",
	});

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	vi.stubEnv("OPENAI_API_KEY", "test");
	parse.mockReset();
	logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("an OpenAI error", () => {
	const errors: [string, () => Error, string][] = [
		[
			"a used-up quota",
			() => refused(429, "You exceeded your current quota."),
			"429 You exceeded your current quota.",
		],
		[
			"an overload",
			() => refused(503, "The server is overloaded."),
			"503 The server is overloaded.",
		],
		[
			"a timeout",
			() => new OpenAI.APIConnectionTimeoutError(),
			"Request timed out.",
		],
		[
			"a lost connection",
			() => new OpenAI.APIConnectionError({}),
			"Connection error.",
		],
	];

	// One string, so the error object itself never reaches the log.
	const expectPlainAndLogged = async (detail: string) => {
		await expect(scan()).resolves.toEqual({
			ok: false,
			message: PLAIN,
			status: 500,
			reason: "transient",
			fix: "retry",
		});
		expect(logged).toHaveBeenCalledExactlyOnceWith(
			`Could not read ${PUBLIC_ID}: Error: ${detail}`,
		);
	};

	it.each(
		errors,
	)("is plain when reading meets %s", async (_, error, detail) => {
		parse.mockRejectedValue(error());

		await expectPlainAndLogged(detail);
		expect(parse).toHaveBeenCalledTimes(1);
	});

	it.each(
		errors,
	)("is plain when sorting meets %s", async (_, error, detail) => {
		const failure = error();
		parse.mockResolvedValueOnce(readOf(200)).mockRejectedValue(failure);

		await expectPlainAndLogged(detail);
		// The read, then the sorting model, then its fallback if OpenAI answered.
		const answered =
			failure instanceof OpenAI.APIError && failure.status !== undefined;
		expect(parse).toHaveBeenCalledTimes(answered ? 3 : 2);
	});
});

describe("a sentence the app wrote itself", () => {
	it.each<[string, string, () => void]>([
		["an empty answer", PLAIN, () => parse.mockResolvedValue(answer(null))],
		[
			"a refusal to read",
			"Couldn't read this receipt. Try again, or try a clearer photo.",
			() =>
				parse.mockResolvedValue({
					output: [
						{ type: "message", content: [{ type: "refusal", refusal: "no" }] },
					],
					output_parsed: null,
				}),
		],
		[
			"another currency",
			'"a.jpg" is priced in USD. Only EUR receipts can be added.',
			() => parse.mockResolvedValue(readOf(200, "USD")),
		],
		[
			"a coupon",
			NON_RECEIPT_MESSAGE,
			() =>
				parse.mockResolvedValueOnce(readOf(0)).mockResolvedValueOnce(
					answer({
						isPurchase: false,
						items: [
							{ product: "Soup", suggestedName: "", suggestedSubcategory: "" },
						],
					}),
				),
		],
	])("still shows for %s", async (_, message, reply) => {
		reply();

		await expect(scan()).resolves.toMatchObject({ ok: false, message });
		// Recognised as the app's own, not replaced by the same words.
		expect(logged).not.toHaveBeenCalledWith(
			expect.stringContaining("Could not read"),
		);
	});
});
