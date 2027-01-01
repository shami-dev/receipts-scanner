import { data } from "react-router";

/**
 * The request's form fields. A body that isn't a form (another content type,
 * or a multipart body cut short) is the sender's mistake, so it is answered
 * with a 400; `request.formData()` alone throws, which would be a 500.
 */
export async function readFormData(request: Request): Promise<FormData> {
	try {
		return await request.formData();
	} catch (error) {
		if (error instanceof TypeError) {
			throw data({ error: "Couldn't read the form" }, { status: 400 });
		}
		throw error;
	}
}

/**
 * Every value of a repeated field, or null when any is missing or not text.
 * Capped well above a real To review list, so one post can't name an unbounded
 * one.
 */
export function readIds(formData: FormData, name: string): string[] | null {
	const values = formData.getAll(name);
	if (values.length === 0 || values.length > 500) return null;
	const ids = values.filter((value) => typeof value === "string");
	return ids.length === values.length ? ids : null;
}
