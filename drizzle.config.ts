import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
	out: "./drizzle",
	schema: "./db/schema.ts",
	dialect: "sqlite",
	dbCredentials: {
		url:
			process.env.DB_URL || process.env.DB_FILE_NAME || "file:db/data/local.db",
		...(process.env.DB_AUTH_TOKEN && { authToken: process.env.DB_AUTH_TOKEN }),
	},
});
