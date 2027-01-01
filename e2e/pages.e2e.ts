import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { receiptFrom } from "./receipts";

/** Has a heading and a main part, and nothing sticks out at the side. */
async function expectWhole(page: Page, path: string) {
	await expect(page.locator("main"), `main of ${path}`).toHaveCount(1);
	await expect(page.locator("h1"), `heading of ${path}`).toHaveCount(1);
	const isTooWide = await page.evaluate(
		() =>
			document.documentElement.scrollWidth >
			document.documentElement.clientWidth,
	);
	expect(isTooWide, `${path} is too wide`).toBe(false);
}

test("fits a small screen, signed out", async ({ app, page, isMobile }) => {
	if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
	for (const path of [
		"/",
		"/privacy",
		"/login",
		"/register",
		"/forgot-password",
		"/reset-password",
		"/no-such-page",
	]) {
		await app.open(path);
		await expectWhole(page, path);
	}
});

test("fits a small screen, signed in", async ({ app, page, isMobile }) => {
	if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
	const paths = ["/dashboard", "/prices", "/receipts", "/to-review", "/upload"];
	await app.register();
	for (const path of paths) {
		await app.open(path);
		await expectWhole(page, path);
	}
	await app.scan(
		receiptFrom("The Long Name Delicatessen and Bakery", 20),
		receiptFrom("Pennywren", 18),
	);
	await app.openReview("Pennywren");
	await expectWhole(page, "an open review");
	await app.save();
	for (const path of paths) {
		await app.open(path);
		await expectWhole(page, path);
	}
	await app.open("/receipts");
	await page.getByRole("link").filter({ hasText: "Pennywren" }).first().click();
	await page.waitForURL("**/receipts/*");
	await expectWhole(page, "a saved receipt");
});
