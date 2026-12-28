import type { ComponentProps, ComponentType } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, type Link } from "react-router";
import { describe, expect, it, vi } from "vitest";
import Marketing from "./marketing";

/**
 * `reloadDocument` and `prefetch` change what a click does and leave no trace in
 * server-rendered markup, so `Link` is wrapped to note what each one was given.
 */
const { links } = vi.hoisted(() => ({
	links: [] as ComponentProps<typeof Link>[],
}));

vi.mock("react-router", async (importOriginal) => {
	const actual = await importOriginal<typeof import("react-router")>();
	return {
		...actual,
		Link: (props: ComponentProps<typeof Link>) => {
			links.push(props);
			return createElement(actual.Link, props);
		},
	};
});
// Only the loader uses these, and both would open a database.
vi.mock("~/lib/auth.server", () => ({ auth: {} }));
vi.mock("~/lib/rate-limit.server", () => ({ DAILY_LIMITS: {} }));

function render(signedIn: boolean): string {
	links.length = 0;
	const Page: ComponentType = () =>
		createElement(
			Marketing as ComponentType<{
				loaderData: { signedIn: boolean; dailyScans: number; toast: null };
			}>,
			{ loaderData: { signedIn, dailyScans: 20, toast: null } },
		);
	const Stub = createRoutesStub([{ path: "/", Component: Page }]);
	return renderToStaticMarkup(<Stub />);
}

const demoLinks = () => links.filter((link) => link.to === "/demo");

describe("the privacy link on the home page", () => {
	it("is there signed in or out", () => {
		for (const signedIn of [false, true]) {
			expect(render(signedIn)).toMatch(/<a [^>]*href="\/privacy"[^>]*>/);
		}
	});
});

describe("the demo link on the home page", () => {
	it("offers the demo to a signed-out visitor", () => {
		const html = render(false);
		expect(html).toMatch(/<a [^>]*href="\/demo"[^>]*>Try the demo<\/a>/);
		expect(html).toContain("needs no account");
	});

	it("opens it with a full page load and never prefetches it", () => {
		render(false);
		expect(demoLinks()).toHaveLength(1);
		expect(demoLinks()[0]).toMatchObject({
			reloadDocument: true,
			prefetch: "none",
		});
	});

	it("shows a signed-in visitor nothing about it", () => {
		const html = render(true);
		expect(demoLinks()).toHaveLength(0);
		expect(html).not.toContain("demo");
	});
});
