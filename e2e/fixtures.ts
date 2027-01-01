import { createHmac } from "node:crypto";
import { test as base, expect, type Page } from "@playwright/test";
import { type MadeUpReceipt, type PickedFile, photoOf } from "./receipt-file";

const port = Number(process.env.E2E_PORT ?? "5199");
const STAND_IN = `http://127.0.0.1:${port + 1}`;
export const PASSWORD = "a made-up password";

/**
 * What the tests do in the app, in one place. Where a button's words are needed
 * they are here, as short as they can be, so new wording changes this file and
 * not every test.
 */
export class App {
	readonly email: string;
	constructor(
		readonly page: Page,
		id: string,
	) {
		this.email = `sam-${id}@example.com`;
	}

	/** Opens a page, and waits until its buttons work. */
	async open(path: string) {
		await this.page.goto(path);
		await this.page.waitForLoadState("networkidle");
	}

	/**
	 * Opens a page as it stays open across an update: the same code under an
	 * older version's name. Gives the pages loaded anew from then on.
	 */
	async openOlder(path: string): Promise<string[]> {
		const scripts = "**/assets/*.js";
		await this.page.route(scripts, async (route) => {
			const response = await route.fetch();
			const code = await response.text();
			const body = code.replaceAll("built-locally", "an-older-build");
			await route.fulfill({ response, body });
		});
		await this.open(path);
		await this.page.unroute(scripts);
		const loaded: string[] = [];
		this.page.on("request", (request) => {
			if (!request.isNavigationRequest()) return;
			loaded.push(new URL(request.url()).pathname);
		});
		return loaded;
	}

	async register() {
		await this.open("/register");
		await this.page.getByLabel("Name").fill("Sam");
		await this.page.getByLabel("Email").fill(this.email);
		await this.page.locator("[name=password]").fill(PASSWORD);
		await this.page.keyboard.press("Enter");
		await this.page.waitForURL("**/dashboard");
	}

	async signIn(password: string) {
		await this.open("/login");
		await this.page.getByLabel("Email").fill(this.email);
		await this.page.locator("[name=password]").fill(password);
		await this.page.keyboard.press("Enter");
	}

	/** Goes to another of the app's pages with its menu. */
	async goTo(path: string) {
		await this.page
			.getByRole("navigation", { name: "Pages" })
			.locator(`a[href="${path}"]`)
			.click();
		await this.page.waitForURL((url) => url.pathname.startsWith(path));
	}

	async openAccountMenu() {
		await this.page.getByRole("button", { name: "Sam", exact: true }).click();
		return this.page.getByRole("dialog");
	}

	async pick(files: PickedFile[]) {
		await this.page
			.locator("input[type=file][accept*=pdf][accept*=png]")
			.setInputFiles(files);
	}

	/** The receipts that are read, as links to their reviews. */
	get tickets() {
		return this.page
			.getByRole("main")
			.locator('a[href*="receipt?token="] >> visible=true');
	}

	/** Uploads photos of these receipts, and waits until all of them are read. */
	async scan(...receipts: MadeUpReceipt[]) {
		const browser = this.page.context().browser();
		if (!browser) throw new Error("No browser to draw the photos in");
		await this.open("/upload");
		await this.pick(
			await Promise.all(receipts.map((receipt) => photoOf(browser, receipt))),
		);
		for (const { store } of receipts) {
			await expect(this.ticketOf(store)).toBeVisible({ timeout: 15_000 });
		}
	}

	ticketOf(store: string) {
		return this.page
			.getByRole("main")
			.getByRole("link")
			.filter({ hasText: store })
			.filter({ hasText: "€" });
	}

	async openReview(store: string) {
		await this.open("/to-review");
		await this.ticketOf(store).click();
		await this.page.waitForURL("**/to-review/receipt?**");
	}

	/** Saves the review that is open, and waits until it is left. */
	async save() {
		const before = this.page.url();
		await this.saveButton.click();
		await this.page.waitForURL((url) => url.href !== before);
	}

	get saveButton() {
		return this.page.locator("[data-save-bar]").getByRole("button").last();
	}

	/** One of the lines of the receipt that is open. */
	item(name: string) {
		return this.page.getByRole("button", { name: new RegExp(`^${name}\\b`) });
	}

	get undo() {
		return this.page.getByRole("button", { name: "Undo" });
	}
}

async function fromStandIn<T>(path: string): Promise<T> {
	const response = await fetch(`${STAND_IN}${path}`);
	return (await response.json()) as T;
}

/** The link in the last email that the app sent there. */
export async function emailedLink(to: string): Promise<string> {
	const mails = await fromStandIn<{ to: string[]; text: string }[]>("/mails");
	const mail = mails.filter((sent) => sent.to.includes(to)).at(-1);
	return mail?.text.match(/http\S+/)?.[0] ?? "";
}

/** How many photos and PDFs are stored under this account's id. */
export async function countStoredFiles(userId: string): Promise<number> {
	const keys = await fromStandIn<string[]>("/files");
	return keys.filter((key) => key.includes(`/${userId}/`)).length;
}

/** Forwards an email with these files to a receipts address, as Resend would. */
export async function forwardEmail(
	page: Page,
	to: string,
	files: PickedFile[],
): Promise<void> {
	const id = crypto.randomUUID();
	await fetch(`${STAND_IN}/receive/${id}`, {
		method: "POST",
		body: JSON.stringify(
			files.map(({ name, mimeType, buffer }) => ({
				filename: name,
				contentType: mimeType,
				base64: buffer.toString("base64"),
			})),
		),
	});
	const now = new Date();
	const data = {
		email_id: id,
		created_at: now.toISOString(),
		from: "Shop <shop@example.com>",
		to: [to],
		subject: "Your receipt",
		attachments: [],
	};
	const body = JSON.stringify({
		type: "email.received",
		created_at: now.toISOString(),
		data,
	});
	const sentAt = String(Math.floor(now.getTime() / 1000));
	// The secret that `start.ts` gives the app, without its prefix.
	const key = Buffer.from("bWFkZS11cC1zZWNyZXQ=", "base64");
	const signature = createHmac("sha256", key)
		.update(`${id}.${sentAt}.${body}`)
		.digest("base64");
	const response = await page.request.post("/api/inbound-email", {
		headers: {
			"content-type": "application/json",
			"svix-id": id,
			"svix-timestamp": sentAt,
			"svix-signature": `v1,${signature}`,
		},
		data: body,
	});
	expect(response.status()).toBe(200);
}

/** `app` is a new visitor, and fails the test if a page breaks on the way. */
export const test = base.extend<{ app: App }>({
	app: async ({ page, context, baseURL }, use) => {
		const id = crypto.randomUUID().slice(0, 8);
		// Sign-ups are limited by address, and here all would come from one.
		await context.route(`${baseURL}/**`, (route) =>
			route.continue({
				headers: { ...route.request().headers(), "x-real-ip": id },
			}),
		);
		await context.route(
			/^https:\/\/(api|res)\.cloudinary\.com\//,
			async (route) => {
				const { pathname, search } = new URL(route.request().url());
				const response = await route
					.fetch({ url: `${STAND_IN}${pathname}${search}` })
					.catch(() => null);
				// The page may be gone by now, and the answer with it.
				await (response ? route.fulfill({ response }) : route.abort()).catch(
					() => undefined,
				);
			},
		);
		const broken: string[] = [];
		page.on("pageerror", (error) => broken.push(error.message));
		page.on("response", (response) => {
			if (response.status() >= 500) broken.push(`500 ${response.url()}`);
		});
		await use(new App(page, id));
		expect(broken).toEqual([]);
	},
});
export { expect };
