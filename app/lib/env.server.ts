import { z } from "zod";

/**
 * Database env vars (DB_FILE_NAME, DB_URL, DB_AUTH_TOKEN, USE_REMOTE_DB) are
 * validated separately in db/config.ts, which already fails loudly with a
 * local/remote-specific message — this schema deliberately does not
 * duplicate that.
 */
const envSchema = z.object({
	OPENAI_API_KEY: z.string().min(1, "required to extract receipts"),
	CLOUDINARY_CLOUD_NAME: z.string().min(1, "required to store receipt PDFs"),
	CLOUDINARY_API_KEY: z.string().min(1, "required to store receipt PDFs"),
	CLOUDINARY_API_SECRET: z.string().min(1, "required to store receipt PDFs"),
	BETTER_AUTH_SECRET: z.string().min(1, "required to sign sessions"),
	BETTER_AUTH_URL: z.string().min(1, "required to match the app's origin"),
	RESEND_API_KEY: z.string().min(1).optional(),
	RESEND_FROM_EMAIL: z.string().min(1).default("onboarding@resend.dev"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
	const result = envSchema.safeParse(source);
	if (!result.success) {
		const missing = result.error.issues
			.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
			.join("\n");
		throw new Error(
			`Invalid environment configuration:\n${missing}\n\nCheck .env against .env.example.`,
		);
	}
	return result.data;
}

export const env = parseEnv(process.env);
