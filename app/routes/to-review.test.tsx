import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
	createRoutesStub,
	type ShouldRevalidateFunctionArgs,
} from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewTicket, TicketStatus } from "~/lib/to-review-rows";
import ToReview, { shouldRevalidate } from "./to-review";

const { demo } = vi.hoisted(() => ({ demo: { on: false } }));
vi.mock("~/hooks/use-is-demo", () => ({ useIsDemo: () => demo.on }));

type LoaderData = ComponentProps<typeof ToReview>["loaderData"];

const READY: TicketStatus = { kind: "ready", label: "Totals match" };
const LOOK: TicketStatus = { kind: "look", label: "2 to check" };

const ticket = (token: string, status: TicketStatus = READY): ReviewTicket => ({
	token,
	store: "Larkmoor Market",
	transactionDate: "2026-12-20T00:00:00.000Z",
	day: "20 Dec",
	total: "€12.00",
	itemCount: 8,
	pictures: ["milk"],
	morePictures: 0,
	status,
	emailedFrom: null,
});

const email = (id: string) => ({
	id,
	from: "store@example.com",
	subject: "Your receipt",
	day: "20 Dec",
	label: "Nothing on it",
	isLost: true,
	preview: null,
	retryable: false,
	reason: ["This email had no receipt attached."],
});

function render(loaded: Partial<LoaderData>): string {
	const props = {
		loaderData: {
			tickets: [],
			failedEmails: [],
			scanningEmails: [],
			canRetry: false,
			saved: null,
			toast: null,
			...loaded,
		},
	} as Partial<ComponentProps<typeof ToReview>> as ComponentProps<
		typeof ToReview
	>;
	const Stub = createRoutesStub([
		{ path: "/", Component: () => <ToReview {...props} /> },
	]);
	return renderToStaticMarkup(<Stub />);
}

const textOf = (html: string) => html.replace(/<[^>]*>/g, " ");

beforeEach(() => {
	demo.on = false;
});

describe("the receipts that wait", () => {
	it("opens each from its whole ticket, which says what is on it", () => {
		const html = render({ tickets: [ticket("a", LOOK)] });
		const [, first] = html.split("<li");
		expect(first.match(/<a /g)).toHaveLength(1);
		expect(first).toContain('href="/to-review/receipt?token=a"');
		const text = textOf(first).replace(/\s+/g, " ");
		expect(text).toContain(
			"Larkmoor Market 20 Dec €12.00 8 items ! 2 to check",
		);
	});

	it("offers to save the ones that match, once there are several", () => {
		const some = [ticket("a"), ticket("b"), ticket("c", LOOK)];
		expect(render({ tickets: some })).toContain("Save the 2 that match");
		expect(render({ tickets: some.slice(1) })).not.toContain("that match");
	});

	it("offers to discard several, but not the only one", () => {
		expect(render({ tickets: [ticket("a"), ticket("b")] })).toContain(
			"Discard several",
		);
		expect(render({ tickets: [ticket("a")] })).not.toContain("Discard");
	});

	it("still opens them in the demo, with nothing to save or discard", () => {
		demo.on = true;
		const html = render({
			tickets: [ticket("a"), ticket("b")],
			failedEmails: [email("e1"), email("e2")],
		});
		expect(html).toContain('href="/to-review/receipt?token=a"');
		expect(html).not.toMatch(/that match|Discard|Dismiss/);
	});
});

describe("the emails among them", () => {
	it("hangs up the ones being read and the ones that failed", () => {
		const text = textOf(
			render({
				failedEmails: [email("e1")],
				scanningEmails: [
					{
						id: "e2",
						from: "sam@example.com",
						day: "21 Dec",
						progress: "7 of 12 attachments still to scan",
					},
				],
			}),
		);
		expect(text).toContain("Nothing on it");
		expect(text).toContain("7 of 12 attachments still to scan");
		expect(text).not.toContain("All caught up");
	});

	it("offers to dismiss several", () => {
		expect(render({ failedEmails: [email("e1"), email("e2")] })).toContain(
			"Dismiss 2 emails",
		);
	});
});

describe("with nothing waiting", () => {
	it("says what was saved this month", () => {
		const saved = (count: number) =>
			textOf(render({ saved: { count, month: "December" } }));
		expect(saved(2)).toContain("All caught up");
		expect(saved(2)).toContain("2 receipts saved from December");
		expect(saved(0)).toContain("No receipts from December yet");
	});

	it("welcomes someone without any receipts", () => {
		expect(textOf(render({}))).toContain("Nothing here yet");
	});
});

describe("shouldRevalidate", () => {
	const go = (from: string, to: string, formMethod?: "POST") =>
		shouldRevalidate({
			currentUrl: new URL(from, "http://localhost"),
			nextUrl: new URL(to, "http://localhost"),
			formMethod,
			defaultShouldRevalidate: true,
		} as Partial<ShouldRevalidateFunctionArgs> as ShouldRevalidateFunctionArgs);
	const OPEN = "/to-review/receipt?token=a";

	it("doesn't read the list again to open a receipt or a sheet", () => {
		expect(go("/to-review", OPEN)).toBe(false);
		expect(go(OPEN, "/to-review/receipt?token=b")).toBe(false);
		expect(go(OPEN, `${OPEN}#see-photo`)).toBe(false);
	});

	it("does after a review ends, on the way back, and on a reload", () => {
		expect(go(OPEN, "/to-review/receipt?token=b", "POST")).toBe(true);
		expect(go(OPEN, "/to-review")).toBe(true);
		expect(go(OPEN, OPEN)).toBe(true);
	});
});
