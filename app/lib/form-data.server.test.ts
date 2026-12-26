import { describe, expect, it } from "vitest";
import { readFormData } from "~/lib/form-data.server";

function post(body: string, contentType: string): Request {
	return new Request("https://example.test/", {
		method: "POST",
		body,
		headers: { "Content-Type": contentType },
	});
}

describe("readFormData", () => {
	it("reads a form", async () => {
		const form = await readFormData(
			post("theme=night", "application/x-www-form-urlencoded"),
		);
		expect(form.get("theme")).toBe("night");
	});

	it.each([
		["another content type", "{}", "application/json"],
		["a multipart body with no boundary", "a=1", "multipart/form-data"],
		["a multipart body cut short", "a", "multipart/form-data; boundary=x"],
	])("answers 400 to %s", async (_, body, contentType) => {
		await expect(readFormData(post(body, contentType))).rejects.toMatchObject({
			init: { status: 400 },
		});
	});
});
