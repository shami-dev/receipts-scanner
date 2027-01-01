import { expect, test } from "./fixtures";
import { photoOf } from "./receipt-file";
import { receiptFrom } from "./receipts";

test("loads the next page anew after an update, once", async ({
	app,
	page,
}) => {
	await app.register();
	const loaded = await app.openOlder("/dashboard");
	await app.goTo("/prices");
	await expect.poll(() => loaded).toEqual(["/prices"]);
	await page.waitForLoadState("networkidle");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Prices");
	await app.goTo("/receipts");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Receipts");
	expect(loaded).toEqual(["/prices"]);
});

test("keeps a photo picked just after an update", async ({
	app,
	browser,
	page,
}) => {
	await app.register();
	const photo = await photoOf(browser, receiptFrom("Lantern Market", 20));
	const loaded = await app.openOlder("/dashboard");
	await app.pick([photo]);
	const ticket = app.ticketOf("Lantern Market");
	await expect(ticket).toBeVisible({ timeout: 15_000 });
	// The page looks again at what is left to review, and the ticket stays.
	await page.waitForLoadState("networkidle");
	await expect(ticket).toBeVisible();
	expect(loaded).toEqual([]);
	await app.goTo("/to-review");
	await expect.poll(() => loaded).toEqual(["/to-review"]);
});

test("keeps Undo for what is deleted just after an update", async ({
	app,
	page,
}) => {
	await app.register();
	await app.scan(receiptFrom("Lantern Market", 20));
	await app.openReview("Lantern Market");
	await app.save();
	await app.open("/receipts");
	await page.getByRole("link").filter({ hasText: "Lantern" }).first().click();
	await page.waitForURL("**/receipts/*");
	const loaded = await app.openOlder(new URL(page.url()).pathname);
	await page
		.getByRole("button", { name: /^Delete/ })
		.first()
		.click();
	await app.undo.click();
	await page.waitForURL("**/receipts/*");
	await app.goTo("/dashboard");
	await expect.poll(() => loaded).toEqual(["/dashboard"]);
});
