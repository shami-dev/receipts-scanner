import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToReviewRow } from "~/lib/to-review-rows";
import ToReview from "./to-review";

const { demo } = vi.hoisted(() => ({ demo: { on: false } }));
vi.mock("~/hooks/use-is-demo", () => ({ useIsDemo: () => demo.on }));

const row = (token: string): ToReviewRow => ({
	token,
	filename: "photo.jpg",
	previewUrl: null,
	fileLabel: "JPG",
	store: "MERCADO VERDE",
	totalCents: 1200,
	currency: "EUR",
	itemCount: 8,
	totalsMismatch: false,
	inProgress: false,
	transactionDate: "2026-12-20T00:00:00.000Z",
	createdAt: "2026-12-21T00:00:00.000Z",
	source: "upload",
	sourceFrom: null,
	sourceSubject: null,
});

/** The markup of each waiting receipt's row. */
function renderRows(tokens: string[]): string[] {
	const props = {
		loaderData: {
			rows: tokens.map(row),
			failedEmails: [],
			scanningEmails: [],
			address: null,
			canRetry: false,
			toast: null,
		},
	} as Partial<ComponentProps<typeof ToReview>> as ComponentProps<
		typeof ToReview
	>;
	const Stub = createRoutesStub([
		{ path: "/", Component: () => <ToReview {...props} /> },
	]);
	return renderToStaticMarkup(<Stub />)
		.split("<li")
		.slice(1);
}

beforeEach(() => {
	demo.on = false;
});

describe("a waiting receipt's row", () => {
	it("opens its review from the whole row, through one named link", () => {
		const [first] = renderRows(["a", "b"]);
		expect(first).toContain("row-link-host");
		expect(first).toMatch(/<a [^>]*class="(?:[^"]* )?row-link[ "]/);
		expect(first.match(/<a /g)).toHaveLength(1);
		expect(first).toContain('href="/to-review/receipt?token=a"');
		expect(first.replace(/<[^>]*>/g, "")).toMatch(
			/Review MERCADO VERDE, .*20 Dec 2026/,
		);
	});

	it("keeps the checkbox and Discard above the row's link", () => {
		const [first] = renderRows(["a", "b"]);
		expect(first).toMatch(/<label class="[^"]*relative z-10[^"]*"><input/);
		expect(first).toMatch(/<button[^>]*class="[^"]*relative z-10[^"]*"/);
	});

	it("still opens in the demo, with nothing to select or discard", () => {
		demo.on = true;
		const [first] = renderRows(["a", "b"]);
		expect(first).toContain('href="/to-review/receipt?token=a"');
		expect(first).not.toContain("<input");
		expect(first).not.toContain("Discard");
	});
});
