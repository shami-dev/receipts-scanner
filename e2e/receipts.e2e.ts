import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";
import { MILK, receiptFrom } from "./receipts";

test("checks, saves, edits, deletes and takes each back", async ({
	app,
	page,
}) => {
	await app.register();
	await app.scan(
		receiptFrom("Lantern Market", 20),
		receiptFrom("Pennywren", 18, { totalCents: 900 }),
	);

	// Put right what was misread, with a comma as on a Portuguese keyboard.
	await app.openReview("Lantern Market");
	await app.item("Milk").click();
	const total = page.getByLabel(/^Total/).first();
	await total.fill("1,15");
	await app.item("Milk").click();
	await expect(app.item("Milk")).toContainText("1.15");
	// An item added by mistake and left empty doesn't hold Save up.
	await page.getByRole("button", { name: "Add an item" }).first().click();
	await app.save();

	await app.undo.click();
	await expect(app.item("Milk")).toContainText("1.15");
	await app.save();
	await app.openReview("Pennywren");
	await app.save();

	await app.goTo("/receipts");
	await page.getByRole("link").filter({ hasText: "Pennywren" }).first().click();
	await page.waitForURL("**/receipts/*");
	await page.getByRole("link", { name: "Edit" }).click();
	await page.waitForURL("**?edit=1");
	await app.item("Bananas").click();
	await total.fill("5.56");
	await app.saveButton.click();
	await page.waitForURL((url) => !url.searchParams.has("edit"));
	await expect(page.getByRole("main")).toContainText("5.56");

	const list = page.locator(".files-list");
	await page
		.getByRole("button", { name: /^Delete/ })
		.first()
		.click();
	await expect(app.undo).toBeVisible();
	await app.open("/receipts");
	await expect(list).not.toContainText("Pennywren");
	await expect(list).toContainText("Lantern Market");
});

test("adds an item, or cancels it with nothing changed", async ({
	app,
	page,
}) => {
	await app.register();
	await app.scan(receiptFrom("Lantern Market", 20));
	await app.openReview("Lantern Market");
	const rows = page.locator(".review-slip li");
	await expect(rows).not.toHaveCount(0);
	const count = await rows.count();
	const add = page.getByRole("button", { name: "Add an item" });
	const submit = page.getByRole("button", { name: "Add item" });

	await add.click();
	await expect(page.getByLabel("Product")).toBeFocused();
	await expect(page.locator("[data-save-bar]")).not.toContainText("to check");
	await page.getByRole("button", { name: "Cancel" }).click();
	await expect(rows).toHaveCount(count);
	await expect(add).toBeFocused();

	// Left blank, it is no change to ask about.
	await add.click();
	await page.goBack();
	await page.waitForURL(/to-review$/);
	await expect(page.getByRole("dialog")).toHaveCount(0);

	await app.openReview("Lantern Market");
	await add.click();
	await page.getByLabel("Product").fill("banan");
	await page.keyboard.press("Enter");
	await submit.click();
	const total = page.getByLabel(/^Total, /);
	await expect(total).toBeFocused();
	await total.fill("1,20");
	await submit.click();
	await expect(rows).toHaveCount(count + 1);
	await expect(rows.last()).toContainText("1.20");
	await expect(add).toBeFocused();
	await app.save();
});

test("takes a deleted receipt back", async ({ app, page }) => {
	await app.register();
	await app.scan(receiptFrom("Lantern Market", 20));
	await app.openReview("Lantern Market");
	await app.save();
	await app.open("/receipts");
	await page.getByRole("link").filter({ hasText: "Lantern" }).first().click();
	await page.waitForURL("**/receipts/*");
	await page
		.getByRole("button", { name: /^Delete/ })
		.first()
		.click();
	await app.undo.click();
	await page.waitForURL("**/receipts/*");
	await app.open("/receipts");
	await expect(page.locator(".files-list")).toContainText("Lantern Market");
});

test("counts money given back on a store card as a discount", async ({
	app,
	page,
}) => {
	await app.register();
	// Items for 5.31, of which 1.06 was paid with it.
	await app.scan(receiptFrom("Lantern Market", 20, { cardBalanceCents: 106 }));
	await app.openReview("Lantern Market");
	await expect(page.locator(".slip-paid")).toContainText("4.25");
	await app.save();
	await app.open("/dashboard");
	await expect(page.getByRole("main")).toContainText("€4.25");
});

test("counts money loaded onto a store card as spending", async ({
	app,
	page,
}) => {
	await app.register();
	await app.scan(receiptFrom("Lantern Market", 20, { paidWithCard: true }));
	await app.openReview("Lantern Market");
	await expect(page.locator(".slip-paid")).toContainText("5.31");
	await app.save();
	await app.open("/dashboard");
	await expect(page.getByRole("main")).toContainText("€5.31");
});

test("says the same on every page", async ({ app, page }) => {
	await app.register();
	await app.scan(
		receiptFrom("Lantern Market", 20),
		receiptFrom("Pennywren", 18, { items: [{ ...MILK, cents: 125 }] }),
	);
	for (const store of ["Lantern Market", "Pennywren"]) {
		await app.openReview(store);
		await app.save();
	}

	// 5.31 and 1.25.
	await app.open("/dashboard");
	await expect(page.getByRole("main")).toContainText("€6.56");
	await app.open("/receipts");
	await expect(page.locator(".files-list")).toContainText("€6.56");

	// The same milk, cheaper in one of the stores.
	await app.open("/prices?q=milk");
	const found = page.getByRole("main");
	await expect(found).toContainText("0.95");
	await expect(found).toContainText("1.25");

	// A phone's header is out of the way while a price is looked up.
	await app.open("/dashboard");
	const menu = await app.openAccountMenu();
	await menu.getByRole("button", { name: "Your account" }).click();
	await menu.getByRole("button", { name: /^Export/ }).click();
	const download = page.waitForEvent("download");
	await menu.getByRole("button", { name: /^Export/ }).click();
	const csv = await readFile(await (await download).path(), "utf8");
	const [head = "", ...rows] = csv.replace("\uFEFF", "").trim().split(/\r?\n/);
	const paid = head.split(",").indexOf("Price paid");
	const cents = rows.map((row) =>
		Math.round(Number(row.split(",")[paid]) * 100),
	);
	expect(cents.reduce((sum, each) => sum + each, 0)).toBe(656);
});
