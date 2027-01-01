import { createServer, type IncomingMessage } from "node:http";

/**
 * Stands in for the three services the app talks to, so the end-to-end tests
 * need no keys, cost nothing and never touch a real account: Cloudinary keeps
 * the files, OpenAI reads them and Resend sends the emails.
 *
 * The app's own code for each runs unchanged. `redirect.mjs` sends the server's
 * requests here, and `fixtures.ts` the browser's.
 *
 * It "reads" a receipt by looking at what `receipt-file.ts` wrote behind the
 * picture, so a test decides what a scan finds, or that it fails.
 */

type StoredFile = { data: Buffer; contentType: string };
type Mail = { to: string[]; subject: string; text: string };
type Attachment = { filename: string; contentType: string; base64: string };

const files = new Map<string, StoredFile>();
const mails: Mail[] = [];
const received = new Map<string, Attachment[]>();
/** What each printed name is, as the last receipt that had it said. */
const products = new Map<string, string>();

const MARK = Buffer.from("\n%%MADE-UP-RECEIPT%%");
/** Shown for a PDF's preview: Cloudinary draws its first page, this doesn't. */
const PAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#fff"/><text x="300" y="120" font-size="36" text-anchor="middle">PDF</text></svg>`;

class Refusal extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk);
	return Buffer.concat(chunks);
}

/** A file's key: an image and a raw file can have the same id. */
const keyOf = (type: string, id: string) => `${type}:${id}`;

const SIGNATURES: [string, string][] = [
	["image/jpeg", "ffd8ff"],
	["image/png", "89504e47"],
	["application/pdf", "25504446"],
];

function contentTypeOf(data: Buffer): string {
	const start = data.subarray(0, 4).toString("hex");
	const known = SIGNATURES.find(([, bytes]) => start.startsWith(bytes));
	return known?.[0] ?? "application/octet-stream";
}

/* ---------- Cloudinary ---------- */

async function cloudinary(
	method: string,
	url: URL,
	body: () => Promise<FormData>,
): Promise<unknown> {
	const [, , , ...path] = url.pathname.split("/").map(decodeURIComponent);

	if (path[0] === "resources") {
		const [, type, , ...rest] = path;
		const id = rest.join("/");
		if (id) {
			if (!files.has(keyOf(type, id))) throw new Refusal(404, "Not found");
			return { public_id: id };
		}
		const prefix = keyOf(type, url.searchParams.get("prefix") ?? "");
		return {
			resources: [...files.keys()]
				.filter((key) => key.startsWith(prefix))
				.map((key) => ({ public_id: key.slice(type.length + 1) })),
		};
	}

	const [type, step] = path;
	if (method === "GET" && step === "download") {
		const file = files.get(
			keyOf(type, url.searchParams.get("public_id") ?? ""),
		);
		if (!file) throw new Refusal(404, "Not found");
		return file;
	}
	const form = await body();
	const id = String(form.get("public_id"));
	if (step === "destroy") {
		const isGone = files.delete(keyOf(type, id));
		return { result: isGone ? "ok" : "not found" };
	}
	if (step === "upload") {
		const file = form.get("file");
		if (!(file instanceof File)) throw new Refusal(400, "No file");
		const data = Buffer.from(await file.arrayBuffer());
		const storedId = type === "raw" ? `${id}.pdf` : id;
		files.set(keyOf(type, storedId), {
			data,
			contentType: contentTypeOf(data),
		});
		return { public_id: storedId };
	}
	throw new Refusal(404, `Nothing stands in for ${method} ${url.pathname}`);
}

/** A stored file as a picture, whatever size was asked for. */
function delivered(url: URL): StoredFile {
	const path = decodeURIComponent(url.pathname);
	const type = path.split("/")[2];
	const id = path.slice(path.indexOf("receipts/"));
	const file =
		files.get(keyOf(type, id)) ??
		files.get(keyOf(type, id.replace(/\.jpg$/, "")));
	if (!file) throw new Refusal(404, "Not found");
	return type === "image" && file.contentType === "application/pdf"
		? { data: Buffer.from(PAGE), contentType: "image/svg+xml" }
		: file;
}

/* ---------- OpenAI ---------- */

type Asked = {
	input: {
		content:
			| string
			| { type: string; image_url?: string; file_data?: string }[];
	}[];
};

async function openai(asked: Asked): Promise<unknown> {
	const { content } = asked.input[0];
	const answer =
		typeof content === "string" ? classify(content) : await read(content);
	return {
		id: "resp_made_up",
		object: "response",
		status: "completed",
		output: [
			{
				id: "msg_made_up",
				type: "message",
				role: "assistant",
				status: "completed",
				content: [
					{
						type: "output_text",
						text: JSON.stringify(answer),
						annotations: [],
					},
				],
			},
		],
	};
}

async function read(
	content: { image_url?: string; file_data?: string }[],
): Promise<unknown> {
	const part = content.find(
		({ image_url, file_data }) => image_url ?? file_data,
	);
	const address = part?.image_url ?? part?.file_data ?? "";
	const data = Buffer.from(address.slice(address.indexOf(",") + 1), "base64");
	const at = data.lastIndexOf(MARK);
	if (at === -1) throw new Refusal(400, "This file says nothing");
	const written = JSON.parse(data.subarray(at + MARK.length).toString());
	for (const [name, product] of Object.entries<string>(written.products)) {
		products.set(name, product);
	}
	await new Promise((resolve) => setTimeout(resolve, written.takesMs ?? 0));
	if (written.fails) throw new Refusal(400, "Told to fail");
	return written.receipt;
}

function classify(prompt: string): unknown {
	const list = prompt.slice(prompt.lastIndexOf("\nItems ("));
	const names = [...list.matchAll(/^\d+\. (.*)$/gm)].map(([, name]) => name);
	return {
		isPurchase: !names.includes("VOUCHER"),
		items: names.map((name) => ({
			product: products.get(name) ?? "",
			suggestedName: "",
			suggestedSubcategory: "",
		})),
	};
}

/* ---------- Resend ---------- */

function resend(
	method: string,
	url: URL,
	origin: string,
	body: string,
): unknown {
	if (method === "POST") {
		const { to, subject, text } = JSON.parse(body);
		mails.push({ to: [to].flat(), subject, text });
		return { id: `mail-${mails.length}` };
	}
	const [, , , id, kind] = url.pathname.split("/");
	const attachments = received.get(id) ?? [];
	if (kind !== "attachments") return { id, html: null, text: "", headers: {} };
	return {
		object: "list",
		has_more: false,
		data: attachments.map(({ filename, contentType, base64 }, index) => ({
			id: `${id}-${index}`,
			filename,
			content_type: contentType,
			content_disposition: "attachment",
			size: Buffer.from(base64, "base64").length,
			download_url: `${origin}/attachment/${id}/${index}`,
			expires_at: new Date(Date.now() + 3_600_000).toISOString(),
		})),
	};
}

/* ---------- The server ---------- */

const port = Number(process.env.STAND_IN_PORT);

createServer(async (request, response) => {
	const method = request.method ?? "GET";
	const origin = `http://127.0.0.1:${port}`;
	const url = new URL(request.url ?? "/", origin);
	const body = () => bodyOf(request);
	const form = async () => {
		// The Cloudinary SDK sends its deletes as a plain form.
		const headers = { "content-type": request.headers["content-type"] ?? "" };
		return new Response(new Uint8Array(await body()), { headers }).formData();
	};

	async function answer(): Promise<unknown> {
		const [, first, ...rest] = url.pathname.split("/");
		if (first === "v1_1") return cloudinary(method, url, form);
		if (first === "v1") return openai(JSON.parse(String(await body())));
		if (first === "emails") {
			return resend(method, url, origin, String(await body()));
		}
		if (first === "attachment") {
			const file = received.get(rest[0])?.[Number(rest[1])];
			if (!file) throw new Refusal(404, "Not found");
			const data = Buffer.from(file.base64, "base64");
			return { data, contentType: file.contentType };
		}
		// For the tests themselves.
		if (first === "ready") return {};
		if (first === "mails") return mails;
		if (first === "files") return [...files.keys()];
		if (first === "receive") {
			received.set(rest[0], JSON.parse(String(await body())));
			return {};
		}
		return delivered(url);
	}

	try {
		const given = await answer();
		const isFile = given instanceof Object && "data" in given;
		const file = isFile ? (given as StoredFile) : null;
		if (file && Buffer.isBuffer(file.data)) {
			response.writeHead(200, {
				"content-type": file.contentType,
				"access-control-allow-origin": "*",
			});
			response.end(file.data);
			return;
		}
		response.writeHead(200, {
			"content-type": "application/json",
			"access-control-allow-origin": "*",
		});
		response.end(JSON.stringify(given));
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (!(error instanceof Refusal)) console.error(method, url.href, error);
		response.writeHead(error instanceof Refusal ? error.status : 500, {
			"content-type": "application/json",
			"access-control-allow-origin": "*",
		});
		response.end(JSON.stringify({ error: { message } }));
	}
}).listen(port, "127.0.0.1");
