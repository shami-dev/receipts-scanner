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
