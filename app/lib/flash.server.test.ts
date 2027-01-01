import { describe, expect, it } from "vitest";
import { flashHeaders, readFlash, redirectWithToast } from "~/lib/flash.server";

/** A request carrying the cookies a response's `Set-Cookie` headers set. */
function requestWithCookies(headers: Headers): Request {
	const cookie = headers
		.getSetCookie()
		.map((line) => line.split(";")[0])
		.join("; ");
	return new Request("https://example.test/", { headers: { Cookie: cookie } });
}

describe("flash toasts", () => {
	it("hands a toast to the next request exactly once", async () => {
		const set = await flashHeaders({
			tone: "success",
			picture: "saved",
			title: "Saved",
		});
		const { toast, headers } = await readFlash(requestWithCookies(set));

		expect(toast).toMatchObject({
			tone: "success",
			picture: "saved",
			title: "Saved",
		});
		expect(typeof toast?.id).toBe("string");
		// The read clears it: the cookie comes back expired.
		const [cleared] = headers.getSetCookie();
		expect(cleared).toMatch(/^flash=;/);
		expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
	});

	it("carries the text and the page to open", async () => {
		const sent = {
			tone: "neutral",
			picture: "scanned",
			title: "3 receipts scanned",
			text: "They wait in To review.",
			action: { label: "Review", to: "/to-review" },
		} as const;
		const { toast } = await readFlash(
			requestWithCookies(await flashHeaders(sent)),
		);
		expect(toast).toMatchObject(sent);
	});

	it("carries the review an Undo would bring back", async () => {
		const sent = {
			tone: "success",
			picture: "saved",
			title: "Receipt saved",
			action: { label: "Undo", undo: { review: "token-1" } },
		} as const;
		const { toast } = await readFlash(
			requestWithCookies(await flashHeaders(sent)),
		);
		expect(toast).toMatchObject(sent);
	});

	it("gives each flash its own id", async () => {
		const a = await readFlash(
			requestWithCookies(
				await flashHeaders({ tone: "neutral", picture: "saved", title: "x" }),
			),
		);
		const b = await readFlash(
			requestWithCookies(
				await flashHeaders({ tone: "neutral", picture: "saved", title: "x" }),
			),
		);
		expect(a.toast?.id).not.toBe(b.toast?.id);
	});

	it("sets no cookie when there is nothing to read", async () => {
		const { toast, headers } = await readFlash(
			new Request("https://example.test/"),
		);
		expect(toast).toBeNull();
		expect(headers.getSetCookie()).toEqual([]);
	});

	it("ignores a tampered cookie", async () => {
		const set = await flashHeaders({
			tone: "success",
			picture: "saved",
			title: "Saved",
		});
		const [name, value] = set.getSetCookie()[0].split(";")[0].split("=");
		const forged = new Request("https://example.test/", {
			headers: { Cookie: `${name}=${value.slice(0, -4)}AAAA` },
		});
		const { toast } = await readFlash(forged);
		expect(toast).toBeNull();
	});

	it("serializes HttpOnly, Lax, short-lived", async () => {
		const [line] = (
			await flashHeaders({ tone: "warning", picture: "saved", title: "Gone" })
		).getSetCookie();
		expect(line).toMatch(/HttpOnly/);
		expect(line).toMatch(/SameSite=Lax/);
		expect(line).toMatch(/Max-Age=60/);
	});

	it("redirects with the toast's cookie attached", async () => {
		const response = await redirectWithToast("/receipts", {
			tone: "success",
			picture: "saved",
			title: "Receipt deleted",
		});
		expect(response.status).toBe(302);
		expect(response.headers.get("Location")).toBe("/receipts");
		const { toast } = await readFlash(requestWithCookies(response.headers));
		expect(toast?.title).toBe("Receipt deleted");
	});
});
