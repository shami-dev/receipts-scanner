import { describe, expect, it } from "vitest";
import { type CanonicalLine, type GoldFile, goldFileSchema } from "./schema";

function line(overrides: Partial<CanonicalLine> = {}): CanonicalLine {
	return {
		rawName: "APPLE",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: 100,
		grossPriceCents: 100,
		discountCents: 0,
		totalPriceCents: 100,
		taxClass: "A",
		taxRatePercent: 6,
		...overrides,
	};
}

function gold(overrides: Partial<GoldFile> = {}): GoldFile {
	return {
		id: "2026-01-01_teststore_001",
		source: {
			file: "2026-01-01_teststore_001.jpg",
			capture: "photo",
			hasTextLayer: false,
			transcribedBy: "claude-opus (high/extra) + human verification",
		},
		strata: ["photo", "short"],
		truth: {
			store: { name: "TEST STORE", address: "1 Test St" },
			transactionDate: "2026-01-01T10:00:00",
			currency: "EUR",
			receiptKind: "grocery",
			pantryRelevant: true,
			totalPaidCents: 100,
			items: [line()],
		},
		notes: "a synthetic fixture, reconciles trivially",
		...overrides,
	};
}

/** A deep, mutable clone for negative tests that need shapes the GoldFile type wouldn't let us construct directly. */
function mutable(value: GoldFile) {
	return JSON.parse(JSON.stringify(value));
}

describe("goldFileSchema", () => {
	it("accepts a minimal, well-formed gold file", () => {
		expect(goldFileSchema.safeParse(gold()).success).toBe(true);
	});

	it("accepts a weighed line with a null quantity and unit price (weight-omitted case)", () => {
		const withWeightOmitted = gold({
			truth: {
				...gold().truth,
				items: [line({ quantity: null, unitPriceCents: null, unit: "kg" })],
			},
		});
		expect(goldFileSchema.safeParse(withWeightOmitted).success).toBe(true);
	});

	it("rejects an id that doesn't match the YYYY-MM-DD_store_NNN convention", () => {
		expect(goldFileSchema.safeParse(gold({ id: "not-an-id" })).success).toBe(
			false,
		);
	});

	it("accepts a checksummable barcode whose GTIN-ness is unconfirmed, distinct from ean", () => {
		const raw = mutable(gold());
		raw.truth.items[0].barcode = "5201279078461";
		expect(goldFileSchema.safeParse(raw).success).toBe(true);
	});

	it("rejects an unrecognized field on a line item (a real typo, not a documented one like `barcode`)", () => {
		const raw = mutable(gold());
		raw.truth.items[0].productWeightGrams = 250;
		expect(goldFileSchema.safeParse(raw).success).toBe(false);
	});

	it("rejects a strata array missing a length bucket", () => {
		const result = goldFileSchema.safeParse(gold({ strata: ["photo"] }));
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(
				result.error.issues.some((i) => i.path.join(".") === "strata"),
			).toBe(true);
		}
	});

	it("rejects a strata array carrying two length buckets at once", () => {
		const result = goldFileSchema.safeParse(
			gold({ strata: ["photo", "short", "long"] }),
		);
		expect(result.success).toBe(false);
	});

	it("rejects an unknown capture kind", () => {
		const raw = mutable(gold());
		raw.source.capture = "screenshot";
		expect(goldFileSchema.safeParse(raw).success).toBe(false);
	});

	it("rejects a gold file with no transcribedBy provenance", () => {
		const raw = mutable(gold());
		delete raw.source.transcribedBy;
		expect(goldFileSchema.safeParse(raw).success).toBe(false);
	});

	it("rejects a non-integer money field", () => {
		const raw = mutable(gold());
		raw.truth.totalPaidCents = 1.5;
		expect(goldFileSchema.safeParse(raw).success).toBe(false);
	});
});
