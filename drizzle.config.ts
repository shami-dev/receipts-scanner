import { defineConfig } from "drizzle-kit";
import { resolveDbConfig } from "./db/config";

const { url, authToken } = resolveDbConfig();

export default defineConfig({
	out: "./drizzle",
	schema: "./db/schema.ts",
	dialect: "sqlite",
	dbCredentials: {
		url,
		...(authToken && { authToken }),
	},
});
