import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { type ComponentType, createElement } from "react";
import { prerender } from "react-dom/static";
import { createRoutesStub, RouterContextProvider } from "react-router";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import type { ExtractedReceipt } from "~/lib/openai.server";
import routes from "~/routes";

/**
 * What a demo visitor can reach, checked against the real route table, Better
 * Auth and a (temporary, local) database. The promise is about what ends up in
 * the database, so only the outgoing email is stubbed.
 */

const directory = mkdtempSync(join(tmpdir(), "demo-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Before anything imports db/config.ts, which resolves the target once.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";
// Email intake on, so opening To review would create an address.
process.env.RESEND_API_KEY = "test";
process.env.RESEND_WEBHOOK_SECRET = "test";
process.env.INBOUND_EMAIL_DOMAIN = "in.example.test";
process.env.BETTER_AUTH_URL = "http://localhost";
// Only to build image URLs; nothing here uploads.
process.env.CLOUDINARY_CLOUD_NAME = "test";
process.env.CLOUDINARY_API_KEY = "test";
process.env.CLOUDINARY_API_SECRET = "test";

const { sendResetEmail } = vi.hoisted(() => ({
	sendResetEmail: vi.fn(async () => undefined),
}));
vi.mock("~/lib/email.server", () => ({ sendResetEmail }));

type RouteModule = {
	loader?: (args: unknown) => Promise<unknown>;
	action?: (args: unknown) => Promise<unknown>;
	middleware?: unknown[];
	default?: ComponentType;
};

const modules = import.meta.glob<RouteModule>("../routes/**/*.{ts,tsx}");

function load(file: string): Promise<RouteModule> {
	const module = modules[`../${file}`];
	if (!module) throw new Error(`No route module at ${file}`);
	return module();
}

const APP_LAYOUT = "routes/app/layout.tsx";
const appPages = (
	routes.find((route) => route.file === APP_LAYOUT)?.children ?? []
).map((route) => route.file);

let demo: typeof import("~/lib/demo.server");
let requireUser: typeof import("~/lib/require-user.server").requireUser;
let auth: typeof import("~/lib/auth.server").auth;
let userContext: typeof import("~/lib/context").userContext;
let demoCookie: string;

/** The `name=value` a browser would send back for a `Set-Cookie`. */
function asCookie(setCookie: string): string {
	return setCookie.split(";")[0];
}

function request(path: string, init: RequestInit = {}, cookie = demoCookie) {
	const headers = new Headers(init.headers);
	headers.set("Cookie", cookie);
	return new Request(`http://localhost${path}`, { ...init, headers });
}

async function tableNames(client: Client): Promise<string[]> {
	const { rows } = await client.execute(
		"select name from sqlite_master where type = 'table' order by name",
	);
	return rows.map(({ name }) => String(name));
}

/** Every row of every table, to compare before and after. */
async function snapshot(): Promise<string> {
	const client = createClient({ url: databaseUrl });
	const contents: Record<string, unknown> = {};
	for (const name of await tableNames(client)) {
		const { rows } = await client.execute(`select * from "${name}"`);
		contents[name] = rows;
	}
	client.close();
	return JSON.stringify(contents);
}

/** Empties every table, so no test sees what another one left behind. */
async function emptyDatabase(): Promise<void> {
	const client = createClient({ url: databaseUrl });
	const deletes = (await tableNames(client)).map(
		(name) => `delete from "${name}";`,
	);
	// Off for this connection only, so the tables can go in any order.
	await client.executeMultiple(
		`pragma foreign_keys = off; ${deletes.join(" ")}`,
	);
	client.close();
}

function post(file: string, fields: Record<string, string>, cookie = "") {
	return outcome(async () =>
		(await load(file)).action?.({
			request: request(
				"/",
				{ method: "POST", body: new URLSearchParams(fields) },
				cookie,
			),
		}),
	);
}

/** A one-item receipt bought today. */
function receiptFor(rawName: string, productType: string): ExtractedReceipt {
	return {
		store: { name: "Corner Store", address: null },
		receipt: {
			transactionDate: new Date().toISOString().slice(0, 10),
			totalPaidCents: 100,
			currency: "EUR",
			items: [
				{
					rawName,
					productType,
					category: "PRODUCE",
					subcategory: "Fresh Fruit",
					quantity: 1,
					unit: "pieces",
					unitPriceCents: 100,
					grossPriceCents: 100,
					discountCents: 0,
					totalPriceCents: 100,
					taxClass: "A",
					taxRatePercent: 6,
					pantryRelevant: true,
				},
			],
		},
	};
}

async function outcome(run: () => unknown): Promise<unknown> {
	try {
		return await run();
	} catch (thrown) {
		return thrown;
	}
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	demo = await import("~/lib/demo.server");
	({ requireUser } = await import("~/lib/require-user.server"));
	({ auth } = await import("~/lib/auth.server"));
	({ userContext } = await import("~/lib/context"));
	demoCookie = asCookie(await demo.startDemoCookie());
});

// Every test starts from the sample account alone, with nothing saved in it.
beforeEach(async () => {
	await emptyDatabase();
	const { db, schema } = await import("../../db");
	await db
		.insert(schema.user)
		.values({ id: demo.DEMO_USER.id, email: demo.DEMO_USER.email });
	sendResetEmail.mockClear();
});

afterEach(() => {
	vi.restoreAllMocks();
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

describe("opening the demo", () => {
	it("loads the samples on a preview, which has its own database", async () => {
		vi.stubEnv("VERCEL_ENV", "preview");
		await emptyDatabase();
		const { loader } = await load("routes/demo.ts");
		const response = await loader?.({ request: request("/demo", {}, "") });
		expect(response).toMatchObject({ status: 302 });
		expect(await demo.demoIsLoaded()).toBe(true);
		vi.unstubAllEnvs();
	});

	it("answers 404 until the sample account is loaded", async () => {
		await emptyDatabase();
		const { loader } = await load("routes/demo.ts");
		const response = await outcome(() =>
			loader?.({ request: request("/demo", {}, "") }),
		);
		expect(response).toMatchObject({ status: 404 });
	});

	it("sets the cookie and opens the dashboard with a full page load", async () => {
		const { loader } = await load("routes/demo.ts");
		const response = await loader?.({ request: request("/demo", {}, "") });
		if (!(response instanceof Response)) throw new Error("expected a redirect");

		expect(response.headers.get("location")).toBe("/dashboard");
		expect(response.headers.get("x-remix-reload-document")).toBe("true");
		const cookie = asCookie(response.headers.get("set-cookie") ?? "");
		await expect(requireUser(request("/dashboard", {}, cookie))).resolves.toBe(
			demo.DEMO_USER,
		);
	});

	it("expires the cookie on exit", async () => {
		const { action } = await load("routes/demo.ts");
		const response = await action?.({
			request: request("/demo", { method: "POST" }),
		});
		if (!(response instanceof Response)) throw new Error("expected a redirect");

		expect(response.headers.get("location")).toBe("/");
		expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
	});
});

describe("who a request acts as", () => {
	it("still sends a guest without the cookie to sign in", async () => {
		const thrown = await outcome(() =>
			requireUser(request("/dashboard", {}, "")),
		);
		expect(thrown).toMatchObject({ status: 302 });
	});

	it("ignores a cookie with any other value", async () => {
		const other = Buffer.from('"user-1"').toString("base64");
		const thrown = await outcome(() =>
			requireUser(request("/dashboard", {}, `demo=${other}`)),
		);
		expect(thrown).toMatchObject({ status: 302 });
	});

	it("lets a real session win over the cookie, for reads and writes", async () => {
		const { headers, response } = await auth.api.signUpEmail({
			body: { name: "Ada", email: "ada@example.test", password: "password1" },
			returnHeaders: true,
		});
		const session = headers.getSetCookie().map(asCookie).join("; ");

		for (const method of ["GET", "POST"]) {
			const user = await requireUser(
				request("/dashboard", { method }, `${demoCookie}; ${session}`),
			);
			expect(user.id).toBe(response.user.id);
		}
	});

	it("ends the demo on sign up, sign in and sign out", async () => {
		const fields = {
			name: "Bo",
			email: "bo@example.test",
			password: "password1",
		};
		let session = "";
		for (const [file, to] of [
			["routes/auth/register.tsx", "/dashboard"],
			["routes/auth/login.tsx", "/dashboard"],
			["routes/logout.ts", "/"],
		]) {
			const response = await post(file, fields, `${demoCookie}; ${session}`);
			expect(response).toMatchObject({ status: 302 });
			if (!(response instanceof Response)) throw new Error("unreachable");
			expect(response.headers.get("location")).toBe(to);
			const cookies = response.headers.getSetCookie();
			expect(cookies.some((c) => /^demo=.*Max-Age=0/.test(c))).toBe(true);
			// Better Auth's own cookies still ride along.
			expect(cookies.length).toBeGreaterThan(1);
			session = cookies.map(asCookie).join("; ");
		}
	});

	it("never emails or registers the sample account's address", async () => {
		const typed = demo.DEMO_USER.email.toUpperCase();
		const reset = await post("routes/auth/forgot-password.tsx", {
			email: typed,
		});
		// Answered like any other address.
		expect(reset).toMatchObject({ data: { sentTo: typed } });
		expect(sendResetEmail).not.toHaveBeenCalled();

		const signUp = await post("routes/auth/register.tsx", {
			name: "Eve",
			email: typed,
			password: "password1",
		});
		expect(signUp).toMatchObject({ init: { status: 422 } });

		// The same form does send for a real account, so the check above bites.
		await auth.api.signUpEmail({
			body: { name: "Bo", email: "bo@example.test", password: "password1" },
		});
		await post("routes/auth/forgot-password.tsx", { email: "bo@example.test" });
		expect(sendResetEmail).toHaveBeenCalledOnce();
	});
});

describe("the demo is read-only", () => {
	it.each(["POST", "PUT", "PATCH", "DELETE"])("refuses %s", async (method) => {
		const thrown = await outcome(() =>
			requireUser(request("/receipts/any", { method })),
		);
		expect(thrown).toMatchObject({ init: { status: 403 } });
	});

	it("puts that check in front of every app page", async () => {
		const { requireUserMiddleware } = await import(
			"~/lib/auth-middleware.server"
		);
		const layout = await load(APP_LAYOUT);
		expect(layout.middleware).toContain(requireUserMiddleware);
		expect(appPages).toContain("routes/upload.tsx");
	});

	it("knows every action that check doesn't cover", async () => {
		// Actions outside the app layout never meet its middleware. A new one
		// belongs here only once a demo visitor posting to it is known to be safe.
		const outside = routes
			.filter((route) => route.file !== APP_LAYOUT)
			.flatMap((route) => [route, ...(route.children ?? [])])
			.map((route) => route.file);
		const withAction: string[] = [];
		for (const file of outside) {
			if ((await load(file)).action) withAction.push(file);
		}
		expect(withAction.sort()).toEqual([
			"routes/account.delete.ts", // calls `requireUser`, which refuses writes
			"routes/api/auth.ts", // needs a session
			"routes/api/check-duplicate.ts", // needs a session, tested below
			"routes/api/inbound-email-continue.ts", // needs a one-time key
			"routes/api/inbound-email.ts", // needs the webhook's signature
			"routes/api/scan-receipt.ts", // needs a session
			"routes/auth/forgot-password.tsx", // the guest auth pages
			"routes/auth/login.tsx",
			"routes/auth/register.tsx",
			"routes/auth/reset-password.tsx",
			"routes/demo.ts", // sets this visitor's cookie only
			"routes/logout.ts", // needs a session to end
			"routes/receipts.undo.ts", // calls `requireUser`, which refuses writes
			"routes/resources.email-seen.tsx", // sets this visitor's cookie only
			"routes/resources.receipts-address.ts", // calls `requireUser`, which refuses writes
			"routes/resources.theme.tsx", // sets this visitor's cookie only
			"routes/to-review.undo.ts", // calls `requireUser`, which refuses writes
		]);
		// Imports every route module, slow on a busy machine.
	}, 20_000);

	it("gives no upload ticket and spends no quota", async () => {
		const before = await snapshot();
		const { action } = await load("routes/api/check-duplicate.ts");
		const response = await action?.({
			request: request("/api/check-duplicate", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ hash: "a".repeat(64), fileType: "jpeg" }),
			}),
		});
		expect(response).toMatchObject({ status: 401 });
		await expect((response as Response).json()).resolves.toEqual({
			error: "Couldn't check this receipt. Sign in again.",
		});
		expect(await snapshot()).toBe(before);
	});
});

describe("what the demo pages load", () => {
	const OTHER_NAME = "Private Fruit";
	let receiptId = "";
	let token = "";

	beforeEach(async () => {
		const { db, schema } = await import("../../db");
		const { persistExtractedReceipts } = await import("~/lib/receipts.server");
		const { setPendingReceipt } = await import("~/lib/pending-receipt.server");
		const source = {
			publicId: "receipts/x/y.jpg",
			filename: "receipt.jpg",
			contentType: "image/jpeg",
		};
		await db
			.insert(schema.user)
			.values({ id: "other", email: "other@example.test" });
		// The other account names BANANA first, which teaches the shared alias.
		await persistExtractedReceipts(
			[{ data: receiptFor("BANANA", OTHER_NAME), source }],
			"other",
		);
		await persistExtractedReceipts(
			[{ data: receiptFor("APPLE", "Apple"), source }],
			demo.DEMO_USER.id,
		);
		const saved = await db.query.receipts.findFirst({
			where: eq(schema.receipts.userId, demo.DEMO_USER.id),
		});
		receiptId = saved?.id ?? "";
		token = await setPendingReceipt({
			userId: demo.DEMO_USER.id,
			filename: "banana.jpg",
			cloudinaryPublicId: "receipts/demo/z.jpg",
			contentType: "image/jpeg",
			extracted: receiptFor("BANANA", "Banana"),
		});
		// Two receipts to review and two failed emails, so To review has
		// everything it can offer: bulk discard, Dismiss all and Retry.
		await setPendingReceipt({
			userId: demo.DEMO_USER.id,
			filename: "apple.jpg",
			cloudinaryPublicId: "receipts/demo/w.jpg",
			contentType: "image/jpeg",
			extracted: receiptFor("APPLE", "Apple"),
		});
		await db.insert(schema.inboundEmails).values(
			[demo.DEMO_USER.id, "other"].flatMap((userId) =>
				["1", "2"].map((n) => ({
					id: `${userId}-${n}`,
					userId,
					providerEmailId: `${userId}-${n}`,
					from: "store@example.test",
					status: "failed" as const,
				})),
			),
		);
	});

	/** Runs a page's loader as the demo visitor; a throw or redirect fails. */
	async function open(
		file: string,
		search = "",
		cookie = demoCookie,
		user = demo.DEMO_USER,
	) {
		const context = new RouterContextProvider();
		context.set(userContext, user);
		const result = await (await load(file)).loader?.({
			request: request(`/to-review${search}`, {}, cookie),
			params: { id: receiptId },
			context,
		});
		expect(result).not.toBeInstanceOf(Response);
		return result;
	}

	it.each([
		APP_LAYOUT,
		...appPages,
	])("%s writes nothing, and shows nothing another account typed", async (file) => {
		const before = await snapshot();
		const { db, schema } = await import("../../db");
		const added = await db.query.productTypes.findFirst({
			where: eq(schema.productTypes.name, OTHER_NAME),
		});
		if (!added) throw new Error("The other account's product wasn't saved.");
		const loaded = await open(
			file,
			`?token=${token}&edit&productType=${added.id}`,
		);
		expect(JSON.stringify(loaded)).not.toContain(OTHER_NAME);
		expect(await snapshot()).toBe(before);
	});

	it("offers no other account's added products while reviewing", async () => {
		expect(
			await open("routes/to-review.receipt.tsx", `?token=${token}`),
		).toMatchObject({
			data: {
				addedProducts: { "PRODUCE:fresh-fruit": ["Apple"] },
				extracted: { receipt: { items: [{ productType: "Banana" }] } },
			},
		});
	});

	/** A page inside the app layout as `user` sees it, from its real loaders. */
	async function render(
		file: string,
		user = demo.DEMO_USER,
		{ isEditing = true }: { isEditing?: boolean } = {},
	) {
		const { db, schema } = await import("../../db");
		const pending = await db.query.pendingReceipts.findFirst({
			where: eq(schema.pendingReceipts.userId, user.id),
		});
		const search = `?token=${pending?.id}${isEditing ? "&edit" : ""}`;
		const loaderData: Record<string, unknown> = {};
		const routeId = (name: string) => name.replace(/\.tsx$/, "");
		for (const name of [APP_LAYOUT, file]) {
			const loaded = await open(name, search, demoCookie, user);
			// `data()` wraps the payload; a plain return is the payload.
			loaderData[routeId(name)] =
				loaded && typeof loaded === "object" && "init" in loaded
					? (loaded as unknown as { data: unknown }).data
					: loaded;
		}
		const Stub = createRoutesStub([
			{
				id: routeId(APP_LAYOUT),
				Component: (await load(APP_LAYOUT)).default,
				children: [
					{
						id: routeId(file),
						path: "*",
						Component: (await load(file)).default,
					},
				],
			},
		]);
		// Waits for the parts a page loads on their own, as the server does.
		const { prelude } = await prerender(
			createElement(Stub, {
				initialEntries: [`/page${search}`],
				hydrationData: { loaderData },
			}),
		);
		return new Response(prelude).text();
	}

	/** Where each POST form on the page goes; one with no action is the page's own. */
	function postTargets(html: string): string[] {
		return [...html.matchAll(/<form\b[^>]*>/g)]
			.map(([tag]) => tag)
			.filter((tag) => /method="post"/i.test(tag))
			.map((tag) => /action="([^"]*)"/.exec(tag)?.[1] ?? "");
	}

	const REFUSED =
		/>(?:Edit|Delete|Discard|Discard receipt|Discard several|Save|Save changes|Later|Dismiss \d+ emails|Dismiss email|Try again|Replace address|Sign out)<|Discard this receipt/g;

	it.each(appPages)("%s shows no control the demo refuses", async (file) => {
		const html = await render(file);
		expect(html).toContain("You&#x27;re viewing sample receipts");
		expect(html.match(REFUSED)).toBeNull();
		// The account menu opens in the browser: `shell/account-menu.test.tsx`.
		expect([...new Set(postTargets(html))]).toEqual(["/demo"]);
		// The sample account's address and scan allowance.
		expect(html).not.toContain(demo.DEMO_USER.email);
		expect(html).not.toMatch(/scans left/);
		if (file === "routes/upload.tsx") expect(html).not.toContain("<input");
	});

	it("still shows those controls to someone signed in", async () => {
		const { db, schema } = await import("../../db");
		const { setPendingReceipt } = await import("~/lib/pending-receipt.server");
		const other = { ...demo.DEMO_USER, id: "other", email: "o@example.test" };
		for (const name of ["a", "b"]) {
			await setPendingReceipt({
				userId: other.id,
				filename: `${name}.jpg`,
				cloudinaryPublicId: `receipts/other/${name}.jpg`,
				contentType: "image/jpeg",
				extracted: receiptFor("APPLE", "Apple"),
			});
		}
		const saved = await db.query.receipts.findFirst({
			where: eq(schema.receipts.userId, other.id),
		});
		const demoReceiptId = receiptId;
		receiptId = saved?.id ?? "";
		try {
			for (const [file, label] of [
				["routes/to-review.tsx", "Discard several"],
				["routes/to-review.tsx", "Dismiss 2 emails"],
				["routes/to-review.receipt.tsx", ">Later<"],
				["routes/to-review.receipt.tsx", "Discard this receipt"],
				["routes/receipts.$id.tsx", "Edit the receipt from"],
				["routes/upload.tsx", 'type="file"'],
			]) {
				const html = await render(file, other);
				expect(html).toContain(label);
				expect(html).not.toContain("viewing sample receipts");
				expect(html).not.toContain("Exit demo");
			}
			const receipt = await render("routes/receipts.$id.tsx", other, {
				isEditing: false,
			});
			expect(receipt).toContain("Delete receipt");
			expect(receipt).toMatch(/href="[^"]+\?edit=1"/);
		} finally {
			receiptId = demoReceiptId;
		}
	});

	it("shows the plain receipt when ?edit is typed", async () => {
		expect(await open("routes/receipts.$id.tsx", "?edit")).toMatchObject({
			data: { isEditing: false },
		});
	});

	it("never announces emailed receipts, whose notice moves this browser's clock", async () => {
		const { setPendingReceipt } = await import("~/lib/pending-receipt.server");
		await setPendingReceipt({
			userId: demo.DEMO_USER.id,
			filename: "emailed.jpg",
			cloudinaryPublicId: "receipts/demo/emailed.jpg",
			contentType: "image/jpeg",
			source: "email",
			extracted: receiptFor("APPLE", "Apple"),
		});
		const context = new RouterContextProvider();
		context.set(userContext, demo.DEMO_USER);
		const { loader } = await load(APP_LAYOUT);
		expect(
			await loader?.({ request: request("/dashboard"), params: {}, context }),
		).toMatchObject({ demo: true, emailArrivals: null });
	});

	it("leaves this browser's email notice alone", async () => {
		expect(await open(APP_LAYOUT)).toMatchObject({ markEmailSeenAt: null });
	});
});

describe("with the sample receipts loaded", () => {
	const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

	async function newestReceipt() {
		const { db, schema } = await import("../../db");
		const row = await db.query.receipts.findFirst({
			where: eq(schema.receipts.userId, demo.DEMO_USER.id),
			orderBy: (table, { desc }) => [desc(table.transactionDate)],
		});
		if (!row) throw new Error("no sample receipts");
		return row;
	}

	beforeEach(async () => {
		const { seedDemo } = await import("~/lib/demo-data.server");
		await seedDemo(new Date(Date.now() - 5 * WEEK_MS));
	});

	it("still opens the demo when the dates can't be moved", async () => {
		const data = await import("~/lib/demo-data.server");
		vi.spyOn(data, "refreshDemoDates").mockRejectedValueOnce(new Error("busy"));
		const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
		await expect(requireUser(request("/dashboard"))).resolves.toBe(
			demo.DEMO_USER,
		);
		expect(logged).toHaveBeenCalled();
	});

	it("draws every receipt's picture, and writes nothing", async () => {
		const before = await snapshot();
		const context = new RouterContextProvider();
		context.set(userContext, demo.DEMO_USER);
		const { id } = await newestReceipt();
		const { db, schema } = await import("../../db");
		const { demoPictureUrl } = await import("~/lib/demo-picture.server");
		const saved = await db.query.receipts.findMany({
			where: eq(schema.receipts.userId, demo.DEMO_USER.id),
		});
		const urls = saved.map((receipt) => demoPictureUrl(receipt) ?? "");
		for (const [file, path] of [
			["routes/receipts.$id.tsx", `/receipts/${id}`],
			...[1, 2, 3, 4, 5].map((n) => [
				"routes/to-review.receipt.tsx",
				`/to-review/receipt?token=demo-review-${n}`,
			]),
		]) {
			const loaded = await (await load(file)).loader?.({
				request: request(path),
				params: { id },
				context,
			});
			const found = JSON.stringify(loaded).match(
				/\/resources\/demo-receipt\/[^"]+/g,
			);
			expect(found, file).not.toBeNull();
			urls.push(...(found ?? []));
			expect(JSON.stringify(loaded)).not.toContain("cloudinary.com");
		}
		// 180 saved, two sizes of the one opened, 5 to review.
		expect(urls).toHaveLength(187);

		const { loader } = await load("routes/resources.demo-receipt.ts");
		for (const url of urls) {
			const [anchor, name] = url.split("/").slice(-2);
			const response = await loader?.({ params: { anchor, id: name } });
			expect(response).toMatchObject({ status: 200 });
		}
		expect(
			await outcome(() =>
				loader?.({ params: { anchor: "2026-01-05", id: "other" } }),
			),
		).toMatchObject({ status: 404 });
		expect(await snapshot()).toBe(before);
	});

	it("brings old dates up to this week for an open demo cookie", async () => {
		// A process remembers that it did, so this one has to be new. Last in
		// the file: what loads after this no longer shares modules with the rest.
		vi.resetModules();
		const { requireUser } = await import("~/lib/require-user.server");
		const old = await newestReceipt();
		// Neither a guest nor a refused write moves them.
		await outcome(() => requireUser(request("/dashboard", {}, "")));
		await outcome(() => requireUser(request("/upload", { method: "POST" })));
		expect(await newestReceipt()).toEqual(old);

		// Never went through /demo.
		await requireUser(request("/dashboard"));
		const { transactionDate } = await newestReceipt();
		expect(transactionDate.getTime() - old.transactionDate.getTime()).toBe(
			5 * WEEK_MS,
		);

		const current = await snapshot();
		await requireUser(request("/dashboard"));
		expect(await snapshot()).toBe(current);
	});
});
