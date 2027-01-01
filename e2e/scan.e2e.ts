import { expect, forwardEmail, test } from "./fixtures";
import { pdfOf, photoOf } from "./receipt-file";
import { receiptFrom } from "./receipts";

test("reads what it can of several files", async ({ app, browser, page }) => {
	await app.register();
	await app.open("/upload");
	const good = await photoOf(browser, receiptFrom("Lantern Market", 20));
	await app.pick([
		good,
		{ ...good, name: "the-same-again.jpg" },
		pdfOf(receiptFrom("Saffron Corner", 18)),
		await photoOf(browser, receiptFrom("Torn", 17, { fails: true })),
		{ name: "a-note.txt", mimeType: "text/plain", buffer: Buffer.from("Hi") },
	]);
	await expect(app.ticketOf("Lantern Market")).toBeVisible({ timeout: 15_000 });
	await expect(app.ticketOf("Saffron Corner")).toBeVisible();
	// The torn one and the note, each with what can be done about it.
	await expect(page.locator('a[href*="#see-photo"]')).toHaveCount(2);

	await app.goTo("/to-review");
	await expect(app.tickets).toHaveCount(2);

	// A photo that waits already takes no second scan.
	await app.open("/upload");
	await app.pick([good]);
	await expect(app.ticketOf("Lantern Market")).toBeVisible();
	await app.goTo("/to-review");
	await expect(app.tickets).toHaveCount(2);
});

test("reads receipts that come by email", async ({ app, browser, page }) => {
	await app.register();
	await page.getByRole("main").getByRole("button", { name: /email/i }).click();
	const address = page.getByText(/^receipts\+\S+@in\.example\.com$/);
	await expect(address).toBeVisible();
	await forwardEmail(page, await address.innerText(), [
		await photoOf(browser, receiptFrom("Mail Market", 12)),
		pdfOf(receiptFrom("Saffron Corner", 11)),
	]);
	await expect(async () => {
		await app.open("/to-review");
		await expect(app.tickets).toHaveCount(2, { timeout: 500 });
	}).toPass({ timeout: 15_000 });
});

test("keeps going without a connection", async ({
	app,
	browser,
	context,
	page,
}) => {
	await app.register();
	// The other pages' code comes a moment after the first page.
	await expect(
		page.locator("link[rel=modulepreload][href*=prices]"),
	).not.toHaveCount(0);
	await page.waitForLoadState("networkidle");
	await context.setOffline(true);
	for (const path of ["/prices", "/receipts", "/to-review"]) {
		await app.goTo(path);
		await expect(page.getByRole("heading").first()).toBeVisible();
	}
	await context.setOffline(false);

	await app.open("/upload");
	const photo = await photoOf(browser, receiptFrom("Lantern Market", 20));
	await context.setOffline(true);
	await app.pick([photo]);
	await expect(page.locator('a[href*="#see-photo"]')).toBeVisible();
	await context.setOffline(false);
	// By itself, once the connection is back.
	await expect(app.ticketOf("Lantern Market")).toBeVisible({ timeout: 15_000 });
});

test("sends a photo by itself after a weak signal", async ({
	app,
	browser,
	page,
}) => {
	await app.register();
	const photo = await photoOf(browser, receiptFrom("Lantern Market", 20));
	// The browser believes it is online, and nothing it asks for arrives.
	await app.open("/upload");
	await page.route("**/*", (route) => route.abort("internetdisconnected"));
	await app.pick([photo]);
	await expect(page.locator('a[href*="#see-photo"]')).toBeVisible();
	await page.waitForTimeout(1_000);
	await page.unroute("**/*");
	await page.evaluate(() => window.dispatchEvent(new Event("online")));
	await expect(app.ticketOf("Lantern Market")).toBeVisible({ timeout: 15_000 });
});

test("goes on with photos that a closed page left behind", async ({
	app,
	browser,
	context,
	page,
}) => {
	await app.register();
	await app.open("/upload");
	const photos = [
		await photoOf(browser, receiptFrom("Lantern Market", 20)),
		await photoOf(browser, receiptFrom("Saffron Corner", 18)),
	];
	// Uploads that never end, until the page is closed.
	const uploads = /^https:\/\/api\.cloudinary\.com\//;
	let asked = 0;
	await context.route(uploads, () => {
		asked += 1;
	});
	await app.pick(photos);
	await expect.poll(() => asked).toBe(2);
	await page.goto("/privacy");
	await context.unroute(uploads);

	await app.open("/upload");
	await expect(app.ticketOf("Lantern Market")).toBeVisible({ timeout: 15_000 });
	await expect(app.ticketOf("Saffron Corner")).toBeVisible();
	await app.goTo("/to-review");
	await expect(app.tickets).toHaveCount(2);
});
