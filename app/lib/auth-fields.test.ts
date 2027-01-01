import { describe, expect, it } from "vitest";
import { findFieldErrors, readAuthField } from "~/lib/auth-fields";

function form(fields: Record<string, string>): FormData {
	const formData = new FormData();
	for (const [name, value] of Object.entries(fields)) {
		formData.set(name, value);
	}
	return formData;
}

const SAM = { name: "Sam", email: "sam@example.com", password: "12345678" };

describe("findFieldErrors", () => {
	it("finds nothing wrong with a form that can be sent", () => {
		expect(findFieldErrors("login", form(SAM))).toBeNull();
		expect(findFieldErrors("register", form(SAM))).toBeNull();
		expect(findFieldErrors("forgot", form(SAM))).toBeNull();
		expect(findFieldErrors("reset", form(SAM))).toBeNull();
	});

	it("asks for every field the form has, and only for those", () => {
		expect(findFieldErrors("register", form({}))).toEqual({
			name: "Enter your name",
			email: "Enter your email",
			password: "Enter a password",
		});
		expect(findFieldErrors("login", form({}))).toEqual({
			email: "Enter your email",
			password: "Enter your password",
		});
		expect(Object.keys(findFieldErrors("forgot", form({})) ?? {})).toEqual([
			"email",
		]);
	});

	it("treats spaces as nothing typed, but not in a password", () => {
		expect(
			findFieldErrors("register", form({ ...SAM, name: "  " }))?.name,
		).toBe("Enter your name");
		expect(
			findFieldErrors("register", form({ ...SAM, password: " ".repeat(8) })),
		).toBeNull();
	});

	it("turns down an email without a domain", () => {
		for (const email of ["sam", "sam@", "sam@example", "sam smith@a.pt"]) {
			expect(
				findFieldErrors("login", form({ ...SAM, email }))?.email,
			).toContain("full email address");
		}
	});

	// An account made before a rule changed still has to get in.
	it("holds only a new password to its length", () => {
		const short = form({ ...SAM, password: "1234567" });
		expect(findFieldErrors("login", short)).toBeNull();
		expect(findFieldErrors("register", short)?.password).toBe(
			"Use at least 8 characters",
		);
		expect(findFieldErrors("reset", short)?.password).toBe(
			"Use at least 8 characters",
		);
		expect(
			findFieldErrors("reset", form({ password: "x".repeat(129) }))?.password,
		).toBe("Use at most 128 characters");
	});
});

describe("readAuthField", () => {
	it("trims a name and an email, never a password", () => {
		const typed = form({
			name: " Sam ",
			email: " sam@example.com ",
			password: " secret ",
		});
		expect(readAuthField(typed, "name")).toBe("Sam");
		expect(readAuthField(typed, "email")).toBe("sam@example.com");
		expect(readAuthField(typed, "password")).toBe(" secret ");
	});

	it("reads a file or a missing field as nothing", () => {
		const formData = new FormData();
		formData.set("email", new File(["x"], "x.txt"));
		expect(readAuthField(formData, "email")).toBe("");
		expect(readAuthField(formData, "name")).toBe("");
	});
});
