import { describe, expect, it } from "vitest";
import { toastWords } from "~/lib/toast-words";

describe("toastWords", () => {
	it("makes the first sentence the title, without its full stop", () => {
		expect(toastWords("File is too large. Keep it under 10 MB.")).toEqual({
			title: "File is too large",
			text: "Keep it under 10 MB.",
		});
	});

	it("leaves a single sentence, a price and a question mark alone", () => {
		expect(toastWords("Choose a receipt to upload.")).toEqual({
			title: "Choose a receipt to upload",
		});
		expect(toastWords("€2.45 is missing")).toEqual({
			title: "€2.45 is missing",
		});
		expect(toastWords("Was it saved? Check first.")).toEqual({
			title: "Was it saved?",
			text: "Check first.",
		});
	});
});
