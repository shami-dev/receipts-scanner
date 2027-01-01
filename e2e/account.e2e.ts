import {
	countStoredFiles,
	emailedLink,
	expect,
	PASSWORD,
	test,
} from "./fixtures";
import { receiptFrom } from "./receipts";

test("signs up, signs out and comes back with a new password", async ({
	app,
	page,
}) => {
	await app.register();
	const menu = await app.openAccountMenu();
	await menu.locator('[action="/logout"] button').click();
	await page.waitForURL((url) => url.pathname === "/");

	// Nothing of the app shows any more.
	await page.goto("/receipts");
	await expect(page).toHaveURL(/\/login/);

	await app.signIn("not the password");
	await expect(page.getByRole("alert")).not.toBeEmpty();
	await expect(page).toHaveURL(/\/login/);

	await app.open("/forgot-password");
	await page.getByLabel("Email").fill(app.email);
	await page.keyboard.press("Enter");
	await expect.poll(() => emailedLink(app.email)).toContain("http");
	const link = await emailedLink(app.email);
	await app.open(link);
	await page.locator("[name=password]").fill("a new made-up password");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/done=1/);

	// The link works once, and the old password no more.
	await app.open(link);
	await expect(page.locator("[name=password]")).toHaveCount(0);
	await app.signIn(PASSWORD);
	await expect(page.getByRole("alert")).not.toBeEmpty();
	await app.signIn("a new made-up password");
	await expect(page).toHaveURL(/\/dashboard/);
});

test("deletes the account with everything in it", async ({ app, page }) => {
	await app.register();
	const upload = page.waitForRequest(/api\.cloudinary\.com/);
	await app.scan(receiptFrom("Lantern Market", 20));
	const [, userId = ""] =
		/receipts\/([\w-]+)\//.exec((await upload).postData() ?? "") ?? [];
	expect(await countStoredFiles(userId)).toBe(1);

	const menu = await app.openAccountMenu();
	await menu.getByRole("button", { name: "Your account" }).click();
	await menu.getByRole("button", { name: "Delete account" }).click();
	const password = menu.locator("[name=password]");
	await password.fill("not the password");
	await password.press("Enter");
	await expect(password).toHaveValue("");
	await password.fill(PASSWORD);
	await password.press("Enter");
	await page.waitForURL((url) => url.pathname === "/");
	expect(await countStoredFiles(userId)).toBe(0);

	await app.signIn(PASSWORD);
	await expect(page.getByRole("alert")).not.toBeEmpty();
});
