import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [tsconfigPaths()],
	test: {
		// env.server.ts validates process.env at import time; these dummy
		// values let modules that import it load under Vitest without a real
		// .env file, independent of whatever parseEnv() itself is testing.
		env: {
			OPENAI_API_KEY: "sk-test",
			CLOUDINARY_CLOUD_NAME: "test",
			CLOUDINARY_API_KEY: "test",
			CLOUDINARY_API_SECRET: "test",
			BETTER_AUTH_SECRET: "test-secret",
			BETTER_AUTH_URL: "http://localhost:5173",
		},
	},
});
