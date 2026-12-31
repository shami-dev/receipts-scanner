import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { AccountMenu } from "./account-menu";

function menu(demo: boolean): string {
	const Stub = createRoutesStub([
		{
			path: "/",
			Component: () => (
				<AccountMenu
					account={{
						name: "Sam",
						email: "sam@example.com",
						quota: { remaining: 43, limit: 50 },
						demo,
					}}
					onShow={() => undefined}
					onClose={() => undefined}
				/>
			),
		},
	]);
	return renderToStaticMarkup(<Stub />);
}

const posts = (html: string) =>
	[...html.matchAll(/<form[^>]*action="([^"]+)"/g)].map(([, to]) => to);

describe("AccountMenu", () => {
	it("has the account, its scans and Sign out", () => {
		const html = menu(false);
		expect(html).toContain("sam@example.com");
		expect(html).toContain("50 scans left today");
		expect(html).toContain("Your account");
		expect(posts(html)).toEqual(["/resources/theme", "/logout"]);
	});

	it("shows a demo visitor nothing of the sample account, and no way to change it", () => {
		const html = menu(true);
		expect(html).not.toContain("sam@example.com");
		expect(html).not.toContain("scans left");
		expect(html).not.toContain("Your account");
		expect(posts(html)).toEqual(["/resources/theme", "/demo"]);
	});
});
