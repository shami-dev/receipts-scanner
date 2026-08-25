import { describe, expect, it } from "vitest";
import { simpleReceipt, syntheticLine, syntheticReceipt } from "./fixtures";
import type { Prediction } from "./receipt";
import {
	aggregateUnlabelled,
	metricsForUnlabelled,
	scoreUnlabelledReceipt,
} from "./unlabelled";

describe("scoreUnlabelledReceipt", () => {
	it("passes reconciliation on a receipt whose totals actually add up", () => {
		const prediction: Prediction = {
			receipt: simpleReceipt(),
			costUsd: 0.01,
			latencyMs: 500,
		};
		const score = scoreUnlabelledReceipt("r1", "large-photo", prediction);
		expect(score.hardFailure).toBeNull();
		expect(score.reconcile?.ok).toBe(true);
		expect(score.predictedLineCount).toBe(3);
	});

	it("fails the total oracle when the printed total does not match the lines", () => {
		const broken = syntheticReceipt([syntheticLine({ grossPriceCents: 100 })], {
			totalPaidCents: 999,
		});
		const score = scoreUnlabelledReceipt("r2", "large-photo", {
			receipt: broken,
		});
		expect(score.reconcile?.ok).toBe(false);
		expect(score.reconcile?.failedOracles).toContain("total");
	});

	it("counts a null prediction as a hard failure, not a reconcile failure", () => {
		const score = scoreUnlabelledReceipt("r3", "large-photo", {
			receipt: null,
			failure: { kind: "transport", message: "network error" },
		});
		expect(score.hardFailure).toBe("transport");
		expect(score.reconcile).toBeNull();
		expect(score.predictedLineCount).toBe(0);
	});

	it("defaults an unlabelled hard failure with no reported kind to invalid-json, like the labelled scorer", () => {
		const score = scoreUnlabelledReceipt("r4", "small-image", {
			receipt: null,
		});
		expect(score.hardFailure).toBe("invalid-json");
	});
});

describe("metricsForUnlabelled", () => {
	it("computes reconcilePassRate and hardFailureRate over the scored set", () => {
		const ok = scoreUnlabelledReceipt("r1", "large-photo", {
			receipt: simpleReceipt(),
		});
		const failed = scoreUnlabelledReceipt("r2", "large-photo", {
			receipt: null,
			failure: { kind: "schema", message: "bad json" },
		});
		const metrics = metricsForUnlabelled([ok, failed]);
		expect(metrics.receipts).toBe(2);
		expect(metrics.reconcilePassRate).toBe(0.5);
		expect(metrics.hardFailureRate).toBe(0.5);
	});

	it("returns zero rates and null cost/latency for an empty set", () => {
		const metrics = metricsForUnlabelled([]);
		expect(metrics.receipts).toBe(0);
		expect(metrics.reconcilePassRate).toBe(0);
		expect(metrics.hardFailureRate).toBe(0);
		expect(metrics.costUsdPerReceipt).toBeNull();
		expect(metrics.latencyMsP50).toBeNull();
	});
});

describe("aggregateUnlabelled", () => {
	it("groups by input class, each class scored only over its own receipts", () => {
		const photoOk = scoreUnlabelledReceipt("r1", "large-photo", {
			receipt: simpleReceipt(),
		});
		const pdfFail = scoreUnlabelledReceipt("r2", "pdf-text-layer", {
			receipt: null,
			failure: { kind: "transport", message: "x" },
		});
		const summary = aggregateUnlabelled([photoOk, pdfFail]);
		expect(summary.overall.receipts).toBe(2);
		expect(summary.byInputClass).toEqual([
			{
				inputClass: "large-photo",
				metrics: expect.objectContaining({ receipts: 1, reconcilePassRate: 1 }),
			},
			{
				inputClass: "pdf-text-layer",
				metrics: expect.objectContaining({ receipts: 1, hardFailureRate: 1 }),
			},
		]);
	});
});
